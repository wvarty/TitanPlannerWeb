/**
 * The terrain around the camera: chooses tiles, has them loaded, hands finished ones to the graphics card within a time
 * budget, and keeps what is there within a memory budget. TP Terrain/TerrainEngine.cs, without the drawing.
 */
import type { WorldFrame } from './frame.ts'
import { TileLoader, type TileResult } from './loader.ts'
import { gridHeight, type TileMesh } from './mesh.ts'
import { TerrainQuadtree, type Selection, type TerrainTile, type TileRequest } from './quadtree.ts'
import { latLngToTile } from './tiles.ts'

/** Per frame, so that a burst of arrivals never stalls one */
const UPLOAD_MS = 4
const GPU_BUDGET = 384 * 1024 * 1024
const PRUNE_AFTER = 2000
const REMESH_MS = 2000
/** Most often for good, as there is no imagery this deep; but a server can also have had nothing just then. */
const NO_DATA_MS = 120_000
const OFFLINE_MS = 30_000
export const ZOOM_LEVELS = 25

/** For Stats For Nerds. TP TerrainStats.cs. */
export interface TerrainStats {
  drawn: number
  resident: number
  nodes: number
  queued: number
  inFlight: number
  workers: number
  failed: number
  noData: number
  offline: number
  /** drawn with approximate heights while elevation data downloads */
  waitingForElevation: number
  gpuBytes: number
  gpuBudget: number
  /** drawn tiles at each zoom */
  zooms: number[]
  minZoom: number
  maxZoom: number
  loadedTotal: number
  loadedPerSecond: number
  fetchMs: number
  buildMs: number
  uploadMs: number
  lastError: string
}

export interface TerrainGpu<I> {
  /** Puts a tile on the card, its picture if there is a new one. Returns the bytes it takes in all; 0 when its picture is gone. */
  upload(tile: TerrainTile, mesh: TileMesh, image: I | undefined): number
  release(tile: TerrainTile): void
}

export class Terrain<I> {
  readonly tree: TerrainQuadtree
  readonly #frame: WorldFrame
  readonly #loader: TileLoader<I>
  readonly #gpu: TerrainGpu<I>
  readonly #drop: (r: TileResult<I>) => void
  readonly #now: () => number
  #zoneVersion = -1
  #bytes = 0
  #rate = { at: 0, loaded: 0 }
  readonly stats: TerrainStats = {
    drawn: 0, resident: 0, nodes: 0, queued: 0, inFlight: 0, workers: 0, failed: 0, noData: 0, offline: 0, waitingForElevation: 0, gpuBytes: 0, gpuBudget: GPU_BUDGET,
    zooms: new Array<number>(ZOOM_LEVELS).fill(0), minZoom: 0, maxZoom: 0, loadedTotal: 0, loadedPerSecond: 0, fetchMs: 0, buildMs: 0, uploadMs: 0, lastError: '',
  }

  constructor(frame: WorldFrame, o: {
    load: (r: TileRequest, signal: AbortSignal) => Promise<TileResult<I>>; gpu: TerrainGpu<I>; drop?: (r: TileResult<I>) => void
    now?: () => number; loads?: number; budget?: number
  }) {
    this.#frame = frame
    this.tree = new TerrainQuadtree(frame)
    this.#drop = o.drop ?? (() => undefined)
    this.#loader = new TileLoader(o.load, { drop: this.#drop, ...(o.loads && { limit: o.loads }) })
    this.#gpu = o.gpu
    this.#now = o.now ?? (() => performance.now())
    if (o.budget) this.stats.gpuBudget = o.budget
  }

  get busy(): boolean {
    return this.#loader.busy
  }
  get hasGaps(): boolean {
    return this.tree.hasGaps
  }

  update(view: Selection): void {
    if (this.#frame.zoneVersion !== this.#zoneVersion) {
      // what is built is in the old zone
      this.releaseAll()
      this.#zoneVersion = this.#frame.zoneVersion
    }
    const now = this.#now()
    this.#collect(now)
    this.tree.select(view, now)
    this.#loader.setRequests(this.tree.requests)
    this.#evict()
    if (this.tree.frameCount % 120 === 0) this.tree.prune(PRUNE_AFTER, now)
    this.#count(now)
  }
  /** Nothing more is started, as while the map is hidden. What is on the card stays. */
  pause(): void {
    this.#loader.setRequests([])
  }

  /** The ground's height in the meshes there are, the finest first; undefined where nothing has loaded. */
  heightAt(lat: number, lng: number): number | undefined {
    const at = latLngToTile(lat, lng, 9)
    let tile = this.tree.get({ x: Math.floor(at.x), y: Math.floor(at.y), z: 9 })
    let best: TerrainTile | undefined
    for (let z = 10; tile; z++) {
      if (tile.heights && !tile.heightsAreFallback) best = tile
      const p = latLngToTile(lat, lng, z)
      tile = tile.children[(Math.floor(p.x) & 1) + (Math.floor(p.y) & 1) * 2]
    }
    if (!best) return undefined
    const p = latLngToTile(lat, lng, best.id.z)
    return gridHeight(best.heights!, best.gridN, (p.x - best.id.x) * best.gridN, (p.y - best.id.y) * best.gridN)
  }

  #collect(now: number): void {
    const start = this.#now()
    const s = this.stats
    while (this.#now() - start < UPLOAD_MS) {
      const r = this.#loader.take()
      if (!r) break
      if (r.zoneVersion !== this.#zoneVersion) {
        this.#drop(r)
        continue
      }
      const tile = this.tree.getOrCreate(r.id)
      switch (r.outcome) {
        case 'loaded':
          this.#upload(tile, r)
          s.loadedTotal++
          if (r.kind === 'full') s.fetchMs = smooth(s.fetchMs, r.fetchMs ?? 0)
          s.buildMs = smooth(s.buildMs, r.buildMs ?? 0)
          break
        case 'stillPending':
          tile.remeshAt = now + REMESH_MS
          break
        case 'noData':
          tile.state = 'noData'
          tile.retryAt = now + NO_DATA_MS
          break
        case 'offline':
          if (tile.state === 'ready') break
          tile.state = 'unavailable'
          // longer each time, to five minutes: offline, asking every 30 s for every tile only makes garbage
          tile.fails++
          tile.retryAt = now + OFFLINE_MS * Math.min(10, 2 ** Math.min(4, tile.fails - 1))
          break
        case 'failed':
          s.lastError = r.error ?? ''
          if (tile.state === 'ready') tile.remeshAt = now + REMESH_MS
          else {
            tile.state = 'failed'
            tile.fails++
            tile.retryAt = now + 1000 * Math.min(60, 2 << Math.min(5, tile.fails))
          }
      }
    }
    s.uploadMs = this.#now() - start
  }

  #upload(tile: TerrainTile, r: TileResult<I>): void {
    const mesh = r.mesh!
    const bytes = this.#gpu.upload(tile, mesh, r.image)
    this.#bytes += bytes - tile.bytes
    tile.bytes = bytes
    if (bytes === 0) {
      // a new mesh for a tile whose picture went meanwhile: from the start again
      this.#release(tile)
      return
    }
    const { minE, maxE, minN, maxN, heights, gridN, originE, originN, minHeight, maxHeight } = mesh
    Object.assign(tile, { minE, maxE, minN, maxN, heights, gridN, originE, originN, minHeight, maxHeight })
    tile.heightsKnown = true
    tile.heightsAreFallback = r.heightsAreFallback ?? false
    tile.remeshAt = 0
    tile.boundsVersion = r.zoneVersion
    tile.fails = 0
    tile.state = 'ready'
  }
  #release(tile: TerrainTile): void {
    this.#gpu.release(tile)
    this.#bytes -= tile.bytes
    tile.bytes = 0
    if (tile.state === 'ready') tile.state = 'unloaded'
  }
  releaseAll(): void {
    for (const tile of this.tree.tiles) this.#release(tile)
    this.tree.clear()
    this.#bytes = 0
  }

  /** Counts the states, and frees the tiles used longest ago when over the budget. */
  #evict(): void {
    const s = this.stats
    s.resident = s.failed = s.noData = s.offline = s.waitingForElevation = 0
    const candidates: TerrainTile[] = []
    for (const tile of this.tree.tiles) {
      if (tile.state === 'failed') s.failed++
      else if (tile.state === 'noData') s.noData++
      else if (tile.state === 'unavailable') s.offline++
      else if (tile.state === 'ready') {
        s.resident++
        if (tile.heightsAreFallback) s.waitingForElevation++
        if (tile.lastVisited !== this.tree.frameCount) candidates.push(tile)
      }
    }
    if (this.#bytes <= s.gpuBudget) return
    candidates.sort((a, b) => a.lastVisited - b.lastVisited)
    for (const tile of candidates) {
      if (this.#bytes <= s.gpuBudget * 0.9) break
      if (tile.heightsAreFallback) s.waitingForElevation--
      this.#release(tile)
      s.resident--
    }
  }

  #count(now: number): void {
    const s = this.stats
    const draw = this.tree.draw
    s.drawn = draw.length
    s.nodes = this.tree.size
    s.queued = this.#loader.pending
    s.inFlight = this.#loader.inFlight
    s.workers = this.#loader.limit
    s.gpuBytes = this.#bytes
    s.zooms.fill(0)
    for (const { id } of draw) s.zooms[Math.min(id.z, ZOOM_LEVELS - 1)]!++
    s.minZoom = Math.max(0, s.zooms.findIndex((n) => n > 0))
    s.maxZoom = Math.max(0, s.zooms.findLastIndex((n) => n > 0))
    if (now - this.#rate.at >= 1000) {
      s.loadedPerSecond = this.#rate.at ? ((s.loadedTotal - this.#rate.loaded) * 1000) / (now - this.#rate.at) : 0
      this.#rate = { at: now, loaded: s.loadedTotal }
    }
  }

  dispose(): void {
    this.#loader.dispose()
    this.releaseAll()
  }
}

const smooth = (average: number, sample: number): number => (average <= 0 ? sample : average * 0.9 + sample * 0.1)
