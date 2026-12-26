/** Fetches and decodes the tiles a camera's map asks for, through the app's own cache of tiles. sitl_video.py TileStore. */
import { TILE, type Fetched, type TileKey, type Tiles } from './layers.ts'

/** the services' providers.ts has them for this alone */
const PROVIDER = { image: 'ArcGIS_World_Imagery', height: 'Terrarium' } as const
/** The services fetch eight at once for all the maps. */
const AT_ONCE = 6
/** Esri's picture that says there is none: its size, and the FNV-1a hash of it */
const NO_PICTURE = { size: 2521, hash: 0x92d9118f }

const same = (a: TileKey, b: TileKey) => a.kind === b.kind && a.z === b.z && a.x === b.x && a.y === b.y
const hash = (b: Uint8Array) => b.reduce((h, v) => Math.imul(h ^ v, 0x01000193) >>> 0, 0x811c9dc5)

export class TileStore implements Tiles {
  /** fetched, and not taken yet */
  readonly done: { key: TileKey; data: Fetched }[] = []
  /** Whether the last that wasn't on the disk could be fetched. */
  online = true
  readonly #wanted: { key: TileKey; priority: number }[] = []
  readonly #came: () => void
  readonly #stopping = new AbortController()
  #running = 0

  constructor(came: () => void) { this.#came = came }

  want(key: TileKey, priority: number): void {
    this.#wanted.push({ key, priority })
    // after all that are asked for together
    queueMicrotask(() => this.#next())
  }
  drop(key: TileKey): void {
    const at = this.#wanted.findIndex((w) => same(w.key, key))
    if (at >= 0) this.#wanted.splice(at, 1)
  }
  stop(): void {
    this.#stopping.abort()
    this.#wanted.length = this.done.length = 0
  }
  #next(): void {
    while (this.#running < AT_ONCE && this.#wanted.length) {
      const first = this.#wanted.reduce((best, w, i, all) => (w.priority < all[best]!.priority ? i : best), 0)
      const { key } = this.#wanted.splice(first, 1)[0]!
      this.#running++
      void this.load(key).catch(() => null).then((data) => {
        this.#running--
        if (this.#stopping.signal.aborted) return
        this.done.push({ key, data })
        this.#came()
        this.#next()
      })
    }
  }
  /** One tile, at once. It throws when it can't be fetched. */
  async load({ kind, z, x, y }: TileKey): Promise<Fetched> {
    const n = 2 ** z
    if (y < 0 || y >= n) return 'none'
    let r: Response
    try {
      r = await fetch(`tile://${PROVIDER[kind]}/${z}/${((x % n) + n) % n}/${y}`, { signal: this.#stopping.signal })
      if (!r.ok && r.status !== 404) throw new Error(`Status ${r.status}`)
    } catch (e) {
      this.online = false
      throw e
    }
    this.online = true
    if (r.status === 404) return 'none'
    const data = new Uint8Array(await r.arrayBuffer())
    if (kind === 'image' && data.length === NO_PICTURE.size && hash(data) === NO_PICTURE.hash) return 'none'
    return decode(kind, data)
  }
}

let canvas: OffscreenCanvasRenderingContext2D | undefined
async function decode(kind: TileKey['kind'], data: Uint8Array<ArrayBuffer>): Promise<Fetched> {
  // the colors as they are in the file: heights are written in them
  const image = await createImageBitmap(new Blob([data]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  canvas ??= new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true })!
  canvas.drawImage(image, 0, 0, TILE, TILE)
  image.close()
  const rgba = canvas.getImageData(0, 0, TILE, TILE).data
  return kind === 'image' ? toYcc(rgba) : { heights: toHeights(rgba) }
}
/** As a JPEG has it (BT.601, full range): brightness, and color at half the size. */
export function toYcc(rgba: Uint8ClampedArray): { luma: Uint8Array; chroma: Uint8Array } {
  const luma = new Uint8Array(TILE * TILE), half = TILE / 2, chroma = new Uint8Array(half * half * 2)
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) luma[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]! + 0.5
  for (let y = 0, to = 0; y < half; y++) for (let x = 0; x < half; x++, to += 2) {
    const a = (y * TILE + x) * 8, b = a + TILE * 4
    const sum = (c: number) => (rgba[a + c]! + rgba[a + 4 + c]! + rgba[b + c]! + rgba[b + 4 + c]!) / 4
    const red = sum(0), green = sum(1), blue = sum(2)
    chroma[to] = Math.min(255, 128.5 - 0.168736 * red - 0.331264 * green + 0.5 * blue)
    chroma[to + 1] = Math.min(255, 128.5 + 0.5 * red - 0.418688 * green - 0.081312 * blue)
  }
  return { luma, chroma }
}
/** Terrarium: red × 256 + green + blue / 256 − 32768 m. The tiles have the sea floor too, and the sea is level. */
export function toHeights(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(TILE * TILE)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = Math.max(rgba[p]! * 256 + rgba[p + 1]! + rgba[p + 2]! / 256 - 32_768, 0)
  return out
}
