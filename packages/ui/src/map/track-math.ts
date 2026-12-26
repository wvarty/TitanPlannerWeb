import type { LngLat } from './MapView.tsx'

/** a place this near 0, 0 is a vehicle without a fix, in degrees; one this far from the last, in meters, is not where it flew to since */
const NOWHERE = 0.01, JUMP = 2000
/**
 * The track with the new point, or undefined when it adds nothing. TP leaves out a place of exactly 0, 0 (FlightData.cs:5164),
 * and a vehicle finding its fix has it draw a line across the map: here a place near 0, 0 is left out as well, and from one
 * far off the track starts again.
 */
export function addPoint<P extends LngLat>(track: readonly P[], at: P, limit: number, keep: (p: P) => P = (p) => ({ lat: p.lat, lng: p.lng }) as P): P[] | undefined {
  if (Math.abs(at.lat) < NOWHERE && Math.abs(at.lng) < NOWHERE) return undefined
  const last = track.at(-1)
  if (last && last.lat === at.lat && last.lng === at.lng) return undefined
  if (last && Math.hypot(at.lat - last.lat, (at.lng - last.lng) * Math.cos((at.lat * Math.PI) / 180)) * 111_320 > JUMP) return [keep(at)]
  return [...track.slice(Math.max(0, track.length + 1 - limit)), keep(at)]
}

interface Point { lat: number; lng: number; alt: number }
/**
 * The track as it is drawn: each point eased over the two before and after it, which takes the steps of the fixes and the
 * tremble of the heights out of it, and a curve through those, `parts` pieces between two. A long track is left as it is
 * between its points, which are close enough.
 */
export function smoothTrack(points: readonly Point[], parts = 3): Point[] {
  const n = points.length
  if (n < 3) return points.map((p) => ({ lat: p.lat, lng: p.lng, alt: p.alt }))
  const at = (i: number) => points[Math.max(0, Math.min(n - 1, i))]!
  const weights = [1, 2, 3, 2, 1]
  // the ends stay where they are: the line begins and ends at what was flown
  const eased = points.map((p, i): Point => {
    if (i === 0 || i === n - 1) return { lat: p.lat, lng: p.lng, alt: p.alt }
    const sum = { lat: 0, lng: 0, alt: 0 }
    weights.forEach((w, k) => {
      const q = at(i + k - 2)
      sum.lat += q.lat * w
      sum.lng += q.lng * w
      sum.alt += q.alt * w
    })
    return { lat: sum.lat / 9, lng: sum.lng / 9, alt: sum.alt / 9 }
  })
  if (parts < 2 || n > 1500) return eased
  const e = (i: number) => eased[Math.max(0, Math.min(n - 1, i))]!
  const out: Point[] = []
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, d] = [e(i - 1), e(i), e(i + 1), e(i + 2)]
    for (let k = 0; k < parts; k++) {
      const t = k / parts
      // Catmull and Rom's curve through b and c
      const curve = (key: keyof Point) => 0.5 * (2 * b[key] + (c[key] - a[key]) * t + (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * t * t + (3 * b[key] - a[key] - 3 * c[key] + d[key]) * t * t * t)
      out.push({ lat: curve('lat'), lng: curve('lng'), alt: curve('alt') })
    }
  }
  out.push(e(n - 1))
  return out
}
