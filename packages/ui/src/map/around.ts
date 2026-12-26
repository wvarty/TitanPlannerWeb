/**
 * The ground all round the camera, and not only what it looks at: the tiles a view turned any other way would need are there
 * already, four times coarser, "so turning never shows holes". TP's 3D map, Controls/Map3D/Terrain/TerrainQuadtree.cs: from
 * root tiles of zoom 9 round the camera it refines a tile until one of its pixels takes no more than 1.25 of the screen's in
 * view and 5 out of it (MaxTexelPixels, PrefetchFactor), out to a little past the horizon (Map3D.ViewRadius).
 *
 * MapLibre loads what is in view alone, and has no call for more. So the tiles are added to those its tile managers hold for
 * needed (maplibre-gl 6.22 TileManager._updateRetainedTiles): it loads and keeps them, and draws one where the finer tiles of
 * a view are still on their way, as it does with any coarser tile it has. With another MapLibre the map is as it was.
 */
import type { Map as GlMap } from 'maplibre-gl'

/** A camera for what it needs of the ground: where it is, and how large it sees. */
export interface Eye {
  lat: number
  lng: number
  /** meters above the ground under it */
  height: number
  /** the screen's pixels that a meter takes one meter from it: the view's height over twice the tangent of half its angle */
  scale: number
  /** no further round it than this many meters, where that is nearer than the horizon: a view that sees no horizon */
  within?: number
}
export interface TileAt { z: number; x: number; y: number }

/** TP TerrainQuadtree.RootZoom */
export const ROOT = 9
/** TP SelectionParams.MaxTexelPixels times TerrainQuadtree.PrefetchFactor */
const PIXELS = 1.25 * 4
const RAD = Math.PI / 180
/** How far round the camera the ground is kept: a little past the horizon for its height, between 30 and 150 km. TP Map3D.ViewRadius. */
export const reach = (height: number): number => Math.max(30_000, Math.min(150_000, 3570 * Math.sqrt(Math.max(1, height)) * 1.15))

const lngOf = (x: number, n: number): number => (x / n) * 360 - 180
const latOf = (y: number, n: number): number => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD
const xOf = (lng: number, n: number): number => ((lng + 180) / 360) * n
const yOf = (lat: number, n: number): number => ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n

/**
 * The tiles of a source round an eye: no two over the same ground, the finer the nearer. `size` is a tile's side in pixels.
 * A column past the map's edge is the one that far round the world: `x` is then under 0 or past the last. TP
 * TerrainQuadtree.Select and Visit, for a tile that is not in view.
 */
export function around(eye: Eye, source: { min: number; max: number; size: number }): TileAt[] {
  const root = Math.max(source.min, ROOT)
  if (root > source.max) return []
  const radius = Math.min(reach(eye.height), eye.within ?? Infinity), eachLat = 111_320, eachLng = 111_320 * Math.max(0.05, Math.cos(eye.lat * RAD))
  const out: TileAt[] = []
  const visit = (z: number, x: number, y: number): void => {
    const n = 2 ** z, west = lngOf(x, n), east = lngOf(x + 1, n), north = latOf(y, n), south = latOf(y + 1, n)
    // TP TerrainQuadtree.Measure: from the camera to the nearest of the tile
    const far = Math.hypot(Math.max(0, west - eye.lng, eye.lng - east) * eachLng, Math.max(0, south - eye.lat, eye.lat - north) * eachLat, eye.height)
    if (far > radius) return
    const meters = Math.max((east - west) * eachLng, (north - south) * eachLat)
    // TP TerrainQuadtree.TexelPixels
    if (z < source.max && ((meters / source.size) * eye.scale) / Math.max(1, far) > PIXELS) {
      for (let c = 0; c < 4; c++) visit(z + 1, x * 2 + (c & 1), y * 2 + (c >> 1))
    } else out.push({ z, x, y })
  }
  const n = 2 ** root, north = Math.min(85, eye.lat + radius / eachLat), south = Math.max(-85, eye.lat - radius / eachLat)
  const y0 = Math.max(0, Math.floor(yOf(north, n))), y1 = Math.min(n - 1, Math.floor(yOf(south, n)))
  for (let x = Math.floor(xOf(eye.lng - radius / eachLng, n)); x <= Math.floor(xOf(eye.lng + radius / eachLng, n)); x++) {
    for (let y = y0; y <= y1; y++) visit(root, x, y)
  }
  return out
}

/** What of MapLibre's own is used here: a tile's name, and the manager of a source's tiles. */
interface Id { key: string; canonical: { z: number }; scaledTo(z: number): Id }
type IdClass = new (overscaledZ: number, wrap: number, z: number, x: number, y: number) => Id
interface Manager {
  _updateRetainedTiles?: (ideal: Id[], zoom: number) => unknown
  _source?: { type?: string; minzoom?: number; maxzoom?: number; tileSize?: number; hasTile?: (id: Id) => boolean }
  used?: boolean
  usedForTerrain?: boolean
}
const taken = new WeakSet<object>()

/** The eye has not moved enough for other tiles: a tenth of its height, and no less than five meters. */
const same = (a: Eye, b: Eye): boolean => {
  const step = Math.max(5, a.height / 10)
  return Math.abs(a.height - b.height) < step && a.scale === b.scale && a.within === b.within &&
    Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos(a.lat * RAD)) < step
}

/**
 * Keeps the ground round the map's camera loaded, for every source of pictures and of heights it has and will have. `eye` is
 * where the camera is; with none, only what is in view is loaded, as without this.
 */
export function keepAround(map: GlMap, eye: () => Eye | undefined): void {
  const take = (): void => {
    const managers = (map as unknown as { style?: { tileManagers?: Record<string, Manager> } }).style?.tileManagers
    for (const manager of Object.values(managers ?? {})) {
      const own = manager._updateRetainedTiles, type = manager._source?.type
      if (typeof own !== 'function' || taken.has(manager) || (type !== 'raster' && type !== 'raster-dem')) continue
      taken.add(manager)
      let last: { eye: Eye; ids: Id[]; roots: Id[] } | undefined, Tile: IdClass | undefined
      const kept = (ideal: Id[]): Id[] => {
        const source = manager._source, at = (manager.used || manager.usedForTerrain) ? eye() : undefined
        Tile ??= ideal[0] && (ideal[0].constructor as IdClass)
        if (!at || !Tile || !source) return ideal
        const min = source.minzoom ?? 0, root = Math.max(min, ROOT)
        if (!last || !same(last.eye, at)) {
          const ids: Id[] = []
          for (const t of around(at, { min, max: source.maxzoom ?? 22, size: source.tileSize ?? 256 })) {
            const n = 2 ** t.z, id = new Tile(t.z, Math.floor(t.x / n), t.z, ((t.x % n) + n) % n, t.y)
            if (!source.hasTile || source.hasTile(id)) ids.push(id)
          }
          // the coarsest first, as TP ranks its requests: what is there at once stands in for the rest
          ids.sort((a, b) => a.canonical.z - b.canonical.z)
          last = { eye: at, ids, roots: manager.usedForTerrain ? ids.map((id) => (id.canonical.z > root ? id.scaledTo(root) : id)) : [] }
        }
        // each tile once, and of one that is in view MapLibre's own name of it
        const have = new Set<string>(), all: Id[] = []
        const add = (id: Id): void => {
          if (have.has(id.key)) return
          have.add(id.key)
          all.push(id)
        }
        // For heights, the coarsest tile of each place before any other: a place whose own have not come is drawn with it
        // (terrain.ts), and until it is there with none, at sea level
        if (manager.usedForTerrain) {
          for (const id of ideal) if (id.canonical.z <= root) add(id)
          for (const id of last.roots) add(id)
        }
        for (const id of ideal) add(id)
        for (const id of last.ids) add(id)
        return all
      }
      manager._updateRetainedTiles = function (this: Manager, ideal: Id[], zoom: number): unknown {
        let all = ideal
        try { all = kept(ideal) } catch { /* another MapLibre: what is in view alone */ }
        return own.call(this, all, zoom)
      }
    }
  }
  take()
  // the sources of another map provider, and the heights' when they are turned on
  map.on('styledata', take)
  map.on('sourcedataloading', take)
}
