/**
 * The map providers TP registers (GMapProviders' fields, then Program.cs), in its drop-down's order.
 * `terms` is this project's reading for D-05, not legal advice: anything not plainly open is marked restricted.
 */
import type { MapArea, MapTerms } from '@tgcs/core/api/services.ts'
import {
  abuDhabi, alaskaPolar, bathymetry, gcj, gibsAntarctic, gibsArctic, gridArea, gridRange, latvia, lithuania, plateCarree, yandex, type Grid,
} from './grids.ts'
import { quadKey, rangeArea, tileBox, tileRange, type TileRange } from './mercator.ts'

export interface TileUrlContext {
  x: number
  y: number
  z: number
  /** the version found on the service's page, or the one TP ships */
  version: string
}
export interface ProviderDef {
  id: string
  /** undefined: it has no server, only what is in the cache */
  url?: (t: TileUrlContext) => string
  /** what TP's OnInitialized looks up, and the number it ships for when that fails */
  version?: { group: 'google' | 'bing'; kind: string; shipped: string }
  referer?: string
  attribution: string
  minZoom?: number
  /** TP's null is "no limit", which its maps hold to 24. With a grid it is the last map zoom that shows more than the one before. */
  maxZoom: number
  /** Its tiles are cut on another grid: those are what is cached, and the map's are made from them. `url` takes the grid's numbers. */
  grid?: Grid
  /** drawn from the user's own files: nothing to download or cache */
  local?: true
  bounds?: MapArea
  layers?: string[]
  terms: MapTerms
  default?: true
  bulkDiscouraged?: true
  /** rows are counted from the south, in the URL and in the cache */
  invertedY?: true
  /** the user's setting it needs before it can fetch anything */
  needs?: 'customUrl' | 'wms' | 'wmts' | 'mapboxKey' | 'mapboxStyleUrl' | 'imagery'
}

const NO_LIMIT = 24
const year = new Date().getFullYear()
/** GMapProvider.GetServerNum */
const server = (t: TileUrlContext, max: number): number => (t.x + 2 * t.y) % max
/** a RectLatLng: the top left corner, the width and the height */
const rect = (north: number, west: number, width: number, height: number): MapArea => ({ north, west, east: west + width, south: north - height })
const pad = (n: number, width: number): string => String(n).padStart(width, '0')

const osmCopyright = `© OpenStreetMap - Map data ©${year} OpenStreetMap`
const osm = (id: string, url: (t: TileUrlContext) => string, more: Partial<ProviderDef> = {}): ProviderDef =>
  ({ id, url, referer: 'https://www.openstreetmap.org/', attribution: osmCopyright, maxZoom: NO_LIMIT, terms: 'restricted', ...more })
const cycle = (id: string, path: string): ProviderDef =>
  osm(id, (t) => `http://${'abc'[server(t, 3)]}.${path}/${t.z}/${t.x}/${t.y}.png`, { referer: 'http://www.opencyclemap.org/' })
const quest = (id: string, kind: string, ext: string, layers?: string[]): ProviderDef =>
  osm(id, (t) => `http://otile${server(t, 3) + 1}.mqcdn.com/tiles/1.0.0/${kind}/${t.z}/${t.x}/${t.y}.${ext}`,
    { attribution: `© MapQuest - Map data ©${year} MapQuest, OpenStreetMap`, ...(layers && { layers }) })

const bing = (id: string, url: (t: TileUrlContext) => string): ProviderDef => ({
  id, url, version: { group: 'bing', kind: 'map', shipped: '4810' }, referer: 'http://www.bing.com/maps/', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} Microsoft Corporation, ©${year} NAVTEQ, ©${year} Image courtesy of NASA`,
})

/** GoogleMapProviderBase.GetSecureWords */
const googleWords = (t: TileUrlContext): { sec1: string; sec2: string } =>
  ({ sec1: t.y >= 10_000 && t.y < 100_000 ? '&s=' : '', sec2: 'Galileo'.slice(0, (t.x * 3 + t.y) % 8) })
const google = (
  id: string, kind: string, shipped: string, host: (t: TileUrlContext) => string, version = 'v', more: Partial<ProviderDef> = {},
): ProviderDef => ({
  id, version: { group: 'google', kind, shipped }, referer: 'https://www.google.com/maps/preview', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} Google - Map data ©${year} Tele Atlas, Imagery ©${year} TerraMetrics`,
  url: (t) => {
    const { sec1, sec2 } = googleWords(t)
    return `${host(t)}/${version}=${t.version}&hl=en&x=${t.x}${sec1}&y=${t.y}&z=${t.z}&s=${sec2}`
  },
  ...more,
})

const near = (id: string, url: (t: TileUrlContext) => string, more: Partial<ProviderDef> = {}): ProviderDef =>
  ({ id, url, attribution: 'NearMap', maxZoom: 17, terms: 'restricted', ...more })
const NEAR_SECRET = 'Vk52edzNRYKbGjF8Ur0WhmQlZs4wgipDETyL1oOMXIAvqtxJBuf7H36acCnS9P'
/** NearMapProviderBase.GetSafeString */
const nearWord = (t: TileUrlContext): string => {
  let offset = 0
  let word = ''
  for (const digit of `${t.x}${t.y}${3 * t.x + t.y}`) word += NEAR_SECRET[(offset += Number(digit)) % NEAR_SECRET.length]
  return `&s=${word}`
}
const ovi = (id: string, kind: string): ProviderDef => ({
  id, referer: 'http://maps.ovi.com/', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} OVI Nokia - Map data ©${year} NAVTEQ, Imagery ©${year} DigitalGlobe`,
  url: (t) => `http://${'bcde'[server(t, 4)]}.maptile.maps.svc.ovi.com/maptiler/v2/maptile/newest/${kind}.day/${t.z}/${t.x}/${t.y}/256/png8`,
})
const czech = (id: string, kind: string, more: Partial<ProviderDef> = {}): ProviderDef => ({
  id, referer: 'http://www.mapy.cz/', attribution: 'Seznam.cz', maxZoom: 17, terms: 'restricted',
  bounds: rect(51.2024819920053, 11.8401353319027, 7.22833716731277, 2.78312271922872),
  url: (t) => `http://m${server(t, 3) + 1}.mapserver.mapy.cz/${kind}/${t.z}-${t.x}-${t.y}`, ...more,
})
// http in TP, which redirects
const arcgis = (id: string, service: string): ProviderDef => ({
  id, attribution: `©${year} ESRI - Map data ©${year} ArcGIS`, maxZoom: NO_LIMIT, terms: 'restricted',
  url: (t) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${t.z}/${t.y}/${t.x}`,
})
const gsi = (id: string, kind?: string, from = 0, to = 0, ext = 'png'): ProviderDef => ({
  id, attribution: '©Geospatial Information Authority of Japan.', minZoom: 2, maxZoom: 22, terms: 'open',
  // outside the zooms a special map has, TP shows the standard one
  url: (t) => kind && t.z >= from && t.z <= to
    ? `https://cyberjapandata.gsi.go.jp/xyz/${kind}/${t.z}/${t.x}/${t.y}.${ext}`
    : `https://cyberjapandata.gsi.go.jp/xyz/std/${t.z}/${t.x}/${t.y}.png`,
})

const amap = (id: string, host: string, style: number): ProviderDef => ({
  id, grid: gcj, referer: 'http://www.amap.com/', attribution: `©${year} 高德软件 Image© DigitalGlobe & chinasiwei | AIRBUS & EastDawn`,
  // the zooms AMap has; TP asks for more and gets nothing
  minZoom: 3, maxZoom: 18, terms: 'restricted',
  url: (t) => `http://${host}.is.autonavi.com/appmaptile?x=${t.x}&y=${t.y}&z=${t.z}&lang=zh_cn&size=1&scale=1&style=${style}`,
})
/** The provider's host is encrypted in TP (Stuff.GString): google.cn, and maps.yandex.net and .com below. */
const china = (id: string, kind: string, shipped: string, layers?: string[]): ProviderDef => ({
  id, grid: gcj, version: { group: 'google', kind, shipped }, referer: 'http://ditu.google.cn/', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} Google - Map data ©${year} Tele Atlas, Imagery ©${year} TerraMetrics`, ...(layers && { layers }),
  url: (t) => {
    const { sec1, sec2 } = googleWords(t)
    const satellite = kind === 'k'
    const version = satellite && !t.version.startsWith('s@') ? `s@${t.version}` : t.version
    return `http://mt${server(t, 4)}.google.cn/vt/${kind === 'h' ? 'imgtp=png32&' : ''}lyrs=${version}${satellite ? '' : '&hl=zh-CN'}&gl=cn&x=${t.x}${sec1}&y=${t.y}&z=${t.z}&s=${sec2}`
  },
})
const yandexMap = (id: string, host: string, kind: string, version: string, layers?: string[]): ProviderDef => ({
  id, grid: yandex, referer: 'http://maps.yandex.com/', attribution: `© Yandex - Map data ©${year}`, maxZoom: 21, terms: 'restricted', ...(layers && { layers }),
  url: (t) => `http://${host}0${server(t, 4) + 1}.maps.yandex.net/tiles?l=${kind}&v=${version}&x=${t.x}&y=${t.y}&z=${t.z}&lang=en`,
})
const hex = (n: number): string => n.toString(16).padStart(8, '0')
const baltic = (id: string, cache: string, more: Partial<ProviderDef> = {}, ext = 'png', level = (z: number) => z): ProviderDef => ({
  id, grid: lithuania, referer: 'http://www.maps.lt/map/', attribution: `©${year} Hnit-Baltic - Map data ©${year} ESRI`, minZoom: 5, maxZoom: 19, terms: 'restricted',
  bounds: rect(56.431489960361, 20.8962105239809, 5.8924169643369, 2.58940626652217),
  url: (t) => `http://dc1.maps.lt/cache/${cache}/map/_alllayers/L${pad(level(t.z), 2)}/R${hex(t.y)}/C${hex(t.x)}.${ext}`, ...more,
})
const arcgis2d = (id: string, service: string): ProviderDef => ({
  id, grid: plateCarree, attribution: `©${year} ESRI - Map data ©${year} ArcGIS`, maxZoom: 17, terms: 'restricted',
  url: (t) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${t.z}/${t.y}/${t.x}`,
})
const polar = (id: string, grid: Grid, maxZoom: number, attribution: string, base: string, ext = '', referer?: string): ProviderDef => ({
  // the map ends at 85 degrees, where Web Mercator does
  id, grid, attribution, maxZoom, terms: 'restricted', bounds: { ...grid.area, north: Math.min(grid.area.north, 85.05112878), south: Math.max(grid.area.south, -85.05112878) },
  url: (t) => `${base}/${t.z}/${t.y}/${t.x}${ext}`, ...(referer && { referer }),
})
/** A WMS 1.1.1 GetMap of one tile in degrees. TP WMSProvider.MakeTileImageUrl. */
export function wmsTileUrl(base: string, layer: string, t: { x: number; y: number; z: number }): string {
  return `${base}${base.includes('?') ? '&' : '?'}VERSION=1.1.1&REQUEST=GetMap&SERVICE=WMS${layer && `&layers=${encodeURIComponent(layer)}`}` +
    `&styles=&bbox=${tileBox(t.x, t.y, t.z).join(',')}&width=256&height=256&srs=EPSG:4326&format=image/png`
}
const spainLayers = ['0', '1', '2', '3', '4', 'MTNSIGPAC', ...Array<string>(5).fill('MTN2000'), ...Array<string>(3).fill('MTN200'), 'MTN25', 'MTN25',
  ...Array<string>(4).fill('ORTOFOTOS')]

export const providers: readonly ProviderDef[] = [
  { id: 'None', attribution: '', maxZoom: NO_LIMIT, terms: 'open' },
  // TP has no limit; the tile usage policy's servers stop at 19 and answer 400 past it
  osm('OpenStreetMap', (t) => `https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`, {
    // TP sends OpenStreetMap's own address as the referer, and its servers answer that with a notice of a block. An app has none to send
    referer: '', maxZoom: 19, terms: 'open', bulkDiscouraged: true,
  }),
  osm('OpenStreet4UMap', (t) => `http://4umaps.eu/${t.z}/${t.x}/${t.y}.png`,
    { referer: 'http://www.4umaps.eu/map.htm', attribution: `© 4UMaps.eu, ${osmCopyright}` }),
  cycle('OpenCycleMap', 'tile.opencyclemap.org/cycle'),
  cycle('OpenCycleLandscapeMap', 'tile3.opencyclemap.org/landscape'),
  cycle('OpenCycleTransportMap', 'tile2.opencyclemap.org/transport'),
  quest('OpenStreetMapQuest', 'osm', 'png'),
  quest('OpenStreetMapQuestSattelite', 'sat', 'jpg'),
  quest('OpenStreetMapQuestHybrid', 'hyb', 'png', ['OpenStreetMapQuestSattelite', 'OpenStreetMapQuestHybrid']),
  osm('OpenSeaMapHybrid', (t) => `http://tiles.openseamap.org/seamark/${t.z}/${t.x}/${t.y}.png`,
    { referer: 'http://openseamap.org/', terms: 'open', bulkDiscouraged: true, layers: ['OpenStreetMap', 'OpenSeaMapHybrid'] }),
  {
    id: 'WikiMapiaMap', referer: 'http://wikimapia.org/', attribution: `© WikiMapia.org - Map data ©${year} WikiMapia`, maxZoom: 22, terms: 'restricted',
    url: (t) => `http://i${(t.x % 4) + (t.y % 4) * 4}.wikimapia.org/?x=${t.x}&y=${t.y}&zoom=${t.z}`,
  },
  bing('BingMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/r${quadKey(t.x, t.y, t.z)}?g=${t.version}&mkt=en&lbl=l1&stl=h&shading=hill&n=z`),
  bing('BingSatelliteMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/a${quadKey(t.x, t.y, t.z)}.jpeg?g=${t.version}&mkt=en&n=z`),
  bing('BingHybridMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/h${quadKey(t.x, t.y, t.z)}.jpeg?g=${t.version}&mkt=en&n=z`),
  amap('AMap', 'webrd04', 7),
  amap('AMapSatellite', 'webst04', 6),
  google('GoogleMap', 'm', 'm@354000000', (t) => `https://mts${server(t, 4)}.google.com/vt`, 'lyrs'),
  // the default, as TP's is and as the maintainer decided (D-05)
  google('GoogleSatelliteMap', 'k', '955', (t) => `https://khms${server(t, 4)}.google.com/kh`, undefined, { default: true }),
  google('GoogleHybridMap', 'h', 'h@333000000', (t) => `https://mts${server(t, 4)}.google.com/maps/vt`, 'lyrs', { layers: ['GoogleSatelliteMap', 'GoogleHybridMap'] }),
  google('GoogleTerrainMap', 't', 't@354,r@354000000', (t) => `https://mts${server(t, 4)}.google.com/maps/vt`, 'lyrs'),
  china('GoogleChinaMap', 'm', 'm@218'),
  china('GoogleChinaSatelliteMap', 'k', 's@165'),
  china('GoogleChinaHybridMap', 'h', 'h@264000000', ['GoogleChinaSatelliteMap', 'GoogleChinaHybridMap']),
  china('GoogleChinaTerrainMap', 't', 't@131,r@218'),
  google('GoogleKoreaMap', '', 'kr1.12', (t) => `http://mt${server(t, 4)}.gmaptiles.co.kr/mt`, 'v',
    { bounds: rect(38.6597777307125, 125.738525390625, 4.02099609375, 4.42072406219614) }),
  google('GoogleKoreaSatelliteMap', 'k', '130', (t) => `http://khm${server(t, 4)}.google.co.kr/kh`),
  google('GoogleKoreaHybridMap', '', 'kr1t.12', (t) => `http://mt${server(t, 4)}.gmaptiles.co.kr/mt`, 'v', { layers: ['GoogleKoreaSatelliteMap', 'GoogleKoreaHybridMap'] }),
  // NearMap's own GetServerNum: (x & 2) % max
  near('NearMap', (t) => `http://web${(t.x & 2) % 3}.nearmap.com/kh/v=nm&hl=en&x=${t.x}&y=${t.y}&z=${t.z}&nml=Map_${nearWord(t)}`, { referer: 'http://www.nearmap.com/' }),
  near('NearSatelliteMap', (t) => `http://web${(t.x & 2) % 4}.nearmap.com/maps/hl=en&x=${t.x}&y=${t.y}&z=${t.z}&nml=Vert${nearWord(t)}`),
  near('NearHybridMap', (t) => `http://web${(t.x & 2) % 3}.nearmap.com/maps/hl=en&x=${t.x}&y=${t.y}&z=${t.z}&nml=MapT&nmg=1`, { layers: ['NearSatelliteMap', 'NearHybridMap'] }),
  ovi('OviMap', 'normal'),
  ovi('OviSatelliteMap', 'satellite'),
  ovi('OviHybridMap', 'hybrid'),
  ovi('OviTerrainMap', 'terrain'),
  yandexMap('YandexMap', 'vec', 'map', '4.6.9'),
  yandexMap('YandexSatelliteMap', 'sat', 'sat', '3.135.0'),
  yandexMap('YandexHybridMap', 'vec', 'skl', '4.6.9', ['YandexSatelliteMap', 'YandexHybridMap']),
  baltic('LithuaniaMap', 'mapslt'),
  baltic('Lithuania 2.5d Map', 'mapslt_25d_vkkp', {}, 'png', (z) => (z >= 10 ? z - 10 : z)),
  baltic('LithuaniaOrtoFotoMap', 'mapslt_ortofoto', {}, 'jpg'),
  baltic('LithuaniaOrtoFotoMapOld', 'mapslt_ortofoto_2005', {}, 'jpg'),
  baltic('LithuaniaHybridMap', 'mapslt_ortofoto_overlay', { layers: ['LithuaniaOrtoFotoMap', 'LithuaniaHybridMap'] }),
  // the same labels over the older imagery
  baltic('LithuaniaHybridMapOld', 'mapslt_ortofoto_overlay', { layers: ['LithuaniaOrtoFotoMapOld', 'LithuaniaHybridMap'] }),
  // TP's provider fetches nothing either
  { id: 'LithuaniaTOP50', attribution: '', maxZoom: 15, terms: 'restricted' },
  {
    id: 'LatviaMap', grid: latvia, referer: 'http://www.ikarte.lv/map/default.aspx?lang=en', minZoom: 5, maxZoom: 18, terms: 'restricted',
    attribution: `©${year} Hnit-Baltic - Map data ©${year} LR Valsts zemes dieniests, SIA Envirotech`, bounds: rect(58.0794870805093, 20.3286067123543, 7.90883164336887, 2.506129113082),
    url: (t) => `http://www.maps.lt/arcgiscache/ikartelv/map/_alllayers/L${pad(t.z, 2)}/R${hex(t.y)}/C${hex(t.x)}.png`,
  },
  { id: 'MapBender, WMS demo', attribution: '', maxZoom: 17, terms: 'restricted',
    url: (t) => `http://mapbender.wheregroup.com/cgi-bin/mapserv?map=/data/umn/osm/osm_basic.map&VERSION=1.1.1&REQUEST=GetMap&SERVICE=WMS&LAYERS=OSM_Basic&styles=&bbox=${tileBox(t.x, t.y, t.z).join(',')}&width=256&height=256&srs=EPSG:4326&format=image/png` },
  {
    id: 'TurkeyMap', attribution: `©${year} Pergo - Map data ©${year} Fideltus Advanced Technology`, maxZoom: 17, terms: 'restricted', invertedY: true,
    bounds: rect(42.5830078125, 25.48828125, 19.05029296875, 6.83349609375),
    url: (t) => {
      const thirds = (n: number) => pad(n, 9).replace(/(\d{3})(?=\d)/g, '$1/')
      return `http://map${server(t, 3)}.pergo.com.tr/publish/tile/tile9913/${pad(t.z, 2)}/${thirds(t.x)}/${thirds(t.y)}.png`
    },
  },
  { id: 'CloudMade, Demo', attribution: '', maxZoom: NO_LIMIT, terms: 'restricted',
    url: (t) => `http://${'abc'[server(t, 3)]}.tile.cloudmade.com/5937c2bd907f4f4a92d8980a7c666ac0/45363@2x/256/${t.z}/${t.x}/${t.y}.png` },
  {
    id: 'SpainMap', attribution: `©${year} SIGPAC`, minZoom: 1, maxZoom: 17, terms: 'restricted',
    bounds: rect(43.8741381814747, -9.700927734375, 14.34814453125, 7.8605775962932),
    url: (t) => `http://wms.magrama.es/wms/wms.aspx?VERSION=1.1.0&REQUEST=GetMap&SERVICE=WMS&LAYERS=${spainLayers[t.z]}&styles=&bbox=${tileBox(t.x, t.y, t.z).join(',')}&width=256&height=256&srs=EPSG:4326&format=image/jpeg`,
  },
  czech('CzechMap', 'base-m'),
  czech('CzechSatelliteMap', 'ophoto-m', { maxZoom: 20 }),
  czech('CzechHybridMap', 'hybrid-m', { maxZoom: 20, layers: ['CzechSatelliteMap', 'CzechHybridMap'] }),
  czech('CzechTuristMap', '', { url: (t) => `https://mapserver.mapy.cz/turist-m/${t.z}-${t.x}-${t.y}` }),
  czech('CzechTuristWinterMap', 'wturist_winter-m'),
  czech('CzechHistoryMap', 'army2-m', { maxZoom: 15, layers: ['CzechHistoryMap', 'CzechHybridMap'] }),
  czech('CzechGeographicMap', 'zemepis-m'),
  arcgis2d('ArcGIS_Imagery_World_2D_Map', 'ESRI_Imagery_World_2D'),
  arcgis2d('ArcGIS_ShadedRelief_World_2D_Map', 'ESRI_ShadedRelief_World_2D'),
  arcgis2d('ArcGIS_StreetMap_World_2D_Map', 'ESRI_StreetMap_World_2D'),
  arcgis2d('ArcGIS_Topo_US_2D_Map', 'NGS_Topo_US_2D'),
  arcgis('ArcGIS_World_Physical_Map', 'World_Physical_Map'),
  arcgis('ArcGIS_World_Shaded_Relief_Map', 'World_Shaded_Relief'),
  arcgis('ArcGIS_World_Street_Map', 'World_Street_Map'),
  arcgis('ArcGIS_World_Terrain_Base_Map', 'World_Terrain_Base'),
  arcgis('ArcGIS_World_Topo_Map', 'World_Topo_Map'),
  {
    id: 'ArcGIS_DarbAE_Q2_2011_NAVTQ_Eng_V5_MapProvider', grid: abuDhabi, referer: 'http://www.darb.ae/', attribution: `©${year} ESRI - Map data ©${year} ArcGIS`,
    minZoom: 5, maxZoom: 19, terms: 'restricted', bounds: abuDhabi.area,
    url: (t) => `http://www.darb.ae/ArcGIS/rest/services/BaseMaps/Q2_2011_NAVTQ_Eng_V5/MapServer/tile/${t.z}/${t.y}/${t.x}`,
  },
  { id: 'WMS Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'user', needs: 'wms' },
  { id: 'WMTS Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'user', needs: 'wmts' },
  { id: 'Custom', attribution: '', maxZoom: 22, terms: 'user', needs: 'customUrl' },
  { id: 'NoMap', attribution: '', maxZoom: 22, terms: 'open' },
  { id: 'Earthbuilder Custom', attribution: '', maxZoom: 17, terms: 'restricted',
    url: (t) => `https://earthbuilder.googleapis.com/09372590152434720789-00913315481290556980-4/10/maptile/maps?v=84&authToken=CggK0cFX5-FgiRDSgKGXBQ==&x=${t.x}&y=${t.y}&z=${t.z}&s=` },
  { id: 'Statkart_Topo2', referer: 'http://www.norgeskart.no/', attribution: 'Kartverket', maxZoom: 17, terms: 'restricted',
    url: (t) => `http://opencache.statkart.no/gatekeeper/gk/gk.open_gmaps?layers=topo4&zoom=${t.z}&x=${t.x}&y=${t.y}` },
  { id: 'Eniro_Topo', referer: 'http://eniro.se/', attribution: 'Eniro', maxZoom: 17, terms: 'restricted',
    url: (t) => `http://map.eniro.com/geowebcache/service/tms1.0.0/map/${t.z}/${t.x}/${2 ** t.z - 1 - t.y}.png` },
  { id: 'MapBox Satellite', attribution: '© Mapbox © OpenStreetMap', maxZoom: 24, terms: 'user', needs: 'mapboxKey' },
  { id: 'MapboxNoFly', attribution: '© Mapbox © OpenStreetMap', maxZoom: 17, terms: 'restricted',
    url: (t) => `http://a.tiles.mapbox.com/v3/mslee.h1kk2o6r/${t.z}/${t.x}/${t.y}.png` },
  { id: 'MapBox User', attribution: '© Mapbox © OpenStreetMap', maxZoom: 24, terms: 'user', needs: 'mapboxStyleUrl' },
  gsi('Japan'),
  gsi('Japan_Lake', 'lake1', 16, 17),
  gsi('Japan_1974', 'gazo1', 10, 17, 'jpg'),
  gsi('Japan_1979', 'gazo2', 10, 17, 'jpg'),
  gsi('Japan_1984', 'gazo3', 10, 17, 'jpg'),
  gsi('Japan_1988', 'gazo4', 10, 17, 'jpg'),
  gsi('Japan_Relief', 'relief', 5, 15),
  gsi('Japan_Slopezone', 'slopezone1map', 3, 15),
  gsi('Japan_Sea', 'ccm1', 14, 16),
  polar('GIBS Arctic', gibsArctic, 8, 'NASA GIBS', 'https://gibs.earthdata.nasa.gov/wmts/epsg3413/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-08/500m', '.jpeg',
    'https://gibs.earthdata.nasa.gov'),
  polar('GIBS Antarctic', gibsAntarctic, 8, 'NASA GIBS', 'https://gibs.earthdata.nasa.gov/wmts/epsg3031/best/BlueMarble_ShadedRelief/default/2004-08/500m', '.jpeg',
    'https://gibs.earthdata.nasa.gov'),
  polar('ArcGIS Arctic Bathymetry', bathymetry, 11, 'Esri, IBCAO, GEBCO, Natural Earth',
    'https://tiles.arcgis.com/tiles/C8EMgrsFcRFL6LrL/arcgis/rest/services/Arctic_Bathymetry_Basemap/MapServer/tile'),
  polar('Esri Arctic Imagery', alaskaPolar, 16, 'Esri', 'https://services.arcgisonline.com/arcgis/rest/services/Polar/Arctic_Imagery/MapServer/tile'),
  polar('Esri Arctic Ocean Base', alaskaPolar, 16, 'Esri', 'https://services.arcgisonline.com/arcgis/rest/services/Polar/Arctic_Ocean_Base/MapServer/tile'),
  // Program.cs adds it when GDAL has loaded, over Google's imagery
  { id: 'GDAL Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'restricted', needs: 'imagery', local: true, layers: ['GoogleSatelliteMap', 'GDAL Custom'] },
]

/** What a simulated vehicle's camera shows (packages/ui/src/sitl/camera), and no map offers: Esri's imagery, and Mapzen's heights as colors, open data on AWS. */
const cameraProviders: readonly ProviderDef[] = [
  { ...arcgis('ArcGIS_World_Imagery', 'World_Imagery'), maxZoom: 19 },
  { id: 'Terrarium', attribution: 'Mapzen, AWS Terrain Tiles', maxZoom: 15, terms: 'open', url: (t) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${t.z}/${t.x}/${t.y}.png` },
]
const byId = new Map([...providers, ...cameraProviders].map((p) => [p.id, p]))
export const findProvider = (id: string): ProviderDef | undefined => byId.get(id)
/** The cache folders a provider's tiles are in, bottom layer first. TP OfflineMapPack.TileDirNames. */
export const layersOf = (id: string): string[] => byId.get(id)?.layers ?? [id]

/** The zooms an area of a provider is downloaded and recorded at: its grid's own where it has one, as in TP. */
export const zoomsOf = (p: ProviderDef): { minZoom: number; maxZoom: number } =>
  p.grid ? { minZoom: 0, maxZoom: p.grid.maxZoom } : { minZoom: p.minZoom ?? 0, maxZoom: p.maxZoom }
/** The tiles an area has at one of those zooms. */
export const rangeOf = (p: ProviderDef | undefined, area: MapArea, zoom: number): TileRange => (p?.grid ? gridRange(p.grid, area, zoom) : tileRange(area, zoom))
export const areaOf = (p: ProviderDef | undefined, range: TileRange, zoom: number): MapArea => (p?.grid ? gridArea(p.grid, range, zoom) : rangeArea(range, zoom))
