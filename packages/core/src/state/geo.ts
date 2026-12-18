/** TP PointLatLngAlt.cs, as far as the state needs it. Degrees and meters. */
export interface LatLngAlt {
  lat: number
  lng: number
  alt: number
  tag?: string
}

const deg2rad = Math.PI / 180

/** Meters (GetDistance and GetDistance2, which are the same formula). */
export function distance(a: LatLngAlt, b: LatLngAlt): number {
  const lat1 = a.lat * deg2rad
  const lat2 = b.lat * deg2rad
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(((b.lng - a.lng) * deg2rad) / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 1000
}

/** Degrees, 0 to 360. */
export function bearing(a: LatLngAlt, b: LatLngAlt): number {
  const lat1 = a.lat * deg2rad
  const lat2 = b.lat * deg2rad
  const dLng = (b.lng - a.lng) * deg2rad
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return (Math.atan2(y, x) / deg2rad + 360) % 360
}

type Point = LatLngAlt
const orientation = (p: Point, q: Point, r: Point): 0 | 1 | 2 => {
  const v = (q.lat - p.lat) * (r.lng - q.lng) - (q.lng - p.lng) * (r.lat - q.lat)
  return v === 0 ? 0 : v > 0 ? 1 : 2
}
const onSegment = (p: Point, q: Point, r: Point): boolean =>
  q.lng <= Math.max(p.lng, r.lng) && q.lng >= Math.min(p.lng, r.lng) && q.lat <= Math.max(p.lat, r.lat) && q.lat >= Math.min(p.lat, r.lat)

function doIntersect(p1: Point, q1: Point, p2: Point, q2: Point): boolean {
  const o1 = orientation(p1, q1, p2)
  const o2 = orientation(p1, q1, q2)
  const o3 = orientation(p2, q2, p1)
  const o4 = orientation(p2, q2, q1)
  return (o1 !== o2 && o3 !== o4)
    || (o1 === 0 && onSegment(p1, p2, q1)) || (o2 === 0 && onSegment(p1, q2, q1))
    || (o3 === 0 && onSegment(p2, p1, q2)) || (o4 === 0 && onSegment(p2, q1, q2))
}

/** TP PolygonTools.isInside: crossings of a ray from `p` to longitude 360. */
export function isInside(polygon: readonly Point[], p: Point): boolean {
  const n = polygon.length
  if (n < 3) return false
  const extreme = { lat: p.lat, lng: 360, alt: 0 }
  let count = 0
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!
    const b = polygon[(i + 1) % n]!
    if (!doIntersect(a, b, p, extreme)) continue
    if (orientation(a, p, b) === 0) return onSegment(a, p, b)
    count++
  }
  return count % 2 === 1
}
