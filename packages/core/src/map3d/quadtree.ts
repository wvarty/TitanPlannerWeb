/**
 * Which terrain tiles to draw and which to load. A tree of tiles is refined from coarse roots until each one's texels are
 * about a pixel on the screen. A tile is replaced by its children only when all four are there, so there is never a hole or
 * an overlap. What is asked for is ranked by distance in units of the tile's own size and by angle from the middle of the
 * view: coarse first, then finer from the middle outwards, several levels at once. TP Terrain/TerrainQuadtree.cs.
 */
import type { WorldFrame } from './frame.ts'
import type { Frustum, Vec3 } from './matrix.ts'
import { estimateBounds, gridSizeFor } from './mesh.ts'
import { childOf, latLngToTile, parentOf, TILE_SIZE, tileKey, type TileId } from './tiles.ts'

export const ROOT_ZOOM = 9
/** Out of view, tiles are kept this many times coarser, so turning never shows a hole. */
const PREFETCH = 4
const OUT_OF_VIEW = 8
const LEVEL_BIAS = 0.1
const MAX_REQUESTS = 256
/** There is imagery this fine nearly everywhere; past it the levels are tried one at a time. */
export const AHEAD_ZOOM = 18
/** A tile standing in for finer ones fades out where one of its texels covers more pixels than this… */
export const FADE_FROM_PIXELS = 6
/** …but not a tile finer than this: those look like the ground, if blurred, and stand in all the time on a low, fast flight. */
const FADE_ZOOM = 16

/**
 * `noData`: the provider has nothing here, nor deeper. `unavailable`: not in the cache while offline; deeper tiles may be,
 * as a map pack often starts at a higher zoom.
 */
export type TileState = 'unloaded' | 'ready' | 'failed' | 'noData' | 'unavailable'

export class TerrainTile {
  readonly id: TileId
  readonly key: number
  state: TileState = 'unloaded'
  readonly children: (TerrainTile | undefined)[] = [undefined, undefined, undefined, undefined]
  parent: TerrainTile | undefined
  /** which zone the bounds are in */
  boundsVersion = -1
  minE = 0
  maxE = 0
  minN = 0
  maxN = 0
  heightsKnown = false
  minHeight = 0
  maxHeight = 0
  /** kept so that children can start from them */
  heights: Float32Array | undefined
  gridN = 0
  originE = 0
  originN = 0
  /** its mesh has approximate heights, as the elevation data wasn't there */
  heightsAreFallback = false
  remeshAt = 0
  /** what it holds on the graphics card, zero when nothing */
  bytes = 0
  /** Drawn for finer ones that are loading, and so coarse near the camera that it is a smear there */
  fadesOut = false
  lastVisited = 0
  fails = 0
  retryAt = 0
  constructor(id: TileId) {
    this.id = id
    this.key = tileKey(id)
  }
}

export interface Selection {
  camera: Vec3
  /** where it looks, a unit vector */
  forward: Vec3
  lat: number
  lng: number
  frustum?: Frustum | undefined
  viewRadius: number
  viewportHeight: number
  /** radians */
  fovY: number
  maxZoom: number
  /** refined until one texel covers no more pixels than this */
  maxTexelPixels?: number
  /** the ground's height near the camera, for tiles whose own isn't known */
  referenceHeight: number
}

/** `remesh`: only the mesh again, once elevation data that was missing has come */
export interface TileRequest {
  id: TileId
  kind: 'full' | 'remesh'
  /** the lowest first */
  priority: number
  zone: number
  zoneVersion: number
  gridN: number
  /** the closest ancestor's heights, to start from while there is no elevation data */
  fallback?: { id: TileId; heights: Float32Array; gridN: number } | undefined
  fallbackHeight: number
}

interface Measured { dist: number; inView: boolean; meters: number }

export class TerrainQuadtree {
  readonly #frame: WorldFrame
  readonly #tiles = new Map<number, TerrainTile>()
  readonly #requested = new Set<TerrainTile>()
  draw: TerrainTile[] = []
  /** best first */
  requests: TileRequest[] = []
  frameCount = 0
  /** some of the ground in view isn't there, or is faded out */
  hasGaps = false
  hasFades = false

  constructor(frame: WorldFrame) {
    this.#frame = frame
  }
  get size(): number {
    return this.#tiles.size
  }
  get tiles(): IterableIterator<TerrainTile> {
    return this.#tiles.values()
  }
  get(id: TileId): TerrainTile | undefined {
    return this.#tiles.get(tileKey(id))
  }
  getOrCreate(id: TileId): TerrainTile {
    let tile = this.#tiles.get(tileKey(id))
    if (tile) return tile
    tile = new TerrainTile(id)
    this.#tiles.set(tile.key, tile)
    for (let c = 0; c < 4; c++) {
      const child = this.#tiles.get(tileKey(childOf(id, c)))
      if (!child) continue
      tile.children[c] = child
      child.parent = tile
    }
    if (id.z > ROOT_ZOOM) {
      const parent = this.#tiles.get(tileKey(parentOf(id)))
      if (parent) {
        parent.children[(id.x & 1) + (id.y & 1) * 2] = tile
        tile.parent = parent
      }
    }
    return tile
  }
  remove(tile: TerrainTile): void {
    this.#tiles.delete(tile.key)
    if (tile.parent) tile.parent.children[(tile.id.x & 1) + (tile.id.y & 1) * 2] = undefined
    for (const child of tile.children) if (child) child.parent = undefined
  }
  clear(): void {
    this.#tiles.clear()
    this.draw = []
    this.requests = []
  }

  select(p: Selection, now: number): void {
    this.frameCount++
    this.draw = []
    this.requests = []
    this.#requested.clear()
    this.hasGaps = this.hasFades = false
    if (this.#frame.zone === 0) return

    const dLat = p.viewRadius / 111320
    const dLng = p.viewRadius / (111320 * Math.max(0.05, Math.cos((p.lat * Math.PI) / 180)))
    const nw = latLngToTile(p.lat + dLat, p.lng - dLng, ROOT_ZOOM)
    const se = latLngToTile(p.lat - dLat, p.lng + dLng, ROOT_ZOOM)
    const count = 2 ** ROOT_ZOOM
    const minX = Math.floor(nw.x)
    const maxX = Math.min(minX + count - 1, Math.floor(se.x))
    // x goes on across the antimeridian; the projection takes longitudes to either side of it
    for (let x = minX; x <= maxX; x++) {
      for (let y = Math.max(0, Math.floor(nw.y)); y <= Math.min(count - 1, Math.floor(se.y)); y++) {
        this.#visit(this.getOrCreate({ x: ((x % count) + count) % count, y, z: ROOT_ZOOM }), p, now)
      }
    }
    this.requests.sort((a, b) => a.priority - b.priority)
    if (this.requests.length > MAX_REQUESTS) this.requests.length = MAX_REQUESTS
  }

  #child(tile: TerrainTile, c: number, now: number): TerrainTile {
    const child = tile.children[c] ?? this.getOrCreate(childOf(tile.id, c))
    child.lastVisited = this.frameCount
    refresh(child, now)
    return child
  }

  #visit(tile: TerrainTile, p: Selection, now: number): void {
    tile.lastVisited = this.frameCount
    refresh(tile, now)
    const m = this.#measure(tile, p)
    if (!m) return
    tile.fadesOut = false
    const z = tile.id.z
    const threshold = (p.maxTexelPixels ?? 1.25) * (m.inView ? 1 : PREFETCH)
    if (z >= p.maxZoom || texelPixels(p, m) <= threshold || childMissing(tile, now)) return this.#use(tile, p, m, now)

    // Children beyond the view radius are never drawn, so never loaded, and don't hold up the rest. Those missing offline
    // don't either when this tile can't be drawn itself: going down loses nothing and may come to ones that are cached.
    let all = true
    for (let c = 0; c < 4; c++) {
      const child = this.#child(tile, c, now)
      if (child.state === 'ready' || (child.state === 'unavailable' && tile.state !== 'ready')) continue
      if (this.#measure(child, p)) all = false
    }
    if (all) {
      for (let c = 0; c < 4; c++) this.#visit(tile.children[c]!, p, now)
      return
    }

    this.#use(tile, p, m, now)
    let loading = false
    for (let c = 0; c < 4; c++) {
      const child = tile.children[c]!
      const cm = child.state === 'ready' ? undefined : this.#measure(child, p)
      if (cm) {
        this.#request(child, p, cm, now, m.inView)
        // one that failed or isn't there leaves this tile the best there is for now
        loading ||= !isBackingOff(child)
      }
      if (m.inView) this.#askAhead(child, p, now)
    }
    tile.fadesOut = m.inView && loading && z <= FADE_ZOOM && texelPixels(p, m) > FADE_FROM_PIXELS
    if (tile.fadesOut) this.hasFades = this.hasGaps = true
  }

  /** The finer tiles that will take this one's place, all the way down. */
  #askAhead(tile: TerrainTile, p: Selection, now: number): void {
    if (tile.id.z >= Math.min(p.maxZoom, AHEAD_ZOOM) || tile.state === 'noData') return
    const m = this.#measure(tile, p)
    if (!m?.inView || texelPixels(p, m) <= (p.maxTexelPixels ?? 1.25) || childMissing(tile, now)) return
    for (let c = 0; c < 4; c++) {
      const child = this.#child(tile, c, now)
      const cm = this.#measure(child, p)
      if (!cm) continue
      if (child.state !== 'ready') this.#request(child, p, cm, now, true)
      this.#askAhead(child, p, now)
    }
  }

  #use(tile: TerrainTile, p: Selection, m: Measured, now: number): void {
    if (tile.state !== 'ready') {
      this.hasGaps ||= m.inView
      return this.#request(tile, p, m, now)
    }
    if (m.inView) this.draw.push(tile)
    if (tile.heightsAreFallback && now >= tile.remeshAt) this.#request(tile, p, m, now)
  }

  /** Undefined when it is beyond the view radius. */
  #measure(tile: TerrainTile, p: Selection): Measured | undefined {
    const f = this.#frame
    if (tile.boundsVersion !== f.zoneVersion) {
      Object.assign(tile, estimateBounds(tile.id, f.zone))
      tile.boundsVersion = f.zoneVersion
    }
    const minX = tile.minE - f.originE
    const maxX = tile.maxE - f.originE
    const minY = tile.minN - f.originN
    const maxY = tile.maxN - f.originN
    // its own heights, else its nearest ancestor's, else a guess around the camera's ground
    let source: TerrainTile | undefined = tile
    while (source && !source.heightsKnown) source = source.parent
    const minZ = source ? source.minHeight : p.referenceHeight - 300
    const maxZ = source ? source.maxHeight : p.referenceHeight + 300
    const dx = Math.max(0, minX - p.camera.x, p.camera.x - maxX)
    const dy = Math.max(0, minY - p.camera.y, p.camera.y - maxY)
    const dz = Math.max(0, minZ - p.camera.z, p.camera.z - maxZ)
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (dist > p.viewRadius) return undefined
    return { dist, inView: p.frustum?.intersectsBox(minX, minY, minZ, maxX, maxY, maxZ) ?? true, meters: Math.max(maxX - minX, maxY - minY) }
  }

  /**
   * `needed`: with its three siblings it is to replace a tile in view, so it ranks as in view. Those behind the camera too:
   * the ground right under it needs the most levels, and would otherwise wait for everything out to the horizon.
   */
  #request(tile: TerrainTile, p: Selection, m: Measured, now: number, needed = false): void {
    if (isBackingOff(tile) || this.#requested.has(tile)) return
    this.#requested.add(tile)
    const f = this.#frame
    let priority = m.dist / Math.max(1, m.meters)
    if (m.inView) {
      const x = (tile.minE + tile.maxE) / 2 - f.originE - p.camera.x
      const y = (tile.minN + tile.maxN) / 2 - f.originN - p.camera.y
      const z = (tile.heightsKnown ? (tile.minHeight + tile.maxHeight) / 2 : p.referenceHeight) - p.camera.z
      const len = Math.sqrt(x * x + y * y + z * z)
      if (len > 1e-3) {
        const cos = (x * p.forward.x + y * p.forward.y + z * p.forward.z) / len
        priority *= 1 + 0.75 * Math.min(2, Math.acos(Math.max(-1, Math.min(1, cos))) / Math.max(0.1, p.fovY))
      }
    } else if (!needed) priority += OUT_OF_VIEW
    priority += LEVEL_BIAS * (tile.id.z - ROOT_ZOOM)

    let ancestor = tile.parent
    while (ancestor && !ancestor.heights) ancestor = ancestor.parent
    this.requests.push({
      id: tile.id, kind: tile.state === 'ready' ? 'remesh' : 'full', priority, zone: f.zone, zoneVersion: f.zoneVersion, gridN: gridSizeFor(tile.id),
      fallbackHeight: p.referenceHeight, fallback: ancestor && { id: ancestor.id, heights: ancestor.heights!, gridN: ancestor.gridN },
    })
  }

  /** Forgets tiles that weren't needed for so many frames, hold nothing on the graphics card and aren't waiting to be tried again. */
  prune(maxAge: number, now: number): void {
    for (const tile of [...this.#tiles.values()]) {
      if (tile.state === 'ready' || (isBackingOff(tile) && now < tile.retryAt)) continue
      if (this.frameCount - tile.lastVisited > maxAge) this.remove(tile)
    }
  }
}

const isBackingOff = (t: TerrainTile): boolean => t.state === 'failed' || t.state === 'noData' || t.state === 'unavailable'
function refresh(t: TerrainTile, now: number): void {
  if (isBackingOff(t) && now >= t.retryAt) t.state = 'unloaded'
}
const childMissing = (t: TerrainTile, now: number): boolean => t.children.some((c) => c?.state === 'noData' && now < c.retryAt)
/** How many pixels one of the tile's texels covers, at its nearest. */
const texelPixels = (p: Selection, m: Measured): number =>
  ((m.meters / TILE_SIZE) * p.viewportHeight) / (2 * Math.max(1, m.dist) * Math.tan(p.fovY / 2))
