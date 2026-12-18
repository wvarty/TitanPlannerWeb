/**
 * The ground's height anywhere, at once: from grids of heights fetched as they are first asked for. TP asks srtm's loaded
 * cells (srtm.TryGetLoadedAltitude), which here are in the services process.
 */
import type { Heights } from './load.ts'
import { gridHeight } from './mesh.ts'
import { latLngToTile, MAX_LATITUDE, tileKey, type TileId } from './tiles.ts'

/** 2.4 km across at the equator, in steps of SRTM1's 30 m or a little more */
const ZOOM = 14
export const PATCH_GRID = 64
const MOST = 400
const RETRY = 2000
interface Patch { heights?: Float32Array; used: number; loading: boolean; retryAt: number }

export class GroundPatches {
  readonly #patches = new Map<number, Patch>()
  readonly #load: (id: TileId, n: number) => Promise<Heights>
  readonly #now: () => number
  /** grows when more is known */
  version = 0

  constructor(load: (id: TileId, n: number) => Promise<Heights>, now: () => number = () => performance.now()) {
    this.#load = load
    this.#now = now
  }
  /** Undefined until it is known; 0 at sea. */
  at = (lat: number, lng: number): number | undefined => {
    if (!(Math.abs(lat) < MAX_LATITUDE)) return undefined
    const p = latLngToTile(lat, lng, ZOOM)
    const id = { x: Math.floor(p.x), y: Math.floor(p.y), z: ZOOM }
    const now = this.#now()
    let patch = this.#patches.get(tileKey(id))
    if (!patch) {
      if (this.#patches.size >= MOST) this.#forget()
      this.#patches.set(tileKey(id), (patch = { used: now, loading: false, retryAt: 0 }))
    }
    patch.used = now
    if (patch.retryAt <= now && !patch.loading) void this.#fetch(id, patch)
    const h = patch.heights && gridHeight(patch.heights, PATCH_GRID, (p.x - id.x) * PATCH_GRID, (p.y - id.y) * PATCH_GRID)
    return h === undefined || Number.isNaN(h) ? undefined : h
  }
  async #fetch(id: TileId, patch: Patch): Promise<void> {
    patch.loading = true
    const r = await this.#load(id, PATCH_GRID).catch(() => undefined)
    patch.loading = false
    const missing = !r || (r.loading && r.heights.some(Number.isNaN))
    patch.retryAt = missing ? this.#now() + RETRY : Infinity
    if (!r) return
    patch.heights = missing ? r.heights : r.heights.map((h) => (Number.isNaN(h) ? 0 : h))
    this.version++
  }
  #forget(): void {
    const old = [...this.#patches].sort((a, b) => a[1].used - b[1].used).slice(0, MOST / 4)
    for (const [key] of old) this.#patches.delete(key)
  }
}
