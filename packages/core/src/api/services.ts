/** The services process: tiles, elevation, SITL, logs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import { videoMethods, type VideoServicesEvents } from './services-video.ts'
import { firmwareMethods, type FirmwareEvents } from './services-firmware.ts'
import type { Progress } from './link.ts'
import type { Coverage } from '../propagation/index.ts'
import { logsServicesMethods } from './services-logs.ts'
import { pluginServicesMethods } from './plugins.ts'
import { geotagMethods } from './services-geotag.ts'
import { sshLogsMethods } from './services-ssh-logs.ts'
import { sshMethods } from './services-ssh.ts'
import { paramsServicesMethods, type ParamsServicesEvents } from './services-params.ts'
import { cameraAtStart, cameraMethods, type SitlCamera } from './services-camera.ts'

/**
 * `restricted`: the service's terms limit fetching its tiles directly, or are not established to allow it (D-05).
 * `user`: the customer's own server or key.
 */
export type MapTerms = 'open' | 'restricted' | 'user'
export interface MapProvider {
  /** TP's GMapProvider.Name: what the MapType setting and the cache folders hold */
  id: string
  name: string
  attribution: string
  maxZoom: number
  minZoom?: number
  terms?: MapTerms
  /** the one to start with; never a restricted one */
  default?: boolean
  /** provider ids whose tiles to draw, bottom first: a hybrid is its imagery, then its labels. A tile request gives one of them. */
  layers?: string[]
  /** where it has tiles, when that is not the world */
  bounds?: MapArea
  /** false while it lacks the user's URL or key: it answers from the cache only */
  configured?: boolean
  /** the service asks that areas are not downloaded in bulk */
  bulkDiscouraged?: boolean
  /** the zooms an area is downloaded at, when the service's tiles are cut on a grid of its own and those are not the map's */
  downloadZooms?: { minZoom: number; maxZoom: number }
}
export interface MapArea { west: number; south: number; east: number; north: number }
/** A GeoTIFF file in use: heights, or imagery for the GDAL Custom map. */
export interface ElevationModel {
  path: string; name: string; kind: 'elevation' | 'imagery'; width: number; height: number; bits: number; projection: string; area: MapArea
}
/** Rows from the north; NaN is sea or not known. `loading`: cells are on their way, so ask again. `tooWide`: too large an area to read. */
export interface TerrainGrid { heights: Float32Array; loading: boolean; tooWide: boolean }
export interface SortedLogs { moved: number; deleted: number; skipped: { path: string; reason: string }[] }
export interface TlogEntry { path: string; name: string; size: number; modified: number }
export interface SitlInstance { instance: number; port: number; sysid: number; running: boolean; camera: SitlCamera }
/** What one simulator printed, oldest first. `vehicle` is its number in a swarm, from 1, and 0 for one alone. */
export interface SitlOutput { vehicle: number; lines: string[] }
export interface SitlStatus {
  /** another with each start and stop: what was printed before is gone */
  run: number
  running: boolean
  vehicle?: string
  model?: string
  /** all that is kept in an answer, and only what came since the last one in an event; none for a vehicle that printed nothing */
  printed: SitlOutput[]
  instances?: SitlInstance[]
}

/** TP's OfflineMapRegion. */
export interface OfflineArea {
  id: string
  name: string
  provider: string
  area: MapArea
  minZoom: number
  maxZoom: number
  /** ms since 1970 */
  created: number
  /** "Downloaded", "Imported from x.mappack" */
  source: string
}
export interface OfflineAreaStats { tiles: number; bytes: number; expected: number }
/** Which tiles of an area are on disk at one zoom, for a picture of it that shows the gaps. */
export interface OfflinePreview {
  zoom: number
  x1: number
  y1: number
  x2: number
  y2: number
  layers: string[]
  /** [index in layers, x, y] */
  present: [number, number, number][]
  /** the area has too many tiles even at its lowest zoom: this is its center */
  partial: boolean
}
export interface PackInfo { tiles: number; providers: string[]; areas: OfflineArea[]; application: string; created: number | null }
export interface PackImport {
  added: number
  skipped: number
  /** entries that are not tiles or would have left the cache folder */
  ignored: number
  cancelled: boolean
  areas: OfflineArea[]
  unknownProviders: string[]
}
export interface MapLayer { id: string; title: string }

const area = z.object({ west: z.number(), south: z.number(), east: z.number(), north: z.number() })
const zoom = z.number().int().min(0).max(24)
const id = z.string()
const sitlVehicle = z.enum(['copter', 'plane', 'rover', 'sub'])
/** TP's version box: "Latest (Dev)", "Beta", "Stable", "As downloaded" */
const sitlRelease = z.enum(['DEV', 'BETA', 'OFFICIAL', 'asDownloaded'])
/** The wind (SIM_WIND_SPD in m/s, SIM_WIND_DIR it blows from, SIM_WIND_TURB), whether logs are written, and the camera: in a swarm `on` counts for every vehicle. */
const sitlConditions = {
  wind: z.object({ speed: z.number().min(0), direction: z.number(), turbulence: z.number().min(0) }).default({ speed: 0, direction: 0, turbulence: 0 }), logging: z.boolean().default(true), camera: cameraAtStart,
}
export const servicesMethods = {
  ...firmwareMethods,
  ...paramsServicesMethods,
  ...logsServicesMethods,
  ...videoMethods,
  ...cameraMethods,
  ...geotagMethods,
  ...sshLogsMethods,
  ...sshMethods,
  ...pluginServicesMethods,
  'tiles.providers': method(z.object({})).returns<MapProvider[]>(),
  /** Downloads an area for offline use, as TP's Prefetch. */
  'tiles.prefetch': method(z.object({ provider: z.string(), area, minZoom: z.number().int(), maxZoom: z.number().int() }))
    .returns<{ fetched: number; failed: number }, Progress>(),
  /** How many tiles a download would be, and about how many bytes: TP's "Estimated". */
  'tiles.estimate': method(z.object({ provider: id, area, minZoom: zoom, maxZoom: zoom }))
    .returns<{ zooms: { zoom: number; tiles: number }[]; tiles: number; bytes: number }>(),
  'tiles.cacheSize': method(z.object({})).returns<{ bytes: number; tiles: number }>(),
  /** The cache by provider: TP's map cache window. */
  'tiles.cacheList': method(z.object({})).returns<{ provider: string; bytes: number; tiles: number }[]>(),
  /** Removes a provider's tiles older than this many days; 0 removes them all. */
  'tiles.cacheClear': method(z.object({ provider: id, olderThanDays: z.number().min(0) })).returns<{ removed: number }, Progress>(),
  /** Puts a folder of {zoom}/{y}/{x} images into the Custom map: TP's Import Map Tiles. */
  'tiles.importFolder': method(z.object({ folder: z.string() })).returns<{ added: number; zooms: { zoom: number; tiles: number }[] }, Progress>(),
  'tiles.wmsLayers': method(z.object({ url: z.string() })).returns<MapLayer[]>(),
  'tiles.wmtsLayers': method(z.object({ url: z.string() })).returns<MapLayer[]>(),
  /** Every downloaded or imported area, newest first. */
  'offline.areas': method(z.object({})).returns<OfflineArea[]>(),
  /** As tiles.prefetch, with a name for the area it is recorded as. Cancelling keeps the zooms that were finished. */
  'offline.download': method(z.object({ name: z.string(), provider: id, area, minZoom: zoom, maxZoom: zoom }))
    .returns<{ fetched: number; failed: number; cancelled: boolean; area: OfflineArea | null }, Progress>(),
  'offline.stats': method(z.object({ id })).returns<OfflineAreaStats>(),
  'offline.preview': method(z.object({ id, maxTilesPerSide: z.number().int().min(1).max(64) })).returns<OfflinePreview | null>(),
  'offline.rename': method(z.object({ id, name: z.string().trim().min(1) })).returns<void>(),
  /** Takes an area off the list and, with `tiles`, its tiles off the disk, including those it shares with another area. */
  'offline.remove': method(z.object({ id, tiles: z.boolean() })).returns<{ deleted: number }, Progress>(),
  /** Writes a .mappack. */
  'offline.export': method(z.object({ ids: z.array(id).min(1), file: z.string() })).returns<{ tiles: number; bytes: number; cancelled: boolean }, Progress>(),
  'offline.inspect': method(z.object({ file: z.string() })).returns<PackInfo>(),
  'offline.import': method(z.object({ file: z.string(), overwrite: z.boolean() })).returns<PackImport, Progress>(),
  /** The services' settings. The caller keeps them and sends them at start and when one changes; what is left out stays. */
  'services.configure': method(z.object({
    /** nothing is fetched from the internet: tiles, elevation and SITL come from what is on disk */
    offline: z.boolean().optional(),
    /** TP's mapCache */
    mapCache: z.enum(['ServerAndCache', 'ServerOnly', 'CacheOnly']).optional(),
    /** the Custom map's own server: {z} {x} {y}, {-y} for TMS rows, {q} for a quadkey */
    customUrl: z.string().optional(),
    /** TP's WMSserver, WMSLayer, WMSTserver; wmtsLayer is the layer's id, where TP's WMSTLayer is its place in the list */
    wmsUrl: z.string().optional(), wmsLayer: z.string().optional(), wmtsUrl: z.string().optional(), wmtsLayer: z.string().optional(),
    /** TP's MapBoxAPIKey, and MapBoxURL: a style's share URL */
    mapboxKey: z.string().optional(), mapboxStyleUrl: z.string().optional(),
    /** TP's GDALImageDir: a folder of GeoTIFF files, shown as the GDAL Custom map and used for heights; and how solid that map is, 0 to 1 */
    imageryFolder: z.string().optional(), imageryOpacity: z.number().min(0).max(1).optional(),
    /** more folders to look for DTED and GeoTIFF files in */
    elevationFolders: z.array(z.string()).optional(),
    /** a SITL program, a folder of them, or an ArduPilot source tree that has been built; before any download */
    sitlDir: z.string().optional(),
  })).returns<void>(),
  /** TP's Terrain Maker: an ArduPilot terrain file for the degree whose south-west corner this is, in the data folder's TerrainData. Its path. */
  'terrain.makeDat': method(z.object({ lat: z.number().int().min(-90).max(89), lon: z.number().int().min(-180).max(179), spacing: z.number().int().min(5).max(100) })).returns<string, Progress>(),
  'elevation.at': method(z.object({ points: z.array(z.object({ lat: z.number(), lng: z.number() })) })).returns<(number | null)[]>(),
  /** TP's Loaded DEMs, and the folder they go in. */
  'elevation.models': method(z.object({})).returns<{ folder: string; files: ElevationModel[] }>(),
  /** Looks for elevation and imagery files again. `skipped` are TIFF files that can't be used, and why. */
  'elevation.scan': method(z.object({})).returns<{ files: ElevationModel[]; skipped: { path: string; why: string }[] }, Progress>(),
  /** The one-degree cells of an area without heights on disk, at most 400. Asks for none of them. */
  'elevation.missing': method(z.object({ area })).returns<{ name: string; area: MapArea }[]>(),
  /** Heights of an area as the map shows it, for TP's terrain colors. */
  'elevation.grid': method(z.object({ area, columns: z.number().int().min(1).max(4000), rows: z.number().int().min(1).max(4000) })).returns<TerrainGrid>(),
  /** Where a vehicle at an altitude is in sight of home's antenna: TP's RF coverage. Meters and degrees. */
  'elevation.sight': method(z.object({
    home: z.object({ lat: z.number(), lng: z.number(), alt: z.number() }), altitude: z.number(), antenna: z.number(), range: z.number().min(0).max(100_000),
    clearance: z.number(), step: z.number().min(0.1).max(90),
  })).returns<Coverage>(),
  /** A place by its name, over the internet; null when nothing is called that. */
  'geocode.search': method(z.object({ query: z.string().trim().min(1) })).returns<{ name: string; lat: number; lng: number } | null>(),
  'logs.tlogs': method(z.object({})).returns<TlogEntry[]>(),
  /**
   * TP's Sort TLogs: moves logs into folders by vehicle type and system id, and deletes empty ones. `exclude` is the logs
   * being written. `recursive` is what is in the subfolders and dataflash logs too.
   * `moved` counts files. `folder`: that one instead of the log folder.
   * `skipped`: the logs left where they were, though not where they belong, and why.
   */
  'logs.sort': method(z.object({ recursive: z.boolean(), exclude: z.array(z.string()), folder: z.string().optional() })).returns<SortedLogs, Progress>(),
  'sitl.status': method(z.object({})).returns<SitlStatus>(),
  'sitl.start': method(z.object({
    vehicle: z.enum(['copter', 'plane', 'rover', 'sub']), model: z.string(), lat: z.number(), lng: z.number(), alt: z.number(), heading: z.number(),
    speedup: z.number().default(1), wipe: z.boolean().default(false), extra: z.string().default(''), release: sitlRelease.optional(), ...sitlConditions,
    folder: z.string().regex(/^[a-z]+$/).optional(),
    /** flown through a simulated TitanLRS transmitter of so many mW (propagation/radio-link.ts) */
    radio: z.object({ power: z.number() }).optional(),
  })).returns<{ host: string; port: number; /** the transmitter's, UDP */ radio?: number }, Progress>(),
  /**
   * Several vehicles `spacing` meters apart along the heading, with system ids from 1. With `oneLink` each passes the next one's MAVLink
   * on and they all arrive on the first port; otherwise there is a port for each.
   */
  'sitl.startSwarm': method(z.object({
    vehicle: sitlVehicle, count: z.number().int().min(1).max(100), oneLink: z.boolean(), lat: z.number(), lng: z.number(), heading: z.number(),
    release: sitlRelease.optional(), spacing: z.number().min(1).max(1000).default(10), ...sitlConditions,
  })).returns<{ host: string; ports: number[] }, Progress>(),
  /** TP's model list for the SITL page, and where it starts. */
  'sitl.options': method(z.object({})).returns<{ models: string[]; home: { name: string; lat: number; lng: number; heading: number } }>(),
  /** Ground height for home, waiting a few seconds for a cell that is downloading; 10 m when there is none. */
  'sitl.homeAltitude': method(z.object({ lat: z.number(), lng: z.number() })).returns<number>(),
  'sitl.stop': method(z.object({})).returns<void>(),
} as const
export interface ServicesEvents extends VideoServicesEvents, ParamsServicesEvents, FirmwareEvents {
  sitl: SitlStatus
  /** the list of offline areas changed */
  offlineAreas: OfflineArea[]
}
