/** Ground height at a point: GeoTIFF, DTED, then SRTM, downloading the cells it lacks. TP srtm.getAltitude. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stat } from 'node:fs/promises'
import type { MapArea } from '@tgcs/core/api/services.ts'
import { forEachLimit, walk } from '../files.ts'
import { BLOCK, openGeoTiff, readBlock, type GeoFile } from '../geotiff.ts'
import type { Fetch } from '../http.ts'
import { covers, findDted, readDted, sampleDted, type DtedFile, type DtedGrid } from './dted.ts'
import { ascName, bilinear, cellName, parseAsc, parseHgt, sampleAsc, sampleGrid, SrtmDownloads, type AscGrid, type Grid } from './srtm.ts'

/** A 1 arc second cell is 26 MB */
const MEMORY = 256 * 1024 * 1024
const CELLS_AT_ONCE = 4
/** after a download fails */
const RETRY_MS = 30_000
/** a cell that isn't on disk is not looked for again this long */
const ABSENT_MS = 2000

export interface Altitude { alt: number; source: 'SRTM' | 'ASCII' | 'DTED' | 'GeoTIFF' | 'Ocean' }
type Sized = { data: { byteLength: number } }

/** Loaded grids, the least recently used dropped once they pass the limit. Loads of the same one are shared. */
class Grids {
  readonly #limit: number
  readonly #held = new Map<string, { load: Promise<Sized | undefined>; bytes: number }>()
  constructor(limit: number) {
    this.#limit = limit
  }
  get<T extends Sized>(key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
    const was = this.#held.get(key)
    if (was) {
      this.#held.delete(key)
      this.#held.set(key, was)
      return was.load as Promise<T | undefined>
    }
    const entry = { load: load(), bytes: 0 }
    this.#held.set(key, entry)
    entry.load.then((g) => {
      entry.bytes = g?.data.byteLength ?? 0
      let total = [...this.#held.values()].reduce((n, e) => n + e.bytes, 0)
      for (const [k, e] of this.#held) {
        if (total <= this.#limit) break
        if (e === entry || !e.bytes) continue
        this.#held.delete(k)
        total -= e.bytes
      }
    }, () => this.#held.delete(key))
    return entry.load as Promise<T | undefined>
  }
  drop(key: string): void {
    this.#held.delete(key)
  }
  get keys(): string[] {
    return [...this.#held.keys()]
  }
}

export class Elevation {
  /** nothing is downloaded */
  cacheOnly = false
  readonly grids: Grids
  readonly #dir: string
  readonly #downloads: SrtmDownloads
  readonly #getting = new Map<string, Promise<'file' | 'ocean' | 'missing'>>()
  readonly #failed = new Map<string, number>()
  /** until when a cell is known not to be on disk. A grid over one asks for thousands of points: two files looked for at each took seconds a tile. */
  readonly #absent = new Map<string, number>()
  #folders: string[] = []
  #dted: Promise<DtedFile[]> | undefined
  #tiffs: Promise<{ files: GeoFile[]; skipped: { path: string; why: string }[] }> | undefined

  constructor(dir: string, fetch: Fetch, signal: AbortSignal, o: { gap?: number; memory?: number } = {}) {
    this.#dir = dir
    this.grids = new Grids(o.memory ?? MEMORY)
    this.#downloads = new SrtmDownloads(dir, fetch, signal, o.gap)
  }

  /** More folders with DTED files, besides the elevation folder itself. TP DTED.AddCustomDirectory. */
  set folders(folders: string[]) {
    const same = folders.join('\n') === this.#folders.join('\n')
    this.#folders = folders
    this.#dted = undefined
    // reading every GeoTIFF's header takes a while, and any setting that changes comes through here
    if (same) return
    void this.rescan()
  }
  /** Looks for GeoTIFF and DTED files again. TP does so when it starts. */
  rescan(signal?: AbortSignal, progress?: (done: number, file: string) => void): ReturnType<Elevation['geotiffs']> {
    const old = this.#tiffs
    this.#dted = undefined
    void old?.then((o) => o.files.forEach((f) => f.close()))
    return (this.#tiffs = this.#scan(signal, progress))
  }
  /** The GeoTIFF files in the elevation folder and the user's own, the finest first. */
  geotiffs(): Promise<{ files: GeoFile[]; skipped: { path: string; why: string }[] }> {
    return (this.#tiffs ??= this.#scan())
  }
  async #scan(signal?: AbortSignal, progress?: (done: number, file: string) => void) {
    const paths = new Set<string>()
    for (const folder of [this.#dir, ...this.#folders]) {
      for await (const path of walk(folder)) if (/\.tiff?$/i.test(path)) paths.add(path)
    }
    const files: GeoFile[] = []
    const skipped: { path: string; why: string }[] = []
    let done = 0
    await forEachLimit(paths, 4, async (path) => {
      try {
        files.push(await openGeoTiff(path))
      } catch (e) {
        skipped.push({ path, why: e instanceof Error ? e.message : String(e) })
      }
      progress?.(++done, path)
    }, signal)
    files.sort((a, b) => a.resolution - b.resolution)
    return { files, skipped }
  }
  async #geotiff(lat: number, lng: number): Promise<number | null> {
    for (const f of (await this.geotiffs()).files) {
      if (f.kind !== 'elevation' || lng < f.area.west || lng > f.area.east || lat < f.area.south || lat > f.area.north) continue
      const [col, row] = f.toPixel(lng, lat)
      // heights belong to the middle of a pixel; the half pixel about the edge takes the edge's
      if (!(col >= 0 && row >= 0 && col <= f.width && row <= f.height)) continue
      const x = Math.min(Math.max(col - 0.5, 0), f.width - 1)
      const y = Math.min(Math.max(row - 0.5, 0), f.height - 1)
      const x0 = Math.min(Math.floor(x), Math.max(f.width - 2, 0))
      const y0 = Math.min(Math.floor(y), Math.max(f.height - 2, 0))
      const bx = Math.floor(x0 / BLOCK)
      const by = Math.floor(y0 / BLOCK)
      const block = await this.grids.get(`${f.path}#${bx},${by}`, () => readBlock(f, bx, by)).catch(() => undefined)
      if (!block) continue
      const at = (c: number, r: number) => block.data[(Math.min(r, f.height - 1) - by * BLOCK) * block.width + Math.min(c, f.width - 1) - bx * BLOCK]!
      const alt = bilinear(at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1), x - x0, y - y0, Number.isNaN)
      if (alt !== null) return alt
    }
    return null
  }

  /** The one-degree cells of an area that have no heights on disk. Those known to be sea are not among them. */
  async missing(area: MapArea, limit = 400): Promise<{ name: string; area: MapArea }[]> {
    const out: { name: string; area: MapArea }[] = []
    const dted = await (this.#dted ??= findDted([this.#dir, ...this.#folders]))
    const { files } = await this.geotiffs()
    for (let south = Math.floor(area.south); south < area.north; south++) {
      for (let west = Math.floor(area.west); west < area.east; west++) {
        const name = cellName(south, west)
        if (!name || this.#downloads.isOcean(name)) continue
        const part = { west: Math.max(west, area.west), south: Math.max(south, area.south), east: Math.min(west + 1, area.east), north: Math.min(south + 1, area.north) }
        const within = (a: MapArea) => a.west <= part.west && a.east >= part.east && a.south <= part.south && a.north >= part.north
        if (files.some((f) => f.kind === 'elevation' && within(f.area))) continue
        if (dted.some((d) => covers(d, part.south, part.west) && covers(d, part.north, part.east))) continue
        const there = (file: string) => stat(join(this.#dir, file)).then((s) => s.size > 0, () => false)
        if ((await there(name)) || (await there(ascName(south + 0.5, west + 0.5)))) continue
        out.push({ name: name.replace('.hgt', ''), area: { west, south, east: west + 1, north: south + 1 } })
        if (out.length >= limit) return out
      }
    }
    return out
  }

  /** A few cells at a time: a long route has more of them than fit in memory, and another call's download waits for no more than those. */
  async at(points: { lat: number; lng: number }[]): Promise<(number | null)[]> {
    const heights = points.map((): number | null => null)
    const cells = new Map<string | undefined, number[]>()
    points.forEach((p, i) => {
      const name = cellName(p.lat, p.lng), cell = cells.get(name)
      if (cell) cell.push(i)
      else cells.set(name, [i])
    })
    await forEachLimit(cells.values(), CELLS_AT_ONCE, async (cell) => {
      await Promise.all(cell.map(async (i) => { heights[i] = (await this.altitude(points[i]!.lat, points[i]!.lng))?.alt ?? null }))
    })
    return heights
  }

  /** whether cells are being downloaded, or will be tried again */
  get fetching(): boolean {
    return !this.cacheOnly && this.#getting.size + this.#failed.size > 0
  }

  /** `fetch` is about a cell that isn't here: wait for its download, let it come while the answer is null, or leave it. */
  async altitude(lat: number, lng: number, fetch: 'now' | 'later' | 'never' = 'now'): Promise<Altitude | null> {
    const name = cellName(lat, lng)
    if (!name) return null
    const fine = await this.#geotiff(lat, lng)
    if (fine !== null) return { alt: fine, source: 'GeoTIFF' }
    for (const file of await (this.#dted ??= findDted([this.#dir, ...this.#folders]))) {
      if (!covers(file, lat, lng)) continue
      const grid = await this.grids.get<DtedGrid>(file.path, () => readDted(file).catch(() => undefined))
      const alt = grid && sampleDted(grid, lat, lng)
      if (alt !== null && alt !== undefined) return { alt, source: 'DTED' }
    }
    if (this.#downloads.isOcean(name)) return { alt: 0, source: 'Ocean' }
    if (!((this.#absent.get(name) ?? 0) > Date.now())) {
      const cell = await this.#cell(name)
      if (cell) return found(sampleGrid(cell, lat, lng), 'SRTM')
      const ascii = ascName(lat, lng)
      const asc = await this.grids.get<AscGrid>(ascii, async () => {
        const text = await readFile(join(this.#dir, ascii), 'latin1').catch(() => undefined)
        return text === undefined ? undefined : parseAsc(text)
      })
      if (asc) return found(sampleAsc(asc, lat, lng), 'ASCII')
      this.grids.drop(ascii)
      this.#absent.set(name, Date.now() + ABSENT_MS)
    }

    if (fetch === 'never' || this.cacheOnly || (this.#failed.get(name) ?? 0) > Date.now()) return null
    const coming = this.#download(name)
    if (fetch === 'later') return null
    const got = await coming
    if (got === 'ocean') return { alt: 0, source: 'Ocean' }
    if (got === 'missing') return null
    const fresh = await this.#cell(name)
    return fresh ? found(sampleGrid(fresh, lat, lng), 'SRTM') : null
  }

  /** The cell on disk. One that can't be used stays known as such, so that its 26 MB are not read for every point. */
  async #cell(name: string): Promise<Grid | undefined> {
    const loaded = await this.grids.get<Grid | { size: 0; data: Int16Array }>(name, async () => {
      const file = await readFile(join(this.#dir, name)).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return undefined
        throw e
      })
      return file && (parseHgt(file) ?? { size: 0, data: new Int16Array() })
    }).catch(() => undefined)
    if (!loaded) this.grids.drop(name)
    return loaded?.size ? loaded : undefined
  }

  #download(name: string): Promise<'file' | 'ocean' | 'missing'> {
    let getting = this.#getting.get(name)
    if (!getting) {
      getting = this.#downloads.get(name).catch(() => 'missing' as const).then((r) => {
        if (r === 'missing') this.#failed.set(name, Date.now() + RETRY_MS)
        else this.#failed.delete(name)
        // here, once: every point that waited reading its 26 MB again took gigabytes
        this.grids.drop(name)
        this.#absent.delete(name)
        return r
      }).finally(() => this.#getting.delete(name))
      this.#getting.set(name, getting)
    }
    return getting
  }
}

const found = (alt: number | null, source: Altitude['source']): Altitude | null => (alt === null ? null : { alt, source })
