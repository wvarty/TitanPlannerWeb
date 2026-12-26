/** Map tiles: from the disk, then the provider. TP GMaps.GetImageFrom, with its own providers and MyImageCache. */
import { createHash } from 'node:crypto'
import type { MapArea, MapLayer, MapProvider } from '@tgcs/core/api/services.ts'
import { readFile } from 'node:fs/promises'
import { forEachLimit, walk } from '../files.ts'
import { get, HttpError, type Fetch } from '../http.ts'
import { imageType, TileCache, type Tile } from './cache.ts'
import type { GeoFile } from '../geotiff.ts'
import { reproject } from './grids.ts'
import { decodeImage, encodeImage, type Raster } from './image.ts'
import { imageryTile } from './imagery.ts'
import { quadKey, rangeCount } from './mercator.ts'
import { parseWmsLayers, parseWmtsLayers, wmsCapabilitiesUrl, type WmtsLayer } from './ogc.ts'
import { findProvider, layersOf, providers, rangeOf, wmsTileUrl, zoomsOf, type ProviderDef } from './providers.ts'

export interface TileSettings {
  offline: boolean
  mapCache: 'ServerAndCache' | 'ServerOnly' | 'CacheOnly'
  customUrl: string
  wmsUrl: string
  wmsLayer: string
  wmtsUrl: string
  wmtsLayer: string
  mapboxKey: string
  mapboxStyleUrl: string
  /** how solid the GDAL Custom map is, 0 to 1 */
  imageryOpacity: number
}
export type PrefetchReport = (p: { percent: number; text: string }) => void
export interface PrefetchResult { fetched: number; failed: number; cancelled: boolean; lastZoom: number | null }

/** Requests at once. TP loads a map's tiles on five threads. */
const CONNECTIONS = 8
/** of those, how many an area's download may take; one for a service that asks not to be downloaded in bulk */
const PREFETCH = 4
/** TP TilePrefetcherMenu's averageTileSize */
const AVERAGE_TILE = 15_000
const VERSION_MS = 8 * 3_600_000

/** A name with this after it asks for a tile of the provider's own grid, for a picture of what is on disk. */
export const OWN_GRID = '@own'
/** decoded tiles kept, as a map's tile needs up to a few and its neighbors need them again */
const DECODED = 64

/** A map's tiles waiting beyond this many are ones it has moved away from: the oldest are dropped. MapLibre has 16 open at most. */
const MAP_WAITING = 64
/** TP GMapProvider.TimeoutMs: how long a server has to answer for a map's tile */
const ANSWER_MS = 5_000
/** TP GMapProvider: ReadWriteTimeout = TimeoutMs * 6, for the picture itself */
const BODY_MS = 30_000

interface Waiting { key: string; go(): void; drop(): void }
/**
 * Runs at most `size` at once; what a map is waiting for goes ahead of an area's download. A map's are a stack, as TP
 * GMap.NET Core's tileLoadQueue: the map drops a request when it moves on and this process is not told, so the newest is
 * what it shows now. An area's download keeps its order.
 */
class Gate {
  #free: number
  readonly #map: Waiting[] = []
  readonly #area: Waiting[] = []
  constructor(size: number) {
    this.#free = size
  }
  async run<T>(key: string, background: boolean, work: () => Promise<T>): Promise<T> {
    if (this.#free > 0) this.#free--
    else {
      await new Promise<void>((go, drop) => {
        const list = background ? this.#area : this.#map
        list.push({ key, go, drop: () => drop(new Error('Not loaded: the map moved on')) })
        if (!background && list.length > MAP_WAITING) list.shift()!.drop()
      })
    }
    try {
      return await work()
    } finally {
      const next = this.#map.pop() ?? this.#area.shift()
      if (next) next.go()
      else this.#free++
    }
  }
  /** One asked for again by the map goes to the top. */
  promote(key: string): void {
    const at = this.#map.findIndex((w) => w.key === key)
    if (at >= 0) this.#map.push(...this.#map.splice(at, 1))
    else {
      const there = this.#area.findIndex((w) => w.key === key)
      if (there >= 0) this.#map.push(...this.#area.splice(there, 1))
    }
  }
}

const blockedText = (id: string) => `${id} blocks this app for not following its tile usage policy: osm.wiki/Blocked`
/** The picture OpenStreetMap's servers answer with, as a good tile, when they block an app. https://wiki.openstreetmap.org/wiki/Blocked_tiles */
const BLOCKED = 'ed65ab236c17a3d866bd5e097c7a79b433b8bba2d590c8e5d3ff1649437c7ff1'
const isBlocked = (data: Uint8Array): boolean => createHash('sha256').update(data).digest('hex') === BLOCKED

export class TileService {
  /** the providers that turned this app away: they aren't asked again until it restarts */
  readonly #blocked = new Set<string>()
  readonly cache: TileCache
  settings: TileSettings = {
    offline: false, mapCache: 'ServerAndCache', customUrl: '', wmsUrl: '', wmsLayer: '', wmtsUrl: '', wmtsLayer: '', mapboxKey: '', mapboxStyleUrl: '', imageryOpacity: 1,
  }
  /** the user's GeoTIFF files, for the GDAL Custom map */
  imagery: () => Promise<readonly GeoFile[]> = () => Promise.resolve([])
  /** whether there are any, without waiting for them to be read */
  hasImagery = false
  readonly #fetch: Fetch
  readonly #signal: AbortSignal
  readonly #gate = new Gate(CONNECTIONS)
  readonly #decoded = new Map<string, Promise<Raster | null>>()
  readonly #running = new Map<string, Promise<Tile | null>>()
  readonly #versions = new Map<string, { at: number; found: Promise<Record<string, string>> }>()
  #wmts: { url: string; layers: Promise<WmtsLayer[]> } | undefined

  constructor(dir: string, fetch: Fetch, signal: AbortSignal) {
    this.cache = new TileCache(dir)
    this.#fetch = fetch
    this.#signal = signal
  }

  get cacheOnly(): boolean {
    return this.settings.offline || this.settings.mapCache === 'CacheOnly'
  }

  list(): MapProvider[] {
    return providers.map((p) => ({
      id: p.id, name: p.id, attribution: p.attribution, minZoom: p.minZoom ?? 0, maxZoom: p.maxZoom, terms: p.terms, default: p.default ?? false,
      layers: p.url || p.needs || p.layers ? layersOf(p.id) : [], configured: !p.needs || this.#configured(p.needs),
      bulkDiscouraged: p.bulkDiscouraged ?? false, ...(p.bounds && { bounds: p.bounds }),
      ...(p.grid && { downloadZooms: zoomsOf(p) }),
    }))
  }
  #configured(needs: NonNullable<ProviderDef['needs']>): boolean {
    const s = this.settings
    switch (needs) {
      case 'wms': return s.wmsUrl !== ''
      case 'wmts': return s.wmtsUrl !== '' && s.wmtsLayer !== ''
      case 'mapboxStyleUrl': return mapboxStyle(s.mapboxStyleUrl) !== undefined
      case 'imagery': return this.hasImagery
      default: return s[needs] !== ''
    }
  }

  /** One provider's own tile, without the layers it is drawn over. Null when there is none; throws when the service can't be reached. */
  tile(provider: string, z: number, x: number, y: number, background = false): Promise<Tile | null> {
    if (provider.endsWith(OWN_GRID)) return this.#own(findProvider(provider.slice(0, -OWN_GRID.length)), z, x, y, background)
    const p = findProvider(provider)
    const n = 2 ** z
    if (!p || ![z, x, y].every(Number.isInteger) || z < (p.minZoom ?? 0) || z > p.maxZoom || x < 0 || y < 0 || x >= n || y >= n) return Promise.resolve(null)
    if (!p.grid && !p.local) return this.#own(p, z, x, y, background)
    return this.#once(`${provider}/map/${z}/${x}/${y}`, async () => {
      const made = p.grid
        ? await reproject(p.grid, z, x, y, (gz, gx, gy) => this.#picture(p, gz, gx, gy))
        : await imageryTile(await this.imagery(), z, x, y, this.settings.imageryOpacity)
      return made && encodeImage(made)
    })
  }

  /** A tile as the provider cuts it, which is what the cache holds. */
  #own(p: ProviderDef | undefined, z: number, x: number, y: number, background: boolean): Promise<Tile | null> {
    if (!p || p.local || ![z, x, y].every(Number.isInteger) || x < 0 || y < 0 || (p.grid && (z < 0 || z > p.grid.maxZoom))) return Promise.resolve(null)
    const row = p.invertedY ? 2 ** z - 1 - y : y
    const key = `${p.id}/${z}/${x}/${row}`
    return this.#once(key, () => this.#load(p, z, x, row, background, key), background)
  }
  async #picture(p: ProviderDef, z: number, x: number, y: number): Promise<Raster | null> {
    const key = `${p.id}/${z}/${x}/${y}`
    const known = this.#decoded.get(key)
    if (known) {
      this.#decoded.delete(key)
      this.#decoded.set(key, known)
      return known
    }
    const load = this.#own(p, z, x, y, false).then((t) => (t ? decodeImage(t.data) : null))
    this.#decoded.set(key, load)
    if (this.#decoded.size > DECODED) this.#decoded.delete(this.#decoded.keys().next().value!)
    // one that isn't there may be later, and it costs little to look again
    const forget = () => {
      if (this.#decoded.get(key) === load) this.#decoded.delete(key)
    }
    load.then((r) => r ?? forget(), forget)
    return load
  }
  /** Forgets what was made from the cache, after the cache changed. */
  refresh(): void {
    this.#decoded.clear()
  }
  #once(key: string, load: () => Promise<Tile | null>, background = false): Promise<Tile | null> {
    let running = this.#running.get(key)
    if (running && !background) this.#gate.promote(key)
    if (!running) {
      running = load().finally(() => this.#running.delete(key))
      this.#running.set(key, running)
    }
    return running
  }

  async #load(p: ProviderDef, z: number, x: number, y: number, background: boolean, key: string): Promise<Tile | null> {
    const keep = this.settings.mapCache !== 'ServerOnly' || this.settings.offline
    if (keep) {
      const cached = await this.cache.get(p.id, z, x, y)
      if (cached && !(p.id === 'OpenStreetMap' && isBlocked(cached.data))) return cached
    }
    if (this.cacheOnly) return null
    if (this.#blocked.has(p.id)) throw new Error(blockedText(p.id))
    return this.#gate.run(key, background, async () => {
      const url = await this.#url(p, z, x, y)
      if (!url) return null
      let got
      try {
        got = await get(this.#fetch, url, { signal: this.#signal, answer: ANSWER_MS, timeout: BODY_MS, ...(p.referer && { headers: { Referer: p.referer } }) })
      } catch (e) {
        if (e instanceof HttpError && e.status < 500 && e.status !== 429) return null
        throw e
      }
      // Bing's placeholder for a place it has no picture of
      if (got.headers.get('x-ve-tile-info') === 'no-tile') return null
      const contentType = imageType(got.data)
      if (!contentType) return null
      if (p.id === 'OpenStreetMap' && isBlocked(got.data)) {
        this.#blocked.add(p.id)
        throw new Error(blockedText(p.id))
      }
      if (keep) await this.cache.put(p.id, z, x, y, got.data)
      return { data: got.data, contentType }
    })
  }

  async #url(p: ProviderDef, z: number, x: number, y: number): Promise<string | undefined> {
    const s = this.settings
    if (p.needs && !this.#configured(p.needs)) return undefined
    switch (p.needs) {
      case 'customUrl': {
        const values: Record<string, string | number> = { x, y, z, '-y': 2 ** z - 1 - y, q: quadKey(x, y, z) }
        return s.customUrl.replace(/\{(x|y|z|-y|q)\}/g, (_, name: string) => String(values[name]))
      }
      case 'wms': return wmsTileUrl(s.wmsUrl, s.wmsLayer, { x, y, z })
      case 'wmts': return (await this.#wmtsServer(s.wmtsUrl)).find((l) => l.id === s.wmtsLayer)?.url(x, y, z)
      case 'mapboxKey': return `https://a.tiles.mapbox.com/v4/mapbox.satellite/${z}/${x}/${y}.png?access_token=${encodeURIComponent(s.mapboxKey)}`
      case 'mapboxStyleUrl': {
        const { user, style, key } = mapboxStyle(s.mapboxStyleUrl)!
        return `https://api.mapbox.com/styles/v1/${user}/${style}/tiles/256/${z}/${x}/${y}?access_token=${key}`
      }
    }
    return p.url?.({ x, y, z, version: p.version ? ((await this.#version(p.version.group))[p.version.kind] ?? p.version.shipped) : '' })
  }

  /** The tile versions Google's and Bing's own pages use now. TP's OnInitialized, whose answer it keeps for 8 hours. */
  #version(group: 'google' | 'bing'): Promise<Record<string, string>> {
    const known = this.#versions.get(group)
    if (known && Date.now() - known.at < VERSION_MS) return known.found
    const look = async (): Promise<Record<string, string>> => {
      const url = group === 'google' ? 'http://maps.google.com/maps/api/js?v=3.2&sensor=false' : 'http://www.bing.com/maps'
      try {
        const page = new TextDecoder().decode((await get(this.#fetch, url, { signal: this.#signal, timeout: 10_000 })).data)
        return group === 'google' ? googleVersions(page) : bingVersions(page)
      } catch {
        return {}
      }
    }
    const found = look()
    this.#versions.set(group, { at: Date.now(), found })
    return found
  }

  async wmsLayers(url: string): Promise<MapLayer[]> {
    return parseWmsLayers(await this.#document(wmsCapabilitiesUrl(url)))
  }
  async wmtsLayers(url: string): Promise<MapLayer[]> {
    this.#wmts = undefined
    return (await this.#wmtsServer(url)).map(({ id, title }) => ({ id, title }))
  }
  #wmtsServer(url: string): Promise<WmtsLayer[]> {
    if (this.#wmts?.url !== url) {
      const layers = this.#document(url).then(parseWmtsLayers)
      const server = { url, layers }
      this.#wmts = server
      layers.catch(() => {
        if (this.#wmts === server) this.#wmts = undefined
      })
    }
    return this.#wmts!.layers
  }
  async #document(url: string): Promise<string> {
    if (!/^https?:\/\//i.test(url)) throw new Error('Enter an address that starts with http:// or https://')
    if (this.settings.offline) throw new Error('Offline mode is on')
    return new TextDecoder().decode((await get(this.#fetch, url, { signal: this.#signal })).data)
  }

  estimate(provider: string, area: MapArea, minZoom: number, maxZoom: number): { zooms: { zoom: number; tiles: number }[]; tiles: number; bytes: number } {
    const zooms = []
    const p = findProvider(provider)
    const last = Math.min(maxZoom, p?.grid?.maxZoom ?? 24)
    for (let zoom = minZoom; zoom <= last; zoom++) zooms.push({ zoom, tiles: rangeCount(rangeOf(p, area, zoom)) })
    const tiles = zooms.reduce((n, z) => n + z.tiles, 0)
    return { zooms, tiles, bytes: tiles * AVERAGE_TILE }
  }

  /** Puts an area's tiles on disk, a zoom at a time. A tile that fails is counted and passed over, as TP's TilePrefetcher does. */
  async prefetch(provider: string, area: MapArea, minZoom: number, maxZoom: number, signal: AbortSignal, report: PrefetchReport): Promise<PrefetchResult> {
    const p = findProvider(provider)
    if (!p) throw new Error(`No map provider ${provider}`)
    if (area.north < area.south || area.east < area.west) throw new Error('The area is empty')
    if (this.cacheOnly) throw new Error('Maps are set to the cache only, so nothing can be downloaded')
    if (this.settings.mapCache === 'ServerOnly') throw new Error('The map cache is off, so nothing can be downloaded into it')
    const layers = layersOf(provider).filter((l) => !findProvider(l)?.local)
    if (!p.url && !(p.layers && layers.length) && !(p.needs && this.#configured(p.needs))) throw new Error(`${provider} has no server to download from`)
    const zooms = zoomsOf(p)
    const min = Math.max(minZoom, zooms.minZoom)
    const max = Math.min(maxZoom, zooms.maxZoom)
    const total = this.estimate(provider, area, min, max).tiles
    const result: PrefetchResult = { fetched: 0, failed: 0, cancelled: false, lastZoom: null }
    let done = 0
    let last = 0
    for (let z = min; z <= max && !signal.aborted; z++) {
      const r = rangeOf(p, area, z)
      const count = rangeCount(r)
      const before = done
      await forEachLimit(tilesOf(r), p.bulkDiscouraged ? 1 : PREFETCH, async ([x, y]) => {
        let ok = true
        for (const layer of layers) {
          const row = findProvider(layer)?.invertedY ? 2 ** z - 1 - y : y
          const there = (await this.cache.has(layer, z, x, row)) || (await this.#own(findProvider(layer), z, x, y, true).catch(() => null))
          if (!there) ok = false
          if (signal.aborted) return
        }
        if (ok) result.fetched++
        else result.failed++
        done++
        const now = Date.now()
        if (now - last < 100 && done < total) return
        last = now
        report({ percent: (done * 100) / total, text: `Fetching tile at zoom (${z}): ${done - before} of ${count}` })
      }, signal)
      if (!signal.aborted) result.lastZoom = z
    }
    result.cancelled = signal.aborted
    return result
  }

  /** TP's Import Map Tiles: every {zoom}/{y}/{x} picture under a folder becomes a tile of the Custom map. */
  async importFolder(folder: string, signal: AbortSignal, report: PrefetchReport): Promise<{ added: number; zooms: { zoom: number; tiles: number }[] }> {
    const zooms = new Map<number, number>()
    let added = 0
    await forEachLimit(walk(folder), 8, async (file) => {
      const m = /(\d{1,2})[\\/](\d+)[\\/](\d+)\.(jpg|jpeg|png)$/i.exec(file)
      if (!m) return
      const [z, y, x] = [Number(m[1]), Number(m[2]), Number(m[3])] as const
      if (z > 24 || x >= 2 ** z || y >= 2 ** z) return
      const data = await readFile(file)
      if (!imageType(data)) return
      await this.cache.put('Custom', z, x, y, data)
      zooms.set(z, (zooms.get(z) ?? 0) + 1)
      if (++added % 50 === 0) report({ percent: -1, text: `Copied ${added} tiles` })
    }, signal)
    return { added, zooms: [...zooms].sort((a, b) => a[0] - b[0]).map(([zoom, tiles]) => ({ zoom, tiles })) }
  }
}

function* tilesOf(r: { x1: number; y1: number; x2: number; y2: number }): Generator<[number, number]> {
  for (let x = r.x1; x <= r.x2; x++) for (let y = r.y1; y <= r.y2; y++) yield [x, y]
}

/** The user, style and key in a style's share URL. TP FlightPlanner.comboBoxMapType_SelectedValueChanged. */
export function mapboxStyle(url: string): { user: string; style: string; key: string } | undefined {
  const m = /\/styles\/[^/]+\/([^/]+)\/([^/.]+).*access_token=([^#&=]+)/.exec(url)
  return m ? { user: m[1]!, style: m[2]!, key: m[3]! } : undefined
}

export function googleVersions(page: string): Record<string, string> {
  const out: Record<string, string> = {}
  const m = /https?:\/\/mt\D?\d..*\/vt\?lyrs=m@(\d*)/i.exec(page)
  if (m) out['m'] = `m@${m[1]}`
  const h = /https?:\/\/mt\D?\d..*\/vt\?lyrs=h@(\d*)/i.exec(page)
  if (h) out['h'] = `h@${h[1]}`
  const k = /https?:\/\/khm\D?\d.googleapis.com\/kh\?v=(\d*)/i.exec(page)
  if (k) out['k'] = k[1]!
  const t = /https?:\/\/mt\D?\d..*\/vt\?lyrs=t@(\d*),r@(\d*)/i.exec(page)
  if (t) out['t'] = `t@${t[1]},r@${t[2]}`
  return out
}
export function bingVersions(page: string): Record<string, string> {
  const m = /tilegeneration:(\d+)/i.exec(page)
  return m ? { map: m[1]! } : {}
}
