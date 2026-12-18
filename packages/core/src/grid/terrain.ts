/** The ground under an area at once: fetched as a lattice, read between its posts, so that a survey can follow a drag without waiting. */
import { DEG, type LatLng } from '../mission/geodesy.ts'

export interface Lattice {
  south: number
  west: number
  /** Degrees between posts */
  dLat: number
  dLng: number
  rows: number
  columns: number
}
/** Posts over the points and `margin` meters round them, 30 m apart (SRTM's own) or as far as `most` a side allows. */
export function latticeOver(points: readonly LatLng[], margin: number, most = 60): Lattice | undefined {
  if (points.length === 0) return undefined
  let [south, north, west, east] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of points) {
    south = Math.min(south, p.lat)
    north = Math.max(north, p.lat)
    west = Math.min(west, p.lng)
    east = Math.max(east, p.lng)
  }
  const perLat = 111_320
  const perLng = perLat * Math.max(0.01, Math.cos(((south + north) / 2) * DEG))
  const [high, wide] = [(north - south) * perLat + 2 * margin, (east - west) * perLng + 2 * margin]
  const count = (meters: number) => Math.max(2, Math.min(most, Math.ceil(meters / 30) + 1))
  const [rows, columns] = [count(high), count(wide)]
  return { south: south - margin / perLat, west: west - margin / perLng, dLat: high / perLat / (rows - 1), dLng: wide / perLng / (columns - 1), rows, columns }
}
export const postsOf = (l: Lattice): LatLng[] =>
  Array.from({ length: l.rows * l.columns }, (_, i) => ({ lat: l.south + Math.floor(i / l.columns) * l.dLat, lng: l.west + (i % l.columns) * l.dLng }))
/** Whether all the points are on it. */
export const covers = (l: Lattice, points: readonly LatLng[]): boolean => points.every((p) =>
  p.lat >= l.south && p.lat <= l.south + (l.rows - 1) * l.dLat && p.lng >= l.west && p.lng <= l.west + (l.columns - 1) * l.dLng)
/** The height at a point; undefined off the lattice and where a post beside it isn't known. */
export function groundOn(l: Lattice, heights: readonly (number | null | undefined)[]): (p: LatLng) => number | undefined {
  return (p) => {
    const y = (p.lat - l.south) / l.dLat
    const x = (p.lng - l.west) / l.dLng
    if (!(y >= -1e-9 && x >= -1e-9 && y <= l.rows - 1 + 1e-9 && x <= l.columns - 1 + 1e-9)) return undefined
    const row = Math.max(0, Math.min(l.rows - 2, Math.floor(y)))
    const column = Math.max(0, Math.min(l.columns - 2, Math.floor(x)))
    const at = row * l.columns + column
    const [a, b, c, d] = [heights[at], heights[at + 1], heights[at + l.columns], heights[at + l.columns + 1]]
    if (a == null || b == null || c == null || d == null) return undefined
    const [u, v] = [x - column, y - row]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
}
