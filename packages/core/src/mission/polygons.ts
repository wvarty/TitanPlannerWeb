/** The polygons on the PLAN map. TP Utilities/MapPolygons.cs, FlightPlanner.Polygons.cs. */
import { distanceOf, fromUtm, listToUtm, type LatLng } from './geodesy.ts'
import { formatFixed, formatRoundTrip, parseDouble, splitLines } from './dotnet.ts'
import { offsetPolygon, signedArea, type XY } from './offset.ts'

/** Corners in order, the first not repeated at the end. */
export type Corners = readonly LatLng[]
const sameAs = (a: LatLng, b: LatLng) => a.lat === b.lat && a.lng === b.lng

/** Square meters. */
export const polygonArea = (corners: Corners): number => Math.abs(signedArea(listToUtm(corners)))
/** Meters round it. */
export const polygonPerimeter = (corners: Corners): number =>
  corners.reduce((sum, p, i) => sum + distanceOf(p, corners[(i + 1) % corners.length]!), 0)

/** With its sides moved out by so many meters, or in: several where that takes it apart, none where nothing is left. */
export function offsetCorners(corners: Corners, meters: number): LatLng[][] {
  const points = listToUtm(corners)
  const first = points[0]
  if (!first || points.length < 3) return []
  const local = points.map((p) => ({ x: (p.x - first.x) * 1000, y: (p.y - first.y) * 1000 }))
  return offsetPolygon(local, meters * 1000).map((shape) =>
    shape.map((p) => fromUtm({ x: p.x / 1000 + first.x, y: p.y / 1000 + first.y, zone: first.zone })))
}

/** Whether a point is within so many pixels of one of the sides, as they are drawn. */
export function isOnOutline(corners: readonly XY[], at: XY, reach: number): boolean {
  return corners.some((a, i) => {
    const b = corners[(i + 1) % corners.length]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = dx * dx + dy * dy
    const along = length <= 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length))
    return (a.x + along * dx - at.x) ** 2 + (a.y + along * dy - at.y) ** 2 <= reach * reach
  })
}

/** Hectares and acres, then square meters and square feet. */
export function areaText(squareMeters: number): string {
  const short = (v: number) => (v < 10 ? formatFixed(v, 2) : v < 100 ? formatFixed(v, 1) : formatFixed(v, 0, 0, true))
  const whole = (v: number) => formatFixed(v, 0, 0, true)
  return `${short(squareMeters * 1e-4)} ha (${short(squareMeters * 0.000247105)} acres)\n${whole(squareMeters)} m² (${whole(squareMeters * 10.7639)} ft²)`
}
/** Meters or feet up close, kilometers or miles further out. TP FlightPlanner.PolygonDrawing.cs DistanceText. */
export function distanceText(meters: number, feet: boolean): string {
  if (feet) {
    const f = meters * 3.28084
    return f < 5280 ? `${formatFixed(f, 0)} ft` : `${formatFixed(f / 5280, 2)} mi`
  }
  return meters < 1000 ? `${formatFixed(meters, 0)} m` : `${formatFixed(meters / 1000, 2)} km`
}

/** Without the first again at the end. */
export function openCorners(corners: Corners): LatLng[] {
  const open = [...corners]
  while (open.length > 1 && sameAs(open[0]!, open.at(-1)!)) open.pop()
  return open
}

const SEPARATOR = '#polygon'
/** A .poly file's lines: each corner, the first again at the end. One with several has a comment before each. */
export function polygonsToLines(polygons: readonly Corners[], header: string): string[] {
  return [header, ...polygons.flatMap((p) => [
    ...(polygons.length > 1 ? [SEPARATOR] : []),
    ...[...p, ...p.slice(0, 1)].map((c) => `${formatRoundTrip(c.lat)} ${formatRoundTrip(c.lng)}`),
  ])]
}
/** @throws FormatError where a line isn't two numbers */
export function polygonsFromLines(lines: Iterable<string>): LatLng[][] {
  const polygons: LatLng[][] = [[]]
  for (const line of lines) {
    if (line.startsWith('#')) {
      if (line.trim() === SEPARATOR) polygons.push([])
      continue
    }
    const items = line.split(/[ \t]+/).filter(Boolean)
    if (items.length >= 2) polygons.at(-1)!.push({ lat: parseDouble(items[0]!), lng: parseDouble(items[1]!) })
  }
  return polygons.map(openCorners).filter((p) => p.length >= 3)
}
export const writePolyFile = (polygons: readonly Corners[], version: string): string =>
  polygonsToLines(polygons, `#saved by Mission Planner ${version}`).map((l) => `${l}\r\n`).join('')
export const readPolyFile = (text: string): LatLng[][] => polygonsFromLines(splitLines(text))
