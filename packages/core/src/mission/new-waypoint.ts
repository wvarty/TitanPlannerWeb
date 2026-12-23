/** Where a waypoint added into a mission goes, so that it is on the map beside the items it is between. TP Utilities/NewWaypoint.cs. */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { hasLocation, isNode } from './flight.ts'
import { distanceOf, type LatLng } from './geodesy.ts'
import type { MissionItem } from './item.ts'

const turn = (lng: number): number => (lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng)
/** A share of the way from one to the other the short way round, past it for more than 1. */
const along = (from: LatLng, to: LatLng, share: number): LatLng => ({
  lat: Math.max(-90, Math.min(90, from.lat + (to.lat - from.lat) * share)), lng: turn(from.lng + turn(to.lng - from.lng) * share),
})
/** The places on one side, nearest first: the items' that are on the way, and home before the first. */
function places(items: readonly MissionItem[], from: number, step: 1 | -1, home: LatLng | undefined): LatLng[] {
  const found: LatLng[] = []
  for (let i = from; i >= 0 && i < items.length; i += step) {
    const item = items[i]!
    if (item.command === MAV_CMD.RETURN_TO_LAUNCH) {
      if (home) found.push(home)
    } else if (isNode(item) && hasLocation(item)) found.push({ lat: item.lat, lng: item.lng })
  }
  if (step < 0 && home) found.push(home)
  return found
}
/**
 * Halfway between the places before and after `at` (the item it goes before, or the end), or, with a place on one side only, on
 * from that one by half the way to it from the next on that side. A return to launch is at home. Undefined with nothing to go by.
 * `items`: the mission without home and without the new waypoint.
 */
export function newWaypointPlace(items: readonly MissionItem[], at: number, homeAt: LatLng | undefined): LatLng | undefined {
  const home = homeAt && (homeAt.lat !== 0 || homeAt.lng !== 0) ? homeAt : undefined
  const to = Math.max(0, Math.min(items.length, at))
  const before = places(items, to - 1, -1, home), after = places(items, to, 1, home)
  if (before[0] && after[0]) return along(before[0], after[0], 0.5)
  const side = before.length ? before : after, near = side[0]
  const far = near && side.slice(1).find((p) => distanceOf(p, near) > 1)
  return far && along(far, near, 1.5)
}
