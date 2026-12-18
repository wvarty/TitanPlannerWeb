/**
 * A tile's geometry: a regular grid of heights, and skirts that hang below its edges to hide the cracks between neighbors
 * of different detail. Tiles with the same grid share one index buffer. TP Terrain/TileMeshBuilder.cs, ElevationSampler.cs.
 */
import { toUtm } from './frame.ts'
import { centerLat, centerLng, tileLat, tileLng, tileMeters, type TileId } from './tiles.ts'

export interface Bounds { minE: number; maxE: number; minN: number; maxN: number }
export interface TileMesh extends Bounds {
  /** x, y, z, u, v of each vertex: meters from the origin below, and above sea level */
  vertices: Float32Array
  gridN: number
  /** (gridN + 1)² heights by row from the north-west */
  heights: Float32Array
  /** the skirts included */
  minHeight: number
  maxHeight: number
  originE: number
  originN: number
}

export const FLOATS = 5
export const MIN_GRID = 4
export const MAX_GRID = 32
/** SRTM1's: a finer grid adds vertices and no detail */
export const DEM_METERS = 30

/** Cells along an edge: about one for each height there is, a power of two. */
export function gridSizeFor(id: TileId): number {
  const meters = tileMeters(centerLat(id), id.z)
  let n = MIN_GRID
  while (n < MAX_GRID && meters / n > DEM_METERS) n *= 2
  return n
}
export const vertexCount = (n: number): number => (n + 1) * (n + 1) + 4 * (n + 1)
/** The ground's indices, which come first; the skirts' are the rest. */
export const surfaceIndexCount = (n: number): number => n * n * 6
export const indexCount = (n: number): number => surfaceIndexCount(n) + 4 * n * 6

/** Latitudes of the rows from the north, longitudes of the columns from the west. */
export function gridLatLngs(id: TileId, n: number): { lats: Float64Array; lngs: Float64Array } {
  const lats = new Float64Array(n + 1)
  const lngs = new Float64Array(n + 1)
  for (let k = 0; k <= n; k++) {
    lats[k] = tileLat(id.y + k / n, id.z)
    lngs[k] = tileLng(id.x + k / n, id.z)
  }
  return { lats, lngs }
}

/** Enough for the crack a coarser neighbor can leave: half a cell of slope, and more where it is rugged. */
export const skirtDepth = (cellMeters: number, minH: number, maxH: number): number => Math.max(5, cellMeters * 0.5 + (maxH - minH) * 0.02)

/** A step along an edge (north, south, west, east) as an index in the grid. */
function edgeIndex(edge: number, s: number, n: number): number {
  const cols = n + 1
  switch (edge) {
    case 0: return s
    case 1: return n * cols + s
    case 2: return s * cols
    default: return s * cols + n
  }
}

export function buildMesh(id: TileId, n: number, lats: ArrayLike<number>, lngs: ArrayLike<number>, heights: Float32Array, zone: number): TileMesh {
  const cols = n + 1
  const count = cols * cols
  const origin = toUtm(centerLat(id), centerLng(id), zone)
  const v = new Float32Array(vertexCount(n) * FLOATS)
  const mesh: TileMesh = {
    vertices: v, gridN: n, heights, minHeight: Infinity, maxHeight: -Infinity, originE: origin.e, originN: origin.n,
    minE: Infinity, maxE: -Infinity, minN: Infinity, maxN: -Infinity,
  }
  for (let j = 0, o = 0; j < cols; j++) {
    for (let i = 0; i < cols; i++, o += FLOATS) {
      const { e, n: north } = toUtm(lats[j]!, lngs[i]!, zone)
      const h = heights[j * cols + i]!
      mesh.minE = Math.min(mesh.minE, e)
      mesh.maxE = Math.max(mesh.maxE, e)
      mesh.minN = Math.min(mesh.minN, north)
      mesh.maxN = Math.max(mesh.maxN, north)
      mesh.minHeight = Math.min(mesh.minHeight, h)
      mesh.maxHeight = Math.max(mesh.maxHeight, h)
      v[o] = e - origin.e
      v[o + 1] = north - origin.n
      v[o + 2] = h
      v[o + 3] = i / n
      v[o + 4] = j / n
    }
  }
  const skirt = skirtDepth((mesh.maxE - mesh.minE) / n, mesh.minHeight, mesh.maxHeight)
  mesh.minHeight -= skirt
  for (let edge = 0, o = count * FLOATS; edge < 4; edge++) {
    for (let s = 0; s < cols; s++, o += FLOATS) {
      const from = edgeIndex(edge, s, n) * FLOATS
      v.copyWithin(o, from, from + FLOATS)
      v[o + 2]! -= skirt
    }
  }
  return mesh
}

/** Triangles of every tile with this grid. */
export function buildIndices(n: number): Uint16Array {
  const cols = n + 1
  const indices = new Uint16Array(indexCount(n))
  let o = 0
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * cols + i
      const c = a + cols
      indices.set([a, c, a + 1, a + 1, c, c + 1], o)
      o += 6
    }
  }
  for (let edge = 0; edge < 4; edge++) {
    for (let s = 0; s < n; s++) {
      const top0 = edgeIndex(edge, s, n)
      const top1 = edgeIndex(edge, s + 1, n)
      const low = cols * cols + edge * cols + s
      indices.set([top0, low, top1, top1, low, low + 1], o)
      o += 6
    }
  }
  return indices
}

/** Where a tile will be before it has loaded, from its corners and the middles of its edges. */
export function estimateBounds(id: TileId, zone: number): Bounds {
  const b: Bounds = { minE: Infinity, maxE: -Infinity, minN: Infinity, maxN: -Infinity }
  for (let j = 0; j <= 2; j++) {
    const lat = tileLat(id.y + j * 0.5, id.z)
    for (let i = 0; i <= 2; i++) {
      const { e, n } = toUtm(lat, tileLng(id.x + i * 0.5, id.z), zone)
      b.minE = Math.min(b.minE, e)
      b.maxE = Math.max(b.maxE, e)
      b.minN = Math.min(b.minN, n)
      b.maxN = Math.max(b.maxN, n)
    }
  }
  return b
}

/** The grid's height at a place in it, in cells from the north-west, held at its edges. */
export function gridHeight(grid: ArrayLike<number>, n: number, u: number, v: number): number {
  const cols = n + 1
  const x = Math.max(0, Math.min(n, u))
  const y = Math.max(0, Math.min(n, v))
  const i = Math.min(Math.trunc(x), n - 1)
  const j = Math.min(Math.trunc(y), n - 1)
  const at = j * cols + i
  const top = grid[at]! + (grid[at + 1]! - grid[at]!) * (x - i)
  const bottom = grid[at + cols]! + (grid[at + cols + 1]! - grid[at + cols]!) * (x - i)
  return top + (bottom - top) * (y - j)
}
/** A tile's heights from an ancestor's, until its own arrive. */
export function heightsFromAncestor(id: TileId, n: number, ancestor: TileId, heights: ArrayLike<number>, ancestorN: number): Float32Array {
  const out = new Float32Array((n + 1) * (n + 1))
  const scale = 1 / 2 ** (id.z - ancestor.z)
  for (let j = 0; j <= n; j++) {
    const v = ((id.y + j / n) * scale - ancestor.y) * ancestorN
    for (let i = 0; i <= n; i++) out[j * (n + 1) + i] = gridHeight(heights, ancestorN, ((id.x + i / n) * scale - ancestor.x) * ancestorN, v)
  }
  return out
}
