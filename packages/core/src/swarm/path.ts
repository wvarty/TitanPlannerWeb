/** Places along a path: a leader's trail, or a mission. TP Swarm/FollowPath.cs, Swarm/WaypointLeader/Path.cs and DroneGroup.cs. */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { bearingOf, distanceOf, newpos, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'

/** Where a leader has been, newest last. */
export class Trail {
  readonly points: LatLngAlt[] = []
  readonly #length: number
  /** as much of it is kept as its followers need, in meters */
  constructor(length: number) { this.#length = length }
  add(p: LatLngAlt): void {
    const last = this.points.at(-1)
    if (last && distanceOf(last, p) < 0.5) return
    this.points.push({ lat: p.lat, lng: p.lng, alt: p.alt })
    let kept = 0
    for (let i = this.points.length - 1; i > 0; i--) {
      kept += distanceOf(this.points[i]!, this.points[i - 1]!)
      if (kept > this.#length) return void this.points.splice(0, i - 1)
    }
  }
  /** Places each `gap` behind the one before it, from the leader back. TP began at the trail's oldest end, so they stayed where the leader had set off. */
  behind(count: number, gap: number): LatLngAlt[] {
    const out: LatLngAlt[] = []
    let from = this.points.at(-1)
    for (let i = this.points.length - 2; i >= 0 && from && out.length < count; i--) {
      const p = this.points[i]!
      if (distanceOf(from, p) < gap) continue
      out.push(p)
      from = p
    }
    return out
  }
}

const legs = new Set<number>([MAV_CMD.WAYPOINT, MAV_CMD.SPLINE_WAYPOINT])
const LONGEST = 5000
/** The legs of a mission as points 0.1 m apart; the first is home, whose height counts as that of the waypoint after it. */
export function missionPath(items: readonly MissionItem[], step = 0.1): LatLngAlt[] {
  const out: LatLngAlt[] = []
  let from: LatLngAlt | undefined
  for (const item of items) {
    if (!from) {
      from = { lat: item.lat, lng: item.lng, alt: 0 }
      continue
    }
    if (!legs.has(item.command)) continue
    const length = distanceOf(from, item)
    if (length > LONGEST) continue
    const bearing = bearingOf(from, item), start = from.alt === 0 ? item.alt : from.alt
    for (let n = 1; n * step < length; n++) out.push({ ...newpos({ lat: from.lat, lng: from.lng }, bearing, n * step), alt: start + ((n * step) / length) * (item.alt - start) })
    from = { lat: item.lat, lng: item.lng, alt: item.alt }
  }
  return out
}
export function nearestOn(path: readonly LatLngAlt[], to: LatLng): number {
  let best = -1, least = Infinity
  for (const [i, p] of path.entries()) {
    const d = distanceOf(to, p)
    if (d < least) [best, least] = [i, d]
  }
  return best
}
/** Places on the path, `lead` ahead of where it is nearest to `at` and each `gap` behind the one before; none when the path ends before the first. */
export function placesOn(path: readonly LatLngAlt[], at: LatLng, lead: number, gap: number, most = 20): LatLngAlt[] {
  const start = nearestOn(path, at)
  if (start < 0) return []
  const from = path[start]!
  const out: LatLngAlt[] = []
  while (out.length < most) {
    const want = lead - out.length * gap
    const by = want < 0 ? -1 : 1
    let i = start
    // the last point is the end: nothing is ahead of it
    while (i >= 0 && i < path.length - 1 && distanceOf(from, path[i]!) < Math.abs(want)) i += by
    if (i < 0 || i >= path.length - 1) break
    out.push({ ...path[i]! })
    if (gap === 0) break
  }
  return out
}
/** The same as a V: the first in front, the others to the left and right of the path behind it. */
export function placesInV(path: readonly LatLngAlt[], at: LatLng, lead: number, gap: number): LatLngAlt[] {
  const [front, ...rest] = placesOn(path, at, lead, gap)
  if (!front) return []
  return [front, ...rest.flatMap((p, i) => [90, -90].map((side) => newpos(p, bearingOf(p, front) + side, (gap / 2) * (i + 1))))]
}
/** How far a place is from the lines between the waypoints. */
export function offPath(waypoints: readonly LatLng[], at: LatLng): number {
  let least = Infinity
  for (const [i, a] of waypoints.entries()) {
    const d = distanceOf(a, at)
    least = Math.min(least, d)
    const b = waypoints[i + 1]
    if (!b) continue
    const angle = ((bearingOf(a, at) - bearingOf(a, b)) * Math.PI) / 180
    const along = Math.cos(angle) * d
    // TP took a place behind the line's start for one beside it
    if (along >= 0 && along <= distanceOf(a, b)) least = Math.min(least, Math.abs(Math.sin(angle) * d))
  }
  return least
}
