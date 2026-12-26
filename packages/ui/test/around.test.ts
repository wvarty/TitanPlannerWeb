import { expect, test } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'
import { around, keepAround, reach, ROOT, type Eye, type TileAt } from '../src/map/around.ts'
import { fill } from '../src/map/terrain.ts'

// a view 1600 pixels high with MapLibre's own angle, 36.87 degrees
const scale = 1600 / 2 / Math.tan((36.87 * Math.PI) / 360)
const eye = (height: number): Eye => ({ lat: 34.1766, lng: -118.4828, height, scale })
const source = { min: 0, max: 22, size: 256 }
const RAD = Math.PI / 180
const tileOf = (lat: number, lng: number, z: number): TileAt =>
  ({ z, x: Math.floor(((lng + 180) / 360) * 2 ** z), y: Math.floor(((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** z) })
const over = (t: TileAt, lat: number, lng: number): boolean => {
  const at = tileOf(lat, lng, t.z)
  return at.x === t.x && at.y === t.y
}

test('the ground is kept as far round the camera as TP’s 3D map draws it', () => {
  // TP Map3D.ViewRadius
  expect(reach(0)).toBe(30_000)
  expect(reach(600)).toBeCloseTo(3570 * Math.sqrt(600) * 1.15, 6)
  expect(reach(50_000)).toBe(150_000)
})

test('round the camera every place has one tile, the finer the nearer, four times coarser than in view', () => {
  // under a camera 60 m up, a tile's pixel may take 5 of the screen's: tiles of 32 m, which zoom 20 has there
  const low = around(eye(60), source)
  expect(low.filter((t) => over(t, 34.1766, -118.4828))).toEqual([tileOf(34.1766, -118.4828, 20)])
  // a few hundred, however low the camera is
  expect(low.length).toBeGreaterThan(200)
  expect(low.length).toBeLessThan(900)
  // from 600 m up, which sees 100 km: a kilometer, ten and ninety off, any way, one tile each, and coarser each time
  const tiles = around(eye(600), source)
  expect(tiles.filter((t) => over(t, 34.1766, -118.4828))).toEqual([tileOf(34.1766, -118.4828, 17)])
  const zooms = [1000, 10_000, 90_000].map((m) => {
    return [0, 90, 180, 270].map((bearing) => {
      const lat = 34.1766 + (Math.cos(bearing * RAD) * m) / 111_320, lng = -118.4828 + (Math.sin(bearing * RAD) * m) / (111_320 * Math.cos(34.1766 * RAD))
      const there = tiles.filter((t) => over(t, lat, lng))
      expect(there).toHaveLength(1)
      return there[0]!.z
    })
  })
  expect(Math.min(...zooms[0]!)).toBeGreaterThan(Math.max(...zooms[1]!))
  expect(Math.min(...zooms[1]!)).toBeGreaterThan(Math.max(...zooms[2]!))
  expect(Math.max(...zooms[2]!)).toBeLessThanOrEqual(ROOT + 1)
})

test('a source ends at its finest tile, starts at its coarsest, and from too far up nothing is kept', () => {
  // heights: zoom 9 to 13
  const heights = around(eye(600), { min: 9, max: 13, size: 256 })
  expect(new Set(heights.map((t) => t.z))).toEqual(new Set([10, 11, 12, 13]))
  expect(heights.filter((t) => over(t, 34.1766, -118.4828))).toEqual([tileOf(34.1766, -118.4828, 13)])
  // one that has nothing as fine as the roots
  expect(around(eye(60), { min: 0, max: 8, size: 256 })).toEqual([])
  // the whole world in view
  expect(around(eye(5_000_000), source)).toEqual([])
})

test('a view that sees no horizon keeps the ground no further than it is told', () => {
  const near = around({ ...eye(2400), within: 9600 }, source), all = around(eye(2400), source)
  expect(near.length).toBeLessThan(all.length / 2)
  expect(Math.min(...near.map((t) => t.z))).toBeGreaterThan(Math.min(...all.map((t) => t.z)))
  // what is kept of the near ground is the same
  expect(near.filter((t) => over(t, 34.1766, -118.4828))).toEqual(all.filter((t) => over(t, 34.1766, -118.4828)))
})

test('across the date line the tiles go on round the world', () => {
  const tiles = around({ lat: 0, lng: 179.99, height: 600, scale }, source)
  expect(tiles.some((t) => t.x >= 2 ** t.z)).toBe(true)
  expect(tiles.some((t) => t.x < 2 ** t.z)).toBe(true)
})

/** MapLibre's name of a tile, as much of it as is used. */
class Id {
  key: string
  canonical: { z: number; x: number; y: number }
  constructor(public overscaledZ: number, public wrap: number, z: number, x: number, y: number) {
    this.canonical = { z, x, y }
    this.key = `${wrap}/${z}/${x}/${y}`
  }
  scaledTo(z: number): Id {
    const by = this.canonical.z - z
    return new Id(z, this.wrap, z, this.canonical.x >> by, this.canonical.y >> by)
  }
}
function mapWith(manager: object): GlMap {
  return { style: { tileManagers: { a: manager } }, on: () => undefined } as unknown as GlMap
}

test('MapLibre is given the tiles round the camera with those in view, and heights their coarsest first', () => {
  const asked: Id[][] = []
  const pictures = { _source: { type: 'raster', minzoom: 0, maxzoom: 20, tileSize: 256 }, used: true, _updateRetainedTiles(ideal: Id[]) { asked.push(ideal) } }
  keepAround(mapWith(pictures), () => eye(600))
  const view = [tileOf(34.1766, -118.4828, 17)].map((t) => new Id(t.z, 0, t.z, t.x, t.y))
  pictures._updateRetainedTiles(view)
  expect(asked[0]![0]).toBe(view[0])
  expect(asked[0]!.length).toBeGreaterThan(100)
  expect(new Set(asked[0]!.map((t) => t.key)).size).toBe(asked[0]!.length)
  // a source nothing is drawn with is left alone, as is one that is not of tiles
  const unused = { _source: { type: 'raster', minzoom: 0, maxzoom: 20, tileSize: 256 }, used: false, _updateRetainedTiles(ideal: Id[]) { asked.push(ideal) } }
  keepAround(mapWith(unused), () => eye(600))
  unused._updateRetainedTiles(view)
  expect(asked[1]).toBe(view)
  const shapes = { _source: { type: 'geojson' }, used: true, _updateRetainedTiles(ideal: Id[]) { asked.push(ideal) } }
  keepAround(mapWith(shapes), () => eye(600))
  shapes._updateRetainedTiles(view)
  expect(asked[2]).toBe(view)
  // heights: the tiles of zoom 9 before any finer one
  const heights = { _source: { type: 'raster-dem', minzoom: 9, maxzoom: 13, tileSize: 256 }, usedForTerrain: true, _updateRetainedTiles(ideal: Id[]) { asked.push(ideal) } }
  keepAround(mapWith(heights), () => eye(600))
  const fine = tileOf(34.1766, -118.4828, 13)
  heights._updateRetainedTiles([new Id(13, 0, 13, fine.x, fine.y), new Id(9, 0, 9, fine.x >> 4, fine.y >> 4)])
  const zooms = asked[3]!.map((t) => t.canonical.z), first = zooms.findIndex((z) => z > 9)
  expect(first).toBeGreaterThan(0)
  expect(zooms.slice(first).every((z) => z > 9)).toBe(true)
  // with no camera given, as on a phone, what is in view alone
  const plain = { _source: { type: 'raster', minzoom: 0, maxzoom: 20, tileSize: 256 }, used: true, _updateRetainedTiles(ideal: Id[]) { asked.push(ideal) } }
  keepAround(mapWith(plain), () => undefined)
  plain._updateRetainedTiles(view)
  expect(asked[4]).toBe(view)
})

test('heights that have not come take the nearest known one, and a tile with none says so', () => {
  const NA = NaN
  const some = Float32Array.from([NA, 5, NA, NA, NA, NA, 7, NA, 9])
  expect(fill(some, 3)).toBe(true)
  // the row with none takes the row beside it
  expect([...some]).toEqual([5, 5, 5, 5, 5, 5, 7, 7, 9])
  const none = new Float32Array(9).fill(NaN)
  expect(fill(none, 3)).toBe(false)
  expect([...none].every(Number.isNaN)).toBe(true)
})
