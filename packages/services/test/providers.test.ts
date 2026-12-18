import { describe, expect, it } from 'vitest'
import { pixelToLatLng, quadKey, rangeArea, tileRange } from '../src/tiles/mercator.ts'
import { parseWmsLayers, parseWmtsLayers, wmsCapabilitiesUrl } from '../src/tiles/ogc.ts'
import { findProvider, layersOf, providers, wmsTileUrl } from '../src/tiles/providers.ts'

const url = (id: string, z: number, x: number, y: number, version = findProvider(id)?.version?.shipped ?? '') => findProvider(id)?.url?.({ x, y, z, version })

describe('map providers', () => {
  it('has one entry for each provider TP registers', () => {
    const ids = providers.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    // GMapProviders.List has 66 in this build and Program.cs adds 25 with GDAL's
    expect(ids).toHaveLength(91)
  })
  it('starts with one whose terms allow it, and marks the rest', () => {
    expect(providers.filter((p) => p.default).map((p) => p.id)).toEqual(['OpenStreetMap'])
    for (const p of providers) {
      if (p.default) expect(p.terms).not.toBe('restricted')
      if (/Google|Bing|ArcGIS|Ovi|Near/.test(p.id)) expect(p.terms).toBe('restricted')
    }
  })
  it('draws every hybrid from layers it has', () => {
    for (const p of providers) for (const l of layersOf(p.id)) expect(findProvider(l)).toBeDefined()
    expect(layersOf('GoogleHybridMap')).toEqual(['GoogleSatelliteMap', 'GoogleHybridMap'])
  })
  it("writes each service's address as TP does", () => {
    expect(url('OpenStreetMap', 3, 7, 4)).toBe('https://tile.openstreetmap.org/3/7/4.png')
    // server (7 + 2 * 4) % 4; "Galileo" cut at (7 * 3 + 4) % 8
    expect(url('GoogleSatelliteMap', 3, 7, 4)).toBe('https://khms3.google.com/kh/v=955&hl=en&x=7&y=4&z=3&s=G')
    expect(url('GoogleMap', 15, 1, 10_000)).toBe('https://mts1.google.com/vt/lyrs=m@354000000&hl=en&x=1&s=&y=10000&z=15&s=Gal')
    expect(url('GoogleKoreaMap', 3, 7, 4)).toBe('http://mt3.gmaptiles.co.kr/mt/v=kr1.12&hl=en&x=7&y=4&z=3&s=G')
    expect(url('BingSatelliteMap', 3, 7, 4)).toBe('http://ecn.t3.tiles.virtualearth.net/tiles/a311.jpeg?g=4810&mkt=en&n=z')
    expect(url('ArcGIS_World_Topo_Map', 3, 7, 4)).toBe('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/3/4/7')
    expect(url('TurkeyMap', 7, 75, 1234)).toBe('http://map2.pergo.com.tr/publish/tile/tile9913/07/000/000/075/000/001/234.png')
    expect(url('Eniro_Topo', 3, 7, 4)).toBe('http://map.eniro.com/geowebcache/service/tms1.0.0/map/3/7/3.png')
    expect(url('Japan_1974', 9, 7, 4)).toBe('https://cyberjapandata.gsi.go.jp/xyz/std/9/7/4.png')
    expect(url('Japan_1974', 10, 7, 4)).toBe('https://cyberjapandata.gsi.go.jp/xyz/gazo1/10/7/4.jpg')
    expect(url('OviMap', 3, 1, 1)).toBe('http://e.maptile.maps.svc.ovi.com/maptiler/v2/maptile/newest/normal.day/3/1/1/256/png8')
  })
  it("writes the addresses of the maps on other grids", () => {
    expect(url('AMap', 3, 6, 2)).toBe('http://webrd04.is.autonavi.com/appmaptile?x=6&y=2&z=3&lang=zh_cn&size=1&scale=1&style=7')
    expect(url('GoogleChinaMap', 3, 7, 4)).toBe('http://mt3.google.cn/vt/lyrs=m@218&hl=zh-CN&gl=cn&x=7&y=4&z=3&s=G')
    expect(url('GoogleChinaSatelliteMap', 3, 7, 4, '955')).toBe('http://mt3.google.cn/vt/lyrs=s@955&gl=cn&x=7&y=4&z=3&s=G')
    expect(url('GoogleChinaHybridMap', 3, 7, 4)).toBe('http://mt3.google.cn/vt/imgtp=png32&lyrs=h@264000000&hl=zh-CN&gl=cn&x=7&y=4&z=3&s=G')
    expect(url('YandexSatelliteMap', 3, 7, 4)).toBe('http://sat04.maps.yandex.net/tiles?l=sat&v=3.135.0&x=7&y=4&z=3&lang=en')
    expect(url('LithuaniaOrtoFotoMap', 5, 300, 200)).toBe('http://dc1.maps.lt/cache/mapslt_ortofoto/map/_alllayers/L05/R000000c8/C0000012c.jpg')
    expect(url('Lithuania 2.5d Map', 11, 300, 200)).toContain('/L01/R')
    expect(url('GIBS Arctic', 2, 3, 1)).toMatch(/default\/2004-08\/500m\/2\/1\/3\.jpeg$/)
  })
  it('numbers tiles from the north-west', () => {
    expect(quadKey(3, 5, 3)).toBe('213')
    expect(tileRange({ north: 1, south: -1, west: -1, east: 1 }, 1)).toEqual({ x1: 0, y1: 0, x2: 1, y2: 1 })
    expect(tileRange({ north: 90, south: -90, west: -180, east: 180 }, 4)).toEqual({ x1: 0, y1: 0, x2: 15, y2: 15 })
    const r = { x1: 1200, y1: 1600, x2: 1203, y2: 1601 }
    expect(tileRange(rangeArea(r, 12), 12)).toEqual(r)
    expect(pixelToLatLng(128, 128, 0)).toEqual({ lat: 0, lng: 0 })
  })
})

describe('WMS and WMTS', () => {
  it('asks a WMS server for a tile in degrees', () => {
    expect(wmsTileUrl('http://host/wms?map=a', 'roads', { x: 1, y: 0, z: 1 }))
      .toMatch(/^http:\/\/host\/wms\?map=a&VERSION=1\.1\.1&REQUEST=GetMap&SERVICE=WMS&layers=roads&styles=&bbox=0,0,179\.\d+,85\.05\d+&width=256&height=256&srs=EPSG:4326&format=image\/png$/)
    expect(wmsTileUrl('http://host/wms', '', { x: 0, y: 0, z: 1 })).toContain('http://host/wms?VERSION=1.1.1&REQUEST=GetMap&SERVICE=WMS&styles=')
    expect(wmsCapabilitiesUrl('http://host/wms')).toBe('http://host/wms?version=1.1.0&Request=GetCapabilities&service=WMS')
  })
  const wms = (format: string, srs: string) => `<?xml version="1.0"?><WMT_MS_Capabilities version="1.1.1"><Capability><Request><GetMap><Format>${format}</Format></GetMap></Request>
    <Layer><Title>All</Title><SRS>${srs}</SRS><Layer><Name>roads</Name><Title>Roads &amp; tracks</Title></Layer><Layer><Name>12</Name></Layer></Layer></Capability></WMT_MS_Capabilities>`
  it("lists a WMS server's layers, or says why it can't be used", () => {
    expect(parseWmsLayers(wms('image/png', 'EPSG:4326'))).toEqual([{ id: 'roads', title: 'Roads & tracks' }, { id: '12', title: '12' }])
    expect(() => parseWmsLayers(wms('image/tiff', 'EPSG:4326'))).toThrow('unable to return PNG')
    expect(() => parseWmsLayers(wms('image/png', 'EPSG:2193'))).toThrow('unable to return EPSG:4326')
    expect(() => parseWmsLayers('<html/>')).toThrow('not a WMS')
  })
  it('lists WMTS layers on the Web Mercator grid and finds zooms by scale', () => {
    const matrix = (id: string, z: number) => `<TileMatrix><ows:Identifier>${id}</ows:Identifier><ScaleDenominator>${559082264.0287178 / 2 ** z}</ScaleDenominator>
      <TileWidth>256</TileWidth><TileHeight>256</TileHeight><MatrixWidth>${2 ** z}</MatrixWidth><MatrixHeight>${2 ** z}</MatrixHeight></TileMatrix>`
    const layer = (id: string, set: string, more: string) => `<Layer><ows:Title>${id}!</ows:Title><ows:Identifier>${id}</ows:Identifier><Style isDefault="true"><ows:Identifier>default</ows:Identifier></Style>
      <Format>image/png</Format><TileMatrixSetLink><TileMatrixSet>${set}</TileMatrixSet></TileMatrixSetLink>${more}</Layer>`
    const xml = `<Capabilities xmlns:ows="o" xmlns:xlink="x"><ows:OperationsMetadata><ows:Operation name="GetTile"><ows:DCP><ows:HTTP><ows:Get xlink:href="http://h/wmts?"/></ows:HTTP></ows:DCP></ows:Operation></ows:OperationsMetadata>
      <Contents>${layer('a', 'merc', '<ResourceURL format="image/png" resourceType="tile" template="http://h/a/{Style}/{TileMatrixSet}/{TileMatrix}/{TileRow}/{TileCol}.png"/>')}${layer('b', 'merc', '')}${layer('c', 'local', '')}
      <TileMatrixSet><ows:Identifier>merc</ows:Identifier><ows:SupportedCRS>urn:ogc:def:crs:EPSG::3857</ows:SupportedCRS>${matrix('m:05', 5)}${matrix('m:06', 6)}</TileMatrixSet>
      <TileMatrixSet><ows:Identifier>local</ows:Identifier><ows:SupportedCRS>urn:ogc:def:crs:EPSG::2193</ows:SupportedCRS>${matrix('0', 5)}</TileMatrixSet></Contents></Capabilities>`
    const [a, b, ...rest] = parseWmtsLayers(xml)
    expect(rest).toEqual([])
    expect(a).toMatchObject({ id: 'a', title: 'a!' })
    expect(a!.url(3, 4, 5)).toBe('http://h/a/default/merc/m%3A05/4/3.png')
    expect(a!.url(0, 0, 4)).toBeUndefined()
    expect(b!.url(3, 4, 6)).toBe('http://h/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=b&STYLE=default&FORMAT=image%2Fpng&TILEMATRIXSET=merc&TILEMATRIX=m%3A06&TILEROW=4&TILECOL=3')
  })
})
