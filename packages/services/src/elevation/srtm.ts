/** SRTM: one-degree .hgt grids and five-degree ESRI ASCII grids, and where TP downloads them from. TP ExtLibs/Utilities/srtm.cs. */
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { writeAtomic } from '../files.ts'
import { get, type Fetch } from '../http.ts'
import { ZipReader } from '../zip.ts'

/** Rows from the north, columns from the west. */
export interface Grid { size: number; data: Int16Array }
export const VOID = -32768

/** The file holding a point's cell: the degree it is in, named by its south-west corner. */
export function cellName(lat: number, lng: number): string | undefined {
  const x = Math.floor(lng)
  const y = Math.floor(lat)
  if (!(y >= -90 && y <= 90 && x >= -180 && x <= 180)) return undefined
  return `${y >= 0 ? 'N' : 'S'}${String(Math.abs(y)).padStart(2, '0')}${x >= 0 ? 'E' : 'W'}${String(Math.abs(x)).padStart(3, '0')}.hgt`
}

/** Big-endian 16-bit heights: 1201 a side for 3 arc seconds, 3601 for 1. Undefined for any other size. */
export function parseHgt(file: Buffer): Grid | undefined {
  const size = [1201, 3601].find((n) => n * n * 2 === file.length)
  if (!size) return undefined
  const bytes = new Uint8Array(file).buffer
  Buffer.from(bytes).swap16()
  return { size, data: new Int16Array(bytes) }
}

const mix = (a: number, b: number, weight: number): number => b * weight + a * (1 - weight)

/** Height between four corners; null when one that counts towards it is missing. `x` and `y` run from the first corner to the last. */
export function bilinear(c00: number, c10: number, c01: number, c11: number, x: number, y: number, missing: (v: number) => boolean): number | null {
  const gone = (v: number, weight: number) => weight > 0 && missing(v)
  if (gone(c00, (1 - x) * (1 - y)) || gone(c10, x * (1 - y)) || gone(c01, (1 - x) * y) || gone(c11, x * y)) return null
  const v = mix(mix(c00, c10, x), mix(c01, c11, x), y)
  return v < -1000 ? null : v
}

/** TP srtm.SampleCell. */
export function sampleGrid(g: Grid, lat: number, lng: number): number | null {
  const last = g.size - 1
  const xf = (lng - Math.floor(lng)) * last
  const yf = (lat - Math.floor(lat)) * last
  const x = Math.min(Math.trunc(xf), last - 1)
  const fromSouth = Math.min(Math.trunc(yf), last - 1)
  const north = last - 1 - fromSouth
  const at = (col: number, row: number) => g.data[row * g.size + col]!
  return bilinear(at(x, north), at(x + 1, north), at(x, north + 1), at(x + 1, north + 1), xf - x, 1 - (yf - fromSouth), (v) => v === VOID)
}

/** C#'s Math.Round: a half goes to the even number. */
const roundEven = (v: number): number => {
  const f = Math.floor(v)
  return v - f === 0.5 ? f + (f % 2) : Math.round(v)
}

export interface AscGrid { columns: number; rows: number; left: number; bottom: number; cell: number; data: Int16Array; nodata: number }
/** The five-degree file a point is in, which TP uses when it is there but doesn't download. */
export const ascName = (lat: number, lng: number): string => {
  const two = (n: number) => String(n).padStart(2, '0')
  return `srtm_${two(roundEven((lng + 2.5 + 180) / 5))}_${two(roundEven((60 - lat + 2.5) / 5))}.asc`
}
export function parseAsc(text: string): AscGrid | undefined {
  const head: Record<string, number> = {}
  let at = 0
  for (;;) {
    const end = text.indexOf('\n', at)
    const m = /^([A-Za-z_]+)\s+(\S+)\s*$/.exec(text.slice(at, end < 0 ? undefined : end))
    if (!m || end < 0) break
    head[m[1]!.toLowerCase()] = Number(m[2])
    at = end + 1
  }
  const { ncols: columns, nrows: rows, xllcorner: left, yllcorner: bottom, cellsize: cell, nodata_value: nodata = -9999 } = head
  if (!columns || !rows || left === undefined || bottom === undefined || !cell || columns * rows > 1e8) return undefined
  const data = new Int16Array(columns * rows)
  const number = /-?\d+(\.\d+)?/g
  number.lastIndex = at
  for (let i = 0; i < data.length; i++) {
    const m = number.exec(text)
    if (!m) return undefined
    data[i] = Math.trunc(Number(m[0]))
  }
  return { columns, rows, left, bottom, cell, data, nodata }
}
/** The value whose square the point is in, without interpolation, as TP. */
export function sampleAsc(g: AscGrid, lat: number, lng: number): number | null {
  const f = Math.fround
  const row = g.rows - Math.trunc(f(f(lat - roundEven(g.bottom)) / f(g.cell)))
  const col = Math.trunc(f(f(lng - roundEven(g.left)) / f(g.cell)))
  if (row < 0 || row >= g.rows || col < 0 || col >= g.columns) return null
  const v = g.data[row * g.columns + col]!
  return v === g.nodata || v < -1000 ? null : v
}

export const SRTM1_URL = 'https://terrain.ardupilot.org/SRTM1/'
export const SRTM3_URL = 'https://terrain.ardupilot.org/SRTM3/'
const LISTING_MS = 7 * 86_400_000

/** Downloads cells, one at a time and no more than one a second, as TP. */
export class SrtmDownloads {
  readonly #dir: string
  readonly #fetch: Fetch
  readonly #signal: AbortSignal
  readonly #gap: number
  readonly #ocean = new Set<string>()
  #last: Promise<unknown> = Promise.resolve()
  constructor(dir: string, fetch: Fetch, signal: AbortSignal, gap = 1000) {
    this.#dir = dir
    this.#fetch = fetch
    this.#signal = signal
    this.#gap = gap
  }
  isOcean(name: string): boolean {
    return this.#ocean.has(name)
  }

  /** Resolves when the cell is on disk or known to be ocean; `missing` when the lists don't settle which. */
  get(name: string): Promise<'file' | 'ocean' | 'missing'> {
    const run = this.#last.then(() => this.#get(name))
    this.#last = run.catch(() => undefined).then(() => this.#signal.aborted ? undefined : new Promise((r) => setTimeout(r, this.#gap).unref()))
    return run
  }

  async #get(name: string): Promise<'file' | 'ocean' | 'missing'> {
    this.#signal.throwIfAborted()
    if ((await stat(join(this.#dir, name)).catch(() => undefined))?.size) return 'file'
    let checked = 0
    const inList = async (url: string) => {
      const files = await this.#listing(url)
      checked += files.length
      return files.find((f) => f.includes(name))
    }
    // 1 arc second first
    let found = await inList(SRTM1_URL)
    const regions = found ? [] : (await this.#listing(SRTM3_URL)).filter((u) => u.endsWith('/'))
    for (const region of regions) {
      found = await inList(region)
      if (found) break
    }
    if (found) {
      await this.#unpack(found, name)
      return 'file'
    }
    // every list was read and has its usual length, so the cell isn't missing but sea
    if (regions.length + 1 >= 9 && checked > 38_000) {
      this.#ocean.add(name)
      return 'ocean'
    }
    return 'missing'
  }

  async #unpack(url: string, name: string): Promise<void> {
    await mkdir(this.#dir, { recursive: true })
    const path = join(this.#dir, `${name}.zip`)
    const { data } = await get(this.#fetch, url, { signal: this.#signal, timeout: 300_000 })
    await writeAtomic(path, data)
    try {
      const zip = await ZipReader.open(path)
      try {
        const entry = zip.entries.find((e) => basename(e.name).toLowerCase() === name.toLowerCase())
        if (!entry) throw new Error(`${name} is not in ${url}`)
        await writeAtomic(join(this.#dir, name), await zip.read(entry))
      } finally {
        await zip.close()
      }
    } finally {
      await rm(path, { force: true })
    }
  }

  /** The links on a folder's page, kept for a week in a file named after the folder. */
  async #listing(url: string): Promise<string[]> {
    const file = join(this.#dir, basename(new URL(url).pathname))
    const s = await stat(file).catch(() => undefined)
    if (s?.size && s.mtimeMs + LISTING_MS > Date.now()) return (await readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean)
    const page = new TextDecoder().decode((await get(this.#fetch, url, { signal: this.#signal, timeout: 100_000 })).data)
    const base = url.replace(/\/+$/, '')
    const list = [...page.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]!)
      .filter((h) => !h.includes('..') && !h.includes('http') && !h.endsWith('/srtm/version2_1/')).map((h) => `${base}/${h}`)
    await writeAtomic(file, list.join('\n') + '\n')
    return list
  }
}
