/**
 * Tile grids that are not Web Mercator's: where a place is on them, and a Web Mercator tile made from their tiles.
 * TP shows such a map in its own projection (ExtLibs/GMap.NET.Core/GMap.NET.Projections); the map here draws Web Mercator only.
 */
import type { MapArea } from '@tgcs/core/api/services.ts'
import proj4 from 'proj4'
import { crop, sample, type Raster } from './image.ts'
import { pixelToLatLng, type TileRange } from './mercator.ts'

type Point = [number, number]
export interface Grid {
  /** pixels a side */
  tile: number
  /** the last of its own zooms, which are not the map's */
  maxZoom: number
  /** where it is defined */
  area: MapArea
  /** the top left corner, and the size of a pixel, in the projection's units */
  origin: Point
  resolution(zoom: number): number
  /** columns and rows, when the service says; otherwise its area settles them */
  size?(zoom: number): Point
  /** to the projection's units, east and north */
  project(lng: number, lat: number): Point
  unproject(x: number, y: number): Point
}

const projection = (definition: string): Pick<Grid, 'project' | 'unproject'> => {
  const p = proj4(definition)
  return { project: (lng, lat) => p.forward([lng, lat]) as Point, unproject: (x, y) => p.inverse([x, y]) as Point }
}
const world: MapArea = { west: -180, south: -85.05112878, east: 180, north: 85.05112878 }
const HALF = 20037508.342789244

// GCJ-02, the offset maps in China must have. MercatorProjectionGCJ.cs
const A = 6378245
const EE = 0.0066934216229659433
const { sin, cos, sqrt, abs, PI } = Math
export function toGcj(lng: number, lat: number): Point {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lng, lat]
  const x = lng - 105
  const y = lat - 35
  const waves = ((20 * sin(6 * x * PI) + 20 * sin(2 * x * PI)) * 2) / 3
  const north = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x)) + waves +
    ((20 * sin(y * PI) + 40 * sin((y / 3) * PI)) * 2) / 3 + ((160 * sin((y / 12) * PI) + 320 * sin((y * PI) / 30)) * 2) / 3
  const east = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x)) + waves +
    ((20 * sin(x * PI) + 40 * sin((x / 3) * PI)) * 2) / 3 + ((150 * sin((x / 12) * PI) + 300 * sin((x / 30) * PI)) * 2) / 3
  const r = (lat / 180) * PI
  const w = 1 - EE * sin(r) ** 2
  return [lng + (east * 180) / ((A / sqrt(w)) * cos(r) * PI), lat + (north * 180) / (((A * (1 - EE)) / (w * sqrt(w))) * PI)]
}
/** The inverse has no formula. TP takes the offset at the shifted place; repeating it brings that from meters to millimeters. */
export function fromGcj(lng: number, lat: number): Point {
  let [x, y] = [lng, lat]
  for (let i = 0; i < 4; i++) {
    const [gx, gy] = toGcj(x, y)
    x += lng - gx
    y += lat - gy
  }
  return [x, y]
}

const mercatorTiles = { tile: 256, maxZoom: 24, area: world, origin: [-HALF, HALF] as Point, size: (z: number): Point => [2 ** z, 2 ** z],
  resolution: (z: number) => (2 * HALF) / 256 / 2 ** z }
const spherical = projection('EPSG:3857')
export const gcj: Grid = {
  ...mercatorTiles, project: (lng, lat) => spherical.project(...toGcj(lng, lat)), unproject: (x, y) => fromGcj(...spherical.unproject(x, y)),
}
/** Mercator on the ellipsoid. MercatorProjectionYandex.cs */
export const yandex: Grid = { ...mercatorTiles, ...projection('+proj=merc +a=6378137 +rf=298.257223563 +lon_0=0 +units=m') }

const baltic = [1587.50317500635, 793.751587503175, 529.167725002117, 264.583862501058, 132.291931250529, 52.9167725002117, 26.4583862501058,
  13.2291931250529, 6.61459656252646, 2.64583862501058, 1.32291931250529, 0.529167725002117, 0.264583862501058]
const gridOf = (resolutions: number[]): Pick<Grid, 'tile' | 'resolution'> => ({ tile: 256, resolution: (z) => resolutions[z]! })
/** LKS94. MapsLTProjection.cs */
export const lithuania: Grid = {
  ...gridOf(baltic), maxZoom: 12, origin: [-5122000, 10000100], area: { west: 20.22, south: 53.33, east: 27.11, north: 56.55 },
  ...projection('+proj=tmerc +lat_0=0 +lon_0=24 +k=0.9998 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m'),
}
/** LKS92. MapsLVProjection.cs */
export const latvia: Grid = {
  ...gridOf(baltic), maxZoom: 11, origin: [-5120900, 3998100], area: { west: 20.22, south: 55.55, east: 28.28, north: 58.58 },
  ...projection('+proj=tmerc +lat_0=0 +lon_0=24 +k=0.9996 +x_0=500000 +y_0=-6000000 +ellps=GRS80 +units=m'),
}

const degrees: Pick<Grid, 'project' | 'unproject'> = { project: (lng, lat) => [lng, lat], unproject: (x, y) => [x, y] }
/** Two tiles by one for the world at zoom 0. PlateCarreeProjection.cs */
export const plateCarree: Grid = {
  ...degrees, tile: 512, maxZoom: 15, area: world, origin: [-180, 90], resolution: (z) => 360 / 1024 / 2 ** z, size: (z) => [2 ** (z + 1), 2 ** z],
}
const darb = [0.0118973050291514, 0.0059486525145757, 0.00297432625728785, 0.00118973050291514, 0.00059486525145757, 0.000356919150874542,
  0.000178459575437271, 0.000118973050291514, 5.9486525145757e-5, 3.56919150874542e-5, 1.90356880466422e-5, 9.51784402332112e-6, 4.75892201166056e-6]
/** PlateCarreeProjectionDarbAe.cs */
export const abuDhabi: Grid = {
  ...degrees, ...gridOf(darb), maxZoom: 12, origin: [-400, 400],
  area: { west: 49.8846923723311, north: 28.0188609585523, east: 58.2247031977662, south: 21.154115956732 },
}

const ARCTIC: MapArea = { west: -180, south: 30, east: 180, north: 90 }
const wgs84 = '+datum=WGS84 +units=m'
const gibs = { tile: 512, maxZoom: 4, origin: [-4194304, 4194304] as Point, resolution: (z: number) => 8388608 / 1024 / 2 ** z,
  size: (z: number): Point => [2 ** (z + 1), 2 ** (z + 1)] }
/** EPSG:3413. PolarStereographicNorthProjection.cs */
export const gibsArctic: Grid = { ...gibs, area: ARCTIC, ...projection(`+proj=stere +lat_0=90 +lat_ts=70 +lon_0=-45 ${wgs84}`) }
/** EPSG:3031. PolarStereographicSouthProjection.cs */
export const gibsAntarctic: Grid = {
  ...gibs, area: { west: -180, south: -90, east: 180, north: -30 }, ...projection(`+proj=stere +lat_0=-90 +lat_ts=-71 +lon_0=0 ${wgs84}`),
}
/** EPSG:3995. EPSG3995Projection.cs */
export const bathymetry: Grid = {
  tile: 256, maxZoom: 10, area: ARCTIC, origin: [-30636100, 30636100], resolution: (z) => 67733.46880027094 / 2 ** z, size: (z) => [3 * 2 ** z, 3 * 2 ** z],
  ...projection(`+proj=stere +lat_0=90 +lat_ts=71 +lon_0=0 ${wgs84}`),
}
/** EPSG:5936. EPSG5936Projection.cs */
export const alaskaPolar: Grid = {
  tile: 256, maxZoom: 14, area: { ...ARCTIC, south: 50 }, origin: [-28567784.109255, 32567784.109255], resolution: (z) => 238810.81335399998 / 2 ** z,
  size: (z) => [2 ** z, 2 ** z], ...projection(`+proj=stere +lat_0=90 +lat_ts=90 +lon_0=-150 +k=0.994 +x_0=2000000 +y_0=2000000 ${wgs84}`),
}

/** A place's pixel on the grid, not rounded. */
export function toPixel(g: Grid, lng: number, lat: number, zoom: number): Point {
  const [x, y] = g.project(lng, lat)
  const r = g.resolution(zoom)
  return [(x - g.origin[0]) / r, (g.origin[1] - y) / r]
}

/**
 * The tiles covering an area. TP takes those between its north-west and south-east corners, which on a grid that is turned
 * against north leaves some out.
 */
export function gridRange(g: Grid, area: MapArea, zoom: number): TileRange {
  const west = Math.max(area.west, g.area.west)
  const east = Math.min(area.east, g.area.east)
  const south = Math.max(area.south, g.area.south)
  const north = Math.min(area.north, g.area.north)
  const none = { x1: 0, y1: 0, x2: -1, y2: -1 }
  if (west > east || south > north) return none
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  const STEPS = 24
  for (let i = 0; i <= STEPS; i++) {
    for (let j = 0; j <= STEPS; j++) {
      const [x, y] = toPixel(g, west + ((east - west) * i) / STEPS, south + ((north - south) * j) / STEPS, zoom)
      x1 = Math.min(x1, x)
      x2 = Math.max(x2, x)
      y1 = Math.min(y1, y)
      y2 = Math.max(y2, y)
    }
  }
  const [columns, rows] = g.size?.(zoom) ?? [Infinity, Infinity]
  const at = (v: number, last: number) => Math.min(Math.max(Math.floor(v / g.tile), 0), last - 1)
  return { x1: at(x1, columns), y1: at(y1, rows), x2: at(x2, columns), y2: at(y2, rows) }
}

/** The area some of the grid's tiles cover. */
export function gridArea(g: Grid, r: TileRange, zoom: number): MapArea {
  const size = g.tile * g.resolution(zoom)
  const a = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity }
  const STEPS = 8
  for (let i = 0; i <= STEPS; i++) {
    for (let j = 0; j <= STEPS; j++) {
      const [lng, lat] = g.unproject(g.origin[0] + (r.x1 + ((r.x2 + 1 - r.x1) * i) / STEPS) * size, g.origin[1] - (r.y1 + ((r.y2 + 1 - r.y1) * j) / STEPS) * size)
      a.west = Math.min(a.west, lng)
      a.east = Math.max(a.east, lng)
      a.south = Math.min(a.south, lat)
      a.north = Math.max(a.north, lat)
    }
  }
  return {
    west: Math.max(a.west, g.area.west), south: Math.max(a.south, g.area.south), east: Math.min(a.east, g.area.east), north: Math.min(a.north, g.area.north),
  }
}

const SIZE = 256
/** A tile is stretched by up to this much before the next zoom's are fetched. */
const STRETCH = 1.4

/** Where each pixel of a Web Mercator tile is in some other coordinates; NaN where it isn't. */
export function warp(z: number, x: number, y: number, to: (lng: number, lat: number) => Point | undefined): { xs: Float64Array; ys: Float64Array } {
  const xs = new Float64Array(SIZE * SIZE).fill(NaN)
  const ys = new Float64Array(SIZE * SIZE).fill(NaN)
  const at = (px: number, py: number) => {
    const { lat, lng } = pixelToLatLng(x * SIZE + px + 0.5, y * SIZE + py + 0.5, z)
    return to(lng, lat)
  }
  // a projection is nearly straight over a few pixels, except where a tile is a good part of the world
  const step = z < 5 ? 1 : 16
  const nodes = SIZE / step + 1
  if (step > 1) {
    const mesh = Array.from({ length: nodes * nodes }, (_, i) => at((i % nodes) * step, Math.floor(i / nodes) * step))
    for (let cy = 0; cy < nodes - 1; cy++) {
      for (let cx = 0; cx < nodes - 1; cx++) {
        const corners = [mesh[cy * nodes + cx], mesh[cy * nodes + cx + 1], mesh[(cy + 1) * nodes + cx], mesh[(cy + 1) * nodes + cx + 1]]
        for (let j = 0; j < step; j++) {
          for (let i = 0; i < step; i++) {
            const o = (cy * step + j) * SIZE + cx * step + i
            const [a, b, c, d] = corners
            if (a && b && c && d) {
              const u = i / step
              const v = j / step
              xs[o] = (a[0] * (1 - u) + b[0] * u) * (1 - v) + (c[0] * (1 - u) + d[0] * u) * v
              ys[o] = (a[1] * (1 - u) + b[1] * u) * (1 - v) + (c[1] * (1 - u) + d[1] * u) * v
            } else {
              const p = at(cx * step + i, cy * step + j)
              if (p) [xs[o], ys[o]] = p
            }
          }
        }
      }
    }
  } else {
    for (let o = 0; o < SIZE * SIZE; o++) {
      const p = at(o % SIZE, Math.floor(o / SIZE))
      if (p) [xs[o], ys[o]] = p
    }
  }
  return { xs, ys }
}

/** How far apart neighboring pixels are, about the middle of what is there. */
export function spacing({ xs, ys }: { xs: Float64Array; ys: Float64Array }): number {
  let best = NaN
  let nearest = Infinity
  for (let py = 0; py < SIZE - 8; py += 8) {
    for (let px = 0; px < SIZE - 1; px += 8) {
      const o = py * SIZE + px
      const d = Math.hypot(px - SIZE / 2, py - SIZE / 2)
      const s = Math.hypot(xs[o + 1]! - xs[o]!, ys[o + 1]! - ys[o]!)
      if (d < nearest && s > 0) {
        nearest = d
        best = s
      }
    }
  }
  return best
}

/** One Web Mercator tile from a grid's own tiles. `get` gives one of those, or null where there is none. */
export async function reproject(
  g: Grid, z: number, x: number, y: number, get: (z: number, x: number, y: number) => Promise<Raster | null>,
): Promise<Raster | null> {
  const a = g.area
  const places = warp(z, x, y, (lng, lat) => (lng < a.west || lng > a.east || lat < a.south || lat > a.north ? undefined : g.project(lng, lat)))
  const step = spacing(places)
  if (Number.isNaN(step)) return null
  let zoom = 0
  while (zoom < g.maxZoom && g.resolution(zoom) > step * STRETCH) zoom++
  const r = g.resolution(zoom)
  const { xs, ys } = places
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  const [columns, rows] = g.size?.(zoom) ?? [Infinity, Infinity]
  for (let o = 0; o < xs.length; o++) {
    xs[o] = (xs[o]! - g.origin[0]) / r
    ys[o] = (g.origin[1] - ys[o]!) / r
    const u = xs[o]!
    const v = ys[o]!
    if (!(u >= 0 && v >= 0 && u < columns * g.tile && v < rows * g.tile)) {
      xs[o] = NaN
      continue
    }
    x1 = Math.min(x1, u)
    x2 = Math.max(x2, u)
    y1 = Math.min(y1, v)
    y2 = Math.max(y2, v)
  }
  if (x1 > x2) return null
  const tile = (v: number, last: number) => Math.min(Math.max(Math.floor(v / g.tile), 0), last - 1)
  const range = { x1: tile(x1 - 1, columns), y1: tile(y1 - 1, rows), x2: tile(x2 + 1, columns), y2: tile(y2 + 1, rows) }
  const wide = range.x2 - range.x1 + 1
  const high = range.y2 - range.y1 + 1
  if (wide * high > 64) return null
  const tiles = await Promise.all(Array.from({ length: wide * high }, (_, i) => get(zoom, range.x1 + (i % wide), range.y1 + Math.floor(i / wide))))
  if (tiles.every((t) => !t)) return null
  return sample(crop(tiles, wide, g.tile), { xs, ys }, { x: range.x1 * g.tile, y: range.y1 * g.tile }, step / r)
}
