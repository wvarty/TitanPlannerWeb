/** The photos a vehicle has taken, the ground each covers, and how often the ground is covered. TP GCSViews/FlightData.cs "camera points", ExtLibs/Maps/GMapMarkerPhoto.cs and GMapMarkerOverlapCount.cs, ExtLibs/Utilities/ImageProjection.cs. */
import { DEG, newpos, type LatLng } from '../mission/geodesy.ts'

/** As CAMERA_FEEDBACK tells it: SI units, degrees. */
export interface PhotoShot extends LatLng {
  /** The component that said so, whose clock `time` is of */
  compid: number
  /** Seconds */
  time: number
  camera: number
  image: number
  /** Above sea level */
  alt: number
  roll: number
  pitch: number
  yaw: number
}
export interface PhotoOnMap extends PhotoShot {
  /** Sooner after the last than CAM_MIN_INTERVAL allows */
  early: boolean
}
/**
 * The photos of all components of a vehicle, `first` before the others, each once: two components may tell of the same one,
 * which then is within a meter. One component's own are never taken for the same.
 */
export function gatherPhotos(shots: readonly PhotoShot[], first: number, minInterval: number): PhotoOnMap[] {
  const out: PhotoOnMap[] = []
  const cells = new Map<string, LatLng[]>()
  const NEAR = 1e-5
  const compids = [...new Set(shots.map((s) => s.compid))].toSorted((a, b) => Number(b === first) - Number(a === first) || a - b)
  for (const compid of compids) {
    const own = shots.filter((s) => s.compid === compid).toSorted((a, b) => a.time - b.time)
    const kept: PhotoOnMap[] = []
    own.forEach((s, i) => {
      const [row, column] = [Math.floor(s.lat / NEAR), Math.floor(s.lng / NEAR)]
      for (let r = row - 1; r <= row + 1; r++)
        for (let c = column - 1; c <= column + 1; c++)
          if (cells.get(`${r},${c}`)?.some((p) => Math.abs(p.lat - s.lat) < NEAR && Math.abs(p.lng - s.lng) < NEAR)) return
      kept.push({ ...s, early: i > 0 && s.time - own[i - 1]!.time < minInterval })
    })
    for (const k of kept) {
      const key = `${Math.floor(k.lat / NEAR)},${Math.floor(k.lng / NEAR)}`
      cells.set(key, [...(cells.get(key) ?? []), k])
    }
    out.push(...kept)
  }
  return out
}

/**
 * Where a camera fixed under a vehicle sees the ground: its photo's corners ahead on the left, ahead on the right, behind on
 * the right and behind on the left. Undefined where one of them looks past the ground. `flat`: the ground where `ground`
 * doesn't know it.
 */
export function tiltedFootprint(s: LatLng & Pick<PhotoShot, 'alt' | 'roll' | 'pitch' | 'yaw'>, across: number, along: number, ground: (p: LatLng) => number | undefined, flat = 0): LatLng[] | undefined {
  const [sr, cr, sp, cp] = [Math.sin(s.roll * DEG), Math.cos(s.roll * DEG), Math.sin(s.pitch * DEG), Math.cos(s.pitch * DEG)]
  const [right, ahead] = [Math.tan((across / 2) * DEG), Math.tan((along / 2) * DEG)]
  const FAR = 20_000
  const from = { lat: s.lat, lng: s.lng }
  const out: LatLng[] = []
  for (const [a, r] of [[ahead, -right], [ahead, right], [-ahead, right], [-ahead, -right]] as const) {
    // the ray in the body's axes, forward, right and down, turned by roll and then pitch
    const [y, down] = [r * cr - sr, r * sr + cr]
    const [x, z] = [a * cp + down * sp, -a * sp + down * cp]
    if (z <= 0.01) return undefined
    const slope = Math.hypot(x, y) / z
    const bearing = s.yaw + Math.atan2(y, x) / DEG
    const over = (d: number) => s.alt - (slope > 0 ? d / slope : 0) - (ground(newpos(from, bearing, d)) ?? flat)
    let above = over(0)
    if (above <= 0) return undefined
    if (slope < 1e-6) {
      out.push(from)
      continue
    }
    const step = Math.max(5, (above * slope) / 8)
    let d = 0
    for (;;) {
      const next = over(d + step)
      if (next <= 0) {
        out.push(newpos(from, bearing, d + (step * above) / (above - next)))
        break
      }
      above = next
      d += step
      if (d > FAR) return undefined
    }
  }
  return out
}

export function isInside(area: readonly LatLng[], p: LatLng): boolean {
  let inside = false
  area.forEach((a, i) => {
    const b = area[(i + 1) % area.length]!
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside
  })
  return inside
}
/** Degrees between the dots */
const DOT = 1e-4
/** How many photos have each place on them, on the dots of a lattice. None over more than a degree. */
export function overlapCounts(footprints: readonly (readonly LatLng[])[]): { lat: number; lng: number; count: number }[] {
  const counts = new Map<string, { lat: number; lng: number; count: number }>()
  const all = footprints.flat()
  if (all.length === 0) return []
  const range = (points: readonly LatLng[], of: (p: LatLng) => number): [number, number] => points.reduce<[number, number]>(([lo, hi], p) => [Math.min(lo, of(p)), Math.max(hi, of(p))], [Infinity, -Infinity])
  const [s, n] = range(all, (p) => p.lat)
  const [w, e] = range(all, (p) => p.lng)
  if (n - s > 1 || e - w > 1) return []
  for (const f of footprints) {
    const [south, north] = range(f, (p) => p.lat)
    const [west, east] = range(f, (p) => p.lng)
    for (let row = Math.ceil(south / DOT); row * DOT <= north; row++)
      for (let column = Math.ceil(west / DOT); column * DOT <= east; column++) {
        const p = { lat: row * DOT, lng: column * DOT }
        if (!isInside(f, p)) continue
        const key = `${row},${column}`
        const was = counts.get(key)
        if (was) was.count++
        else counts.set(key, { ...p, count: 1 })
      }
  }
  return [...counts.values()]
}
/** For 1 to 8 and more */
export const OVERLAP_COLORS = ['#800080', '#0000FF', '#00FFFF', '#008000', '#FFFF00', '#FFA500', '#FF0000', '#8B0000'] as const
/** A photo taken further over than this isn't counted. */
export const MOST_ROLL = 25
