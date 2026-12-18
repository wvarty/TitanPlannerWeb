import { encode, decode } from 'fast-png'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as grids from '../src/tiles/grids.ts'
import { decodeImage } from '../src/tiles/image.ts'
import { latLngToPixel, pixelToLatLng, rangeCount } from '../src/tiles/mercator.ts'
import { providers, rangeOf, zoomsOf } from '../src/tiles/providers.ts'
import { fakeFetch, hostWith } from './helpers.ts'

const rad = Math.PI / 180
const e2 = 2 / 298.257223563 - 1 / 298.257223563 ** 2
const ecc = Math.sqrt(e2)
/** PolarStereographicNorthProjection.ComputeT */
const t = (phi: number) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - ecc * Math.sin(phi)) / (1 + ecc * Math.sin(phi))) ** (ecc / 2)

describe('other tile grids', () => {
  it('shifts places in China as GCJ-02 does, and nowhere else', () => {
    const [lng, lat] = grids.toGcj(116.404, 39.915)
    expect(lng).toBeCloseTo(116.41024449916938, 8)
    expect(lat).toBeCloseTo(39.91640428150164, 8)
    expect(grids.toGcj(149.1, -35.3)).toEqual([149.1, -35.3])
    const [x, y] = grids.fromGcj(lng, lat)
    expect(x).toBeCloseTo(116.404, 8)
    expect(y).toBeCloseTo(39.915, 8)
  })
  it("puts Yandex's tiles on the ellipsoid, as MercatorProjectionYandex", () => {
    const k = 0.0818191908426
    for (const [lng, lat] of [[37.62, 55.75], [-70, -33]] as const) {
      const r = lat * rad
      const z = Math.tan(Math.PI / 4 + r / 2) / Math.tan(Math.PI / 4 + Math.asin(k * Math.sin(r)) / 2) ** k
      const scale = 53.5865938 / 2 ** (23 - 10)
      const [x, y] = grids.toPixel(grids.yandex, lng, lat, 10)
      expect(x).toBeCloseTo((20037508.342789 + 6378137 * lng * rad) * scale, 1)
      expect(y).toBeCloseTo((20037508.342789 - 6378137 * Math.log(z)) * scale, 1)
    }
  })
  it('knows the Baltic grids by the length of their meridian', () => {
    // from the equator to 55 degrees on GRS80
    const arc = 6097230.3131
    expect(grids.lithuania.project(24, 55)).toEqual([expect.closeTo(500_000, 3), expect.closeTo(arc * 0.9998, 1)])
    expect(grids.latvia.project(24, 55)).toEqual([expect.closeTo(500_000, 3), expect.closeTo(arc * 0.9996 - 6_000_000, 1)])
  })
  it("agrees with TP's polar projections", () => {
    const variantB = (lng: number, lat: number, standard: number, middle: number): [number, number] => {
      const c = standard * rad
      const rho = (6378137 * (Math.cos(c) / Math.sqrt(1 - e2 * Math.sin(c) ** 2)) * t(lat * rad)) / t(c)
      return [rho * Math.sin((lng - middle) * rad), -rho * Math.cos((lng - middle) * rad)]
    }
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 1))
    near(grids.gibsArctic.project(20, 78), variantB(20, 78, 70, -45))
    near(grids.bathymetry.project(20, 78), variantB(20, 78, 71, 0))
    const [x, y] = variantB(20, 78, 71, 0)
    near(grids.gibsAntarctic.project(20, -78), [x, -y])
    const f = Math.sqrt((1 + ecc) ** (1 + ecc) * (1 - ecc) ** (1 - ecc))
    const rho = (2 * 6378137 * 0.994 * t(78 * rad)) / f
    near(grids.alaskaPolar.project(20, 78), [2_000_000 + rho * Math.sin(170 * rad), 2_000_000 - rho * Math.cos(170 * rad)])
  })
  it('finds the tiles of an area, and the area of some tiles', () => {
    const area = { west: 25.2, south: 54.6, east: 25.4, north: 54.75 }
    const r = grids.gridRange(grids.lithuania, area, 8)
    expect(rangeCount(r)).toBeGreaterThan(1)
    const back = grids.gridArea(grids.lithuania, r, 8)
    expect(back.west <= area.west && back.south <= area.south && back.east >= area.east && back.north >= area.north).toBe(true)
    expect(rangeCount(grids.gridRange(grids.lithuania, { west: 0, south: 0, east: 1, north: 1 }, 5))).toBe(0)
    expect(grids.gridRange(grids.plateCarree, { west: -180, south: -85, east: 180, north: 85 }, 1)).toEqual({ x1: 0, y1: 0, x2: 3, y2: 1 })
    for (const p of providers) if (p.grid && p.bounds) expect(rangeCount(rangeOf(p, p.bounds, 2)), p.id).toBeGreaterThan(0)
  })
})

/** A picture that says where it is: red and green are its longitude and latitude. */
const colorOf = (lng: number, lat: number, area: { west: number; south: number; east: number; north: number }) =>
  [((lng - area.west) / (area.east - area.west)) * 255, ((lat - area.south) / (area.north - area.south)) * 255]
function painted(g: grids.Grid, area: { west: number; south: number; east: number; north: number }, z: number, x: number, y: number): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(g.tile * g.tile * 3)
  const r = g.resolution(z)
  for (let i = 0; i < g.tile * g.tile; i++) {
    const [lng, lat] = g.unproject(g.origin[0] + (x * g.tile + (i % g.tile) + 0.5) * r, g.origin[1] - (y * g.tile + Math.floor(i / g.tile) + 0.5) * r)
    const [red, green] = colorOf(lng, lat, area)
    data[i * 3] = red!
    data[i * 3 + 1] = green!
    data[i * 3 + 2] = 77
  }
  return new Uint8Array(encode({ width: g.tile, height: g.tile, data, channels: 3 }))
}

describe('redrawing on the Web Mercator grid', () => {
  it.each([
    ['LithuaniaMap', 13, 54.6872, 25.2797, /L(\d+)\/R(\w+)\/C(\w+)\.png/, 16],
    ['YandexMap', 12, 55.7517, 37.6178, /x=(\d+)&y=(\d+)&z=(\d+)/, 10],
    ['AMap', 12, 39.915, 116.404, /x=(\d+)&y=(\d+)&z=(\d+)/, 10],
    ['ArcGIS_StreetMap_World_2D_Map', 9, -35.3, 149.1, /tile\/(\d+)\/(\d+)\/(\d+)/, 10],
    ['GIBS Arctic', 5, 72, 20, /500m\/(\d+)\/(\d+)\/(\d+)/, 10],
  ] as const)('shows each place of %s where it is', async (id, z, lat, lng, parts, base) => {
    const p = providers.find((q) => q.id === id)!
    const span = 360 / 2 ** z
    const area = { west: lng - 4 * span, east: lng + 4 * span, south: lat - 3 * span, north: lat + 3 * span }
    const net = fakeFetch((url) => {
      const m = parts.exec(url)!.slice(1).map((v, i) => parseInt(v, base === 16 && i > 0 ? 16 : 10))
      const [tz, ty, tx] = url.includes('&z=') ? [m[2]!, m[1]!, m[0]!] : [m[0]!, m[1]!, m[2]!]
      return new Response(painted(p.grid!, area, tz, tx, ty))
    })
    const { host, dataDir } = hostWith(net.fetch)
    const at = latLngToPixel(lat, lng, z)
    const [x, y] = [Math.floor(at.x / 256), Math.floor(at.y / 256)]
    const tile = await host.tile(id, z, x, y)
    const got = decodeImage(tile!.data)!
    expect([got.width, got.height]).toEqual([256, 256])
    let worst = 0
    for (const [px, py] of [[3, 3], [128, 40], [200, 220], [252, 252], [at.x % 256, at.y % 256]] as const) {
      const here = pixelToLatLng(x * 256 + px + 0.5, y * 256 + py + 0.5, z)
      const want = colorOf(here.lng, here.lat, area)
      const o = (py * 256 + px) * 4
      expect(got.data[o + 3]).toBe(255)
      worst = Math.max(worst, Math.abs(got.data[o]! - want[0]!), Math.abs(got.data[o + 1]! - want[1]!))
    }
    // a step of color is several pixels wide
    expect(worst).toBeLessThanOrEqual(1.6)
    // the service's own tiles are what is kept, and a second look asks for nothing
    expect(existsSync(join(dataDir, 'tiles', id))).toBe(true)
    const asked = net.urls.length
    expect(asked).toBeLessThanOrEqual(12)
    await host.tile(id, z, x, y)
    expect(net.urls).toHaveLength(asked)
  })
  it("downloads an area at the grid's own zooms, and counts and draws it so", async () => {
    const p = providers.find((q) => q.id === 'LithuaniaMap')!
    const area = { west: 25.2, south: 54.6, east: 25.4, north: 54.75 }
    const net = fakeFetch(() => new Response(new Uint8Array(encode({ width: 256, height: 256, data: new Uint8Array(256 * 256 * 3), channels: 3 }))))
    const { host, client } = hostWith(net.fetch)
    expect((await client.call('tiles.providers', {})).find((q) => q.id === p.id)?.downloadZooms).toEqual({ minZoom: 0, maxZoom: 12 })
    expect(zoomsOf(p)).toEqual({ minZoom: 0, maxZoom: 12 })
    const { tiles } = await client.call('tiles.estimate', { provider: p.id, area, minZoom: 6, maxZoom: 7 })
    const r = await client.call('offline.download', { name: 'Vilnius', provider: p.id, area, minZoom: 6, maxZoom: 7 })
    expect(r).toMatchObject({ fetched: tiles, failed: 0 })
    expect(await client.call('offline.stats', { id: r.area!.id })).toMatchObject({ tiles, expected: tiles })
    const preview = await client.call('offline.preview', { id: r.area!.id, maxTilesPerSide: 4 })
    expect(preview!.layers).toEqual(['LithuaniaMap@own'])
    const [, x, y] = preview!.present[0]!
    expect((await host.tile('LithuaniaMap@own', preview!.zoom, x, y))?.contentType).toBe('image/png')
  })
})

describe('pictures', () => {
  it('reads PNGs with a palette, gray and 1 bit', () => {
    const palette: [number, number, number][] = [[1, 2, 3], [200, 100, 50]]
    const indexed = encode({ width: 2, height: 1, data: Uint8Array.of(1, 0), channels: 1, depth: 8, palette })
    expect([...decodeImage(indexed)!.data]).toEqual([200, 100, 50, 255, 1, 2, 3, 255])
    const gray = encode({ width: 1, height: 1, data: Uint8Array.of(90, 128), channels: 2, depth: 8 })
    expect([...decodeImage(gray)!.data]).toEqual([90, 90, 90, 128])
    const bits = encode({ width: 4, height: 1, data: Uint8Array.of(0b10100000), channels: 1, depth: 1 })
    expect(decode(bits).depth).toBe(1)
    expect([...decodeImage(bits)!.data].filter((_, i) => i % 4 === 0)).toEqual([255, 0, 255, 0])
    expect(decodeImage(Uint8Array.of(0xff, 0xd8, 0xff, 0))).toBeNull()
  })
})
