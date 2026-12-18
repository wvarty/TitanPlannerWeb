/**
 * Offline map areas and .mappack files. TP Utilities/OfflineMapRegistry.cs and OfflineMapPack.cs; the list and the
 * manifest use TP's field names, so either program reads the other's.
 */
import type { MapArea, OfflineArea, OfflineAreaStats, OfflinePreview, PackImport, PackInfo } from '@tpn/core/api/services.ts'
import type { Progress } from '@tpn/core/api/link.ts'
import { randomUUID } from 'node:crypto'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { z } from 'zod'
import { writeAtomic } from '../files.ts'
import { ZipReader, ZipWriter } from '../zip.ts'
import { isFolderName, type TileCache } from './cache.ts'
import { rangeCount, type TileRange } from './mercator.ts'
import { areaOf, findProvider, layersOf, providers, rangeOf } from './providers.ts'
import { OWN_GRID } from './tiles.ts'

const MANIFEST = 'manifest.json'
const TILE_ENTRY = /^tiles\/([^/\\]+)\/(\d{1,2})\/(\d{1,9})\/(\d{1,9})\.(jpg|jpeg|png)$/i
const MAX_TILE = 32 * 1024 * 1024

const lat = z.number().min(-90).max(90)
const lng = z.number().min(-180).max(180)
const regionSchema = z.object({
  Id: z.string().nullish(), Name: z.string().nullish(), Provider: z.string().min(1), TopLat: lat, LeftLng: lng, BottomLat: lat, RightLng: lng,
  MinZoom: z.number().int().min(0).max(24), MaxZoom: z.number().int().min(0).max(24), Created: z.string().nullish(), Source: z.string().nullish(),
})
type Region = z.infer<typeof regionSchema>
const manifestSchema = z.object({ Application: z.string().nullish(), Created: z.string().nullish(), Regions: z.array(z.unknown()).nullish() })

const newId = (): string => randomUUID().replaceAll('-', '')
const time = (iso: string | null | undefined): number | null => {
  const t = Date.parse(iso ?? '')
  return Number.isNaN(t) ? null : t
}
const toArea = (r: Region): OfflineArea => ({
  id: r.Id || newId(), name: r.Name ?? '', provider: r.Provider, area: { west: r.LeftLng, south: r.BottomLat, east: r.RightLng, north: r.TopLat },
  minZoom: r.MinZoom, maxZoom: r.MaxZoom, created: time(r.Created) ?? 0, source: r.Source ?? '',
})
const toRegion = (a: OfflineArea): Region => ({
  Id: a.id, Name: a.name, Provider: a.provider, TopLat: a.area.north, LeftLng: a.area.west, BottomLat: a.area.south, RightLng: a.area.east,
  MinZoom: a.minZoom, MaxZoom: a.maxZoom, Created: new Date(a.created).toISOString(), Source: a.source,
})
const readRegions = (list: unknown[]): OfflineArea[] => list.flatMap((r) => {
  const p = regionSchema.safeParse(r)
  return p.success ? [toArea(p.data)] : []
})
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-7
const sameTiles = (a: OfflineArea, b: OfflineArea): boolean =>
  a.provider === b.provider && a.minZoom === b.minZoom && a.maxZoom === b.maxZoom &&
  near(a.area.north, b.area.north) && near(a.area.south, b.area.south) && near(a.area.west, b.area.west) && near(a.area.east, b.area.east)

/** A provider by its name or by the folder of one of its layers. TP OfflineMapPack.FindProvider. */
const providerOfFolder = (name: string): string | undefined => findProvider(name)?.id ?? providers.find((p) => p.layers?.includes(name))?.id

/** The folders and tile rows an area has at each zoom. Nothing for a provider we don't have, as TP. */
function* rows(a: OfflineArea): Generator<{ folder: string; zoom: number; range: TileRange }> {
  const p = findProvider(a.provider)
  if (!p) return
  for (const folder of layersOf(a.provider)) {
    if (findProvider(folder)?.local) continue
    for (let zoom = a.minZoom; zoom <= a.maxZoom; zoom++) {
      if (p.grid && zoom > p.grid.maxZoom) return
      const r = rangeOf(p, a.area, zoom)
      const last = 2 ** zoom - 1
      yield { folder, zoom, range: findProvider(folder)?.invertedY ? { ...r, y1: last - r.y2, y2: last - r.y1 } : r }
    }
  }
}
const expectedTiles = (a: OfflineArea): number => [...rows(a)].reduce((n, r) => n + rangeCount(r.range), 0)

export class OfflineMaps {
  readonly #cache: TileCache
  readonly #file: string
  readonly #changed: (areas: OfflineArea[]) => void
  #loaded: Promise<OfflineArea[]> | undefined
  #saving: Promise<unknown> = Promise.resolve()

  constructor(cache: TileCache, file: string, changed: (areas: OfflineArea[]) => void) {
    this.#cache = cache
    this.#file = file
    this.#changed = changed
  }

  #all(): Promise<OfflineArea[]> {
    return (this.#loaded ??= readFile(this.#file, 'utf8').then((text) => {
      const list: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
      return Array.isArray(list) ? readRegions(list) : []
    }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return []
      // the next save would overwrite a list that a person may still be able to mend
      throw new Error(`Can't read ${this.#file}: ${e.message}`, { cause: e })
    }))
  }
  async areas(): Promise<OfflineArea[]> {
    return (await this.#all()).map((a) => ({ ...a })).sort((a, b) => b.created - a.created)
  }
  async #find(id: string): Promise<OfflineArea> {
    const a = (await this.#all()).find((r) => r.id === id)
    if (!a) throw new Error('That map area is no longer in the list')
    return a
  }
  async #save(change: (list: OfflineArea[]) => OfflineArea[]): Promise<void> {
    const run = this.#saving.then(async () => {
      const list = change(await this.#all())
      await writeAtomic(this.#file, JSON.stringify(list.map(toRegion), null, 2))
      this.#loaded = Promise.resolve(list)
    })
    this.#saving = run.catch(() => undefined)
    await run
    this.#changed(await this.areas())
  }
  /** Adds areas, but for those that describe the same tiles as one that is there. */
  async add(areas: OfflineArea[]): Promise<void> {
    if (!areas.length) return
    await this.#save((list) => areas.reduce((all, a) => (all.some((b) => sameTiles(a, b)) ? all : [...all, a]), list))
  }
  async record(name: string, provider: string, area: MapArea, minZoom: number, maxZoom: number): Promise<OfflineArea> {
    const a: OfflineArea = { id: newId(), name, provider, area, minZoom, maxZoom, created: Date.now(), source: 'Downloaded' }
    await this.add([a])
    return (await this.#all()).find((b) => sameTiles(a, b)) ?? a
  }
  async rename(id: string, name: string): Promise<void> {
    await this.#find(id)
    await this.#save((list) => list.map((a) => (a.id === id ? { ...a, name } : a)))
  }

  /** Every cached tile of an area: its path under the cache, and on disk. TP OfflineMapPack.EnumerateTiles. */
  async *#tiles(a: OfflineArea): AsyncGenerator<{ key: string; file: string }> {
    for (const { folder, zoom, range } of rows(a)) {
      const dir = join(this.#cache.root, folder, String(zoom))
      const onDisk = (await readdir(dir).catch(() => [])).filter((y) => /^\d+$/.test(y) && Number(y) >= range.y1 && Number(y) <= range.y2)
      for (const y of onDisk) {
        for (const name of await readdir(join(dir, y)).catch(() => [])) {
          const x = /^(\d+)\.(jpg|jpeg|png)$/i.exec(name)?.[1]
          if (x === undefined || Number(x) < range.x1 || Number(x) > range.x2) continue
          yield { key: `${folder}/${zoom}/${y}/${name}`, file: join(dir, y, name) }
        }
      }
    }
  }

  async stats(id: string): Promise<OfflineAreaStats> {
    const a = await this.#find(id)
    const s = { tiles: 0, bytes: 0, expected: expectedTiles(a) }
    for await (const t of this.#tiles(a)) {
      s.tiles++
      s.bytes += (await stat(t.file).catch(() => undefined))?.size ?? 0
    }
    return s
  }

  /** The tiles for a picture of an area: the highest zoom that fits. TP OfflineMapPack.RenderPreview. */
  async preview(id: string, side: number): Promise<OfflinePreview | null> {
    const a = await this.#find(id)
    const p = findProvider(a.provider)
    if (!p) return null
    const fits = (r: TileRange) => r.x2 - r.x1 < side && r.y2 - r.y1 < side
    let zoom = Math.min(a.maxZoom, p.grid?.maxZoom ?? 24)
    while (zoom > a.minZoom && !fits(rangeOf(p, a.area, zoom))) zoom--
    const r = rangeOf(p, a.area, zoom)
    if (!rangeCount(r)) return null
    const partial = !fits(r)
    const middle = (from: number, to: number): [number, number] => {
      if (to - from < side) return [from, to]
      const first = Math.trunc((from + to) / 2) - Math.trunc(side / 2)
      return [first, first + side - 1]
    }
    const [x1, x2] = middle(r.x1, r.x2)
    const [y1, y2] = middle(r.y1, r.y2)
    const layers = layersOf(a.provider).filter((l) => !findProvider(l)?.local)
    const present: [number, number, number][] = []
    for (const [i, layer] of layers.entries()) {
      for (let x = x1; x <= x2; x++) {
        for (let y = y1; y <= y2; y++) {
          if (await this.#cache.has(layer, zoom, x, findProvider(layer)?.invertedY ? 2 ** zoom - 1 - y : y)) present.push([i, x, y])
        }
      }
    }
    return { zoom, x1, y1, x2, y2, layers: p.grid ? layers.map((l) => l + OWN_GRID) : layers, present, partial }
  }

  async remove(id: string, tiles: boolean, signal: AbortSignal, report: (p: Progress) => void): Promise<{ deleted: number }> {
    const a = await this.#find(id)
    let deleted = 0
    if (tiles) {
      const expected = Math.max(1, expectedTiles(a))
      for await (const t of this.#tiles(a)) {
        // the area stays in the list: some of its tiles are still there
        if (signal.aborted) return { deleted }
        await rm(t.file, { force: true })
        if (++deleted % 200 === 0) report({ percent: Math.min(99, (deleted * 100) / expected), text: `Deleted ${deleted} tiles` })
      }
    }
    await this.#save((list) => list.filter((r) => r.id !== id))
    return { deleted }
  }

  async export(ids: string[], file: string, signal: AbortSignal, report: (p: Progress) => void): Promise<{ tiles: number; bytes: number; cancelled: boolean }> {
    const areas = await Promise.all([...new Set(ids)].map((id) => this.#find(id)))
    const expected = Math.max(1, areas.reduce((n, a) => n + expectedTiles(a), 0))
    const written = new Set<string>()
    const zip = await ZipWriter.create(file)
    try {
      for (const a of areas) {
        for await (const t of this.#tiles(a)) {
          if (signal.aborted) {
            await zip.abandon()
            return { tiles: 0, bytes: 0, cancelled: true }
          }
          // areas that overlap share tiles, and a zip may hold each path only once
          const key = t.key.toLowerCase()
          if (written.has(key)) continue
          written.add(key)
          await zip.add(`tiles/${t.key}`, await readFile(t.file))
          if (written.size % 50 === 0) {
            report({ percent: Math.min(99, Math.trunc((written.size * 100) / expected)), text: `Packing tiles ${written.size} / ~${expected}` })
          }
        }
      }
      await zip.add(MANIFEST, Buffer.from(JSON.stringify({
        Format: 'TitanPlanner.OfflineMapPack', Version: 1, Application: 'TitanPlanner Next', Created: new Date().toISOString(),
        TileCount: written.size, Regions: areas.map(toRegion),
      }, null, 2)), true)
      return { tiles: written.size, bytes: await zip.finish(), cancelled: false }
    } catch (e) {
      await zip.abandon()
      throw e
    }
  }

  async inspect(file: string): Promise<PackInfo> {
    const zip = await ZipReader.open(file)
    try {
      const manifest = await readManifest(zip)
      const found = new Set<string>()
      let tiles = 0
      for (const e of zip.entries) {
        const t = tileOf(e.name)
        if (!t) continue
        tiles++
        found.add(t.provider)
      }
      return { tiles, providers: [...found].sort(), areas: manifest.areas, application: manifest.application, created: manifest.created }
    } finally {
      await zip.close()
    }
  }

  /** Copies a pack's tiles into the cache and adds its areas to the list. A cancelled import keeps its tiles and adds no area. */
  async import(file: string, overwrite: boolean, signal: AbortSignal, report: (p: Progress) => void): Promise<PackImport> {
    const result: PackImport = { added: 0, skipped: 0, ignored: 0, cancelled: false, areas: [], unknownProviders: [] }
    const extents = new Map<string, { min: number; max: number; range: TileRange }>()
    const zip = await ZipReader.open(file)
    try {
      const manifest = await readManifest(zip)
      for (const [i, e] of zip.entries.entries()) {
        if (signal.aborted) {
          result.cancelled = true
          break
        }
        if (i % 50 === 49) report({ percent: Math.trunc(((i + 1) * 100) / zip.entries.length), text: `Copying tiles ${i + 1} / ${zip.entries.length}` })
        if (e.name.toLowerCase() === MANIFEST || e.name.endsWith('/')) continue
        const t = tileOf(e.name)
        if (!t) {
          result.ignored++
          continue
        }
        if (!overwrite && (await this.#cache.has(t.provider, t.z, t.x, t.y))) result.skipped++
        else {
          await this.#cache.put(t.provider, t.z, t.x, t.y, await zip.read(e, MAX_TILE))
          result.added++
        }
        const was = extents.get(t.provider)
        const here = { x1: t.x, x2: t.x, y1: t.y, y2: t.y }
        if (!was) extents.set(t.provider, { min: t.z, max: t.z, range: here })
        else {
          was.min = Math.min(was.min, t.z)
          if (t.z > was.max) Object.assign(was, { max: t.z, range: here })
          else if (t.z === was.max) {
            const r = was.range
            was.range = { x1: Math.min(r.x1, t.x), x2: Math.max(r.x2, t.x), y1: Math.min(r.y1, t.y), y2: Math.max(r.y2, t.y) }
          }
        }
      }
      const source = `Imported from ${basename(file)}`
      if (manifest.areas.length) result.areas = manifest.areas.map((a) => ({ ...a, id: newId(), source }))
      else {
        // a pack made by hand has no manifest: its tiles say what it covers
        for (const [folder, { min, max, range }] of extents) {
          const provider = providerOfFolder(folder)
          if (!provider) continue
          const last = 2 ** max - 1
          const r = findProvider(folder)?.invertedY ? { ...range, y1: last - range.y2, y2: last - range.y1 } : range
          result.areas.push({
            id: newId(), name: basename(file, extname(file)), provider, area: areaOf(findProvider(provider), r, max), minZoom: min, maxZoom: max, created: Date.now(), source,
          })
        }
      }
      result.unknownProviders = [...new Set([...extents.keys(), ...result.areas.map((a) => a.provider)])].filter((p) => !providerOfFolder(p))
    } finally {
      await zip.close()
    }
    if (!result.cancelled) await this.add(result.areas)
    return result
  }
}

/** Which tile an entry of a pack is; undefined for anything else, including a path that would leave the cache folder. */
function tileOf(name: string): { provider: string; z: number; x: number; y: number } | undefined {
  const m = TILE_ENTRY.exec(name.replaceAll('\\', '/'))
  if (!m || !isFolderName(m[1]!)) return undefined
  return { provider: m[1]!, z: Number(m[2]), y: Number(m[3]), x: Number(m[4]) }
}

async function readManifest(zip: ZipReader): Promise<{ areas: OfflineArea[]; application: string; created: number | null }> {
  const entry = zip.entries.find((e) => e.name.toLowerCase() === MANIFEST)
  if (!entry) return { areas: [], application: '', created: null }
  const raw: unknown = JSON.parse((await zip.read(entry, MAX_TILE)).toString('utf8').replace(/^\uFEFF/, ''))
  const m = manifestSchema.parse(raw)
  return { areas: readRegions(m.Regions ?? []), application: m.Application ?? '', created: time(m.Created) }
}
