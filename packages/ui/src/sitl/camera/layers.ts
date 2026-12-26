/**
 * The map round the camera as a stack of tile mosaics ("clipmaps"), one for each zoom, all as many tiles wide and moving with
 * the camera: fine ones reach a few hundred meters, coarse ones to the horizon. Here is which tiles they hold; the pictures of
 * them are clipmap.ts's. The maintainer's ardupilot-sitl, sitl_video.py Clipmap.
 *
 * Tile (x, y) of a level lives in slot (x mod n, y mod n), so when the camera moves a tile's width only the row coming into
 * reach is loaded, and the rest stay where they are. Where a level has no tile (yet) the shaders take the next coarser one's.
 */
export const TILE = 256
/** m round the equator (Web Mercator) */
export const EARTH = 40_075_016.686
export type Kind = 'image' | 'height'
export interface Stack { kind: Kind; /** the finest level's zoom */ zoom: number; levels: number; /** tiles across each */ n: number }
export const IMAGE: Stack = { kind: 'image', zoom: 19, levels: 12, n: 6 }
export const HEIGHT: Stack = { kind: 'height', zoom: 14, levels: 9, n: 4 }

export interface TileKey { kind: Kind; z: number; x: number; y: number }
/** A picture as its brightness, and its color at half the size; or heights in m. */
export type TileData = { luma: Uint8Array; chroma: Uint8Array } | { heights: Float32Array }
/** `none`: there is no such tile. Null: it couldn't be fetched. */
export type Fetched = TileData | 'none' | null

/** Web Mercator, both axes 0..1, y from the north. */
export function mercator(lat: number, lng: number): { x: number; y: number } {
  const s = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180)
  return { x: (lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
}
/** The height at a place in a tile, 0..1 from its north-west corner, between its four nearest samples. */
export function tileHeight(a: Float32Array, u: number, v: number): number {
  const x = Math.min(Math.max(u * TILE - 0.5, 0), TILE - 1), y = Math.min(Math.max(v * TILE - 0.5, 0), TILE - 1)
  const i = Math.min(Math.trunc(x), TILE - 2), j = Math.min(Math.trunc(y), TILE - 2), at = j * TILE + i
  const top = a[at]! + (a[at + 1]! - a[at]!) * (x - i), low = a[at + TILE]! + (a[at + TILE + 1]! - a[at + TILE]!) * (x - i)
  return top + (low - top) * (y - j)
}
const mod = (a: number, n: number) => ((a % n) + n) % n

/** wanted, there, or none to be had; or when it failed, ms */
type State = 'wanted' | 'loaded' | 'none' | number
interface Level { origin: { x: number; y: number } | undefined; eye: { x: number; y: number }; tiles: Map<string, State> }
export interface Tiles { want(key: TileKey, priority: number): void; drop(key: TileKey): void }
/** Where tiles go: `x` and `y` are the slot's; null blanks it. */
export type Put = (level: number, x: number, y: number, data: TileData | null) => void

const FAILED_MS = 20_000
const nameOf = (x: number, y: number) => `${x} ${y}`
const placeOf = (name: string) => { const [x, y] = name.split(' ').map(Number); return { x: x!, y: y! } }

export class Layers {
  readonly stack: Stack
  readonly #tiles: Tiles
  readonly #put: Put
  readonly #levels: Level[]
  readonly #heights = new Map<string, Float32Array>()
  #retried = 0

  constructor(stack: Stack, tiles: Tiles, put: Put) {
    this.stack = stack
    this.#tiles = tiles
    this.#put = put
    this.#levels = Array.from({ length: stack.levels }, () => ({ origin: undefined, eye: { x: 0, y: 0 }, tiles: new Map() }))
  }

  /**
   * Moves every level's window with the camera: centered on it, or `ahead` of it (tiles east and south), so that most of it lies
   * where the camera looks. For each level where the camera is: in tiles within the mosaic (x, y) and within the window (z, w).
   */
  update(x: number, y: number, now: number, ahead: readonly [number, number] = [0, 0]): Float32Array {
    const { n, zoom } = this.stack, out = new Float32Array(this.#levels.length * 4)
    this.#levels.forEach((level, i) => {
      const scale = 2 ** (zoom - i), tx = x * scale, ty = y * scale, cx = tx + ahead[0], cy = ty + ahead[1]
      level.eye = { x: tx, y: ty }
      let o = level.origin
      if (!o || Math.abs(cx - o.x - n / 2) > 0.75 || Math.abs(cy - o.y - n / 2) > 0.75) o = this.#move(i, level, Math.round(cx) - n / 2, Math.round(cy) - n / 2)
      out.set([mod(tx, n), mod(ty, n), tx - o.x, ty - o.y], i * 4)
    })
    if (now - this.#retried > 5000) {
      this.#retried = now
      this.#levels.forEach((level, i) => {
        for (const [name, s] of level.tiles) {
          if (typeof s !== 'number' || now - s < FAILED_MS) continue
          level.tiles.set(name, 'wanted')
          this.#ask(i, level, name)
        }
      })
    }
    return out
  }
  #key(i: number, name: string): TileKey { return { kind: this.stack.kind, z: this.stack.zoom - i, ...placeOf(name) } }
  #move(i: number, level: Level, x0: number, y0: number): { x: number; y: number } {
    const { n } = this.stack, old = level.tiles, next = new Map<string, State>()
    for (let x = x0; x < x0 + n; x++) for (let y = y0; y < y0 + n; y++) {
      const name = nameOf(x, y), had = old.get(name)
      next.set(name, had ?? 'wanted')
      // what is left in the slot it will come into belongs somewhere else
      if (had === undefined) this.#put(i, mod(x, n), mod(y, n), null)
    }
    for (const name of old.keys()) {
      if (next.has(name)) continue
      this.#tiles.drop(this.#key(i, name))
      this.#heights.delete(`${i} ${name}`)
    }
    level.tiles = next
    for (const name of next.keys()) if (!old.has(name)) this.#ask(i, level, name)
    return (level.origin = { x: x0, y: y0 })
  }
  /** Coarse levels first: they cover everything at once, and the finer ones sharpen it from the camera outwards. */
  #ask(i: number, { eye }: Level, name: string): void {
    const { x, y } = placeOf(name), away = Math.hypot(x + 0.5 - eye.x, y + 0.5 - eye.y) / this.stack.n
    this.#tiles.want(this.#key(i, name), this.stack.levels - i + Math.min(away, 0.99))
  }

  receive({ z, x, y }: TileKey, data: Fetched, now: number): void {
    const { n, zoom } = this.stack, i = zoom - z, level = this.#levels[i], name = nameOf(x, y)
    if (level?.tiles.get(name) !== 'wanted') return
    level.tiles.set(name, data === null ? now : data === 'none' ? 'none' : 'loaded')
    if (data === null || data === 'none') return
    this.#put(i, mod(x, n), mod(y, n), data)
    if ('heights' in data) this.#heights.set(`${i} ${name}`, data.heights)
  }
  get loading(): number {
    return this.#levels.reduce((sum, l) => sum + [...l.tiles.values()].filter((s) => s === 'wanted').length, 0)
  }
  /** The ground's height from the finest level that has it there. */
  height(x: number, y: number): number | undefined {
    for (let i = 0; i < this.#levels.length; i++) {
      const scale = 2 ** (this.stack.zoom - i), tx = x * scale, ty = y * scale
      const a = this.#heights.get(`${i} ${nameOf(Math.floor(tx), Math.floor(ty))}`)
      if (a) return tileHeight(a, tx - Math.floor(tx), ty - Math.floor(ty))
    }
    return undefined
  }
}
