import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { MissionItem } from '../mission/item.ts'
import { bearing, distance, isInside, type LatLngAlt } from './geo.ts'

const isCircle = (command: number): boolean =>
  command === MAV_CMD.FENCE_CIRCLE_EXCLUSION || command === MAV_CMD.FENCE_CIRCLE_INCLUSION || command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION

/** A circle alone; a polygon's vertices, up to the count its param1 gives. */
function chunks(items: readonly MissionItem[]): MissionItem[][] {
  const out: MissionItem[][] = []
  for (let at = 0; at < items.length; ) {
    const first = items[at]!
    let n = 1
    if (!isCircle(first.command))
      while (at + n < items.length && n < items[at + n]!.p1 && items[at + n]!.command === first.command) n++
    out.push(items.slice(at, at + n))
    at += n
  }
  return out
}

/** Meters to the nearest fence, 0 when breached, 99999 without one. TP CurrentState.cs GeoFenceDist. */
export function geoFenceDistance(fence: ReadonlyMap<number, MissionItem>, location: LatLngAlt, home: LatLngAlt): number {
  let total = 99999
  const list = chunks(
    [...fence].sort((a, b) => a[0] - b[0]).map(([, item]) => item).filter((item) => item.command !== MAV_CMD.FENCE_RETURN_POINT),
  )
  for (const sub of list) {
    const first = sub[0]!
    if (first.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION) {
      const d = distance(first, location)
      if (d < first.p1) return 0
      total = Math.min(d - first.p1, total)
    } else if (first.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || first.command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION) {
      let center: LatLngAlt = first
      if (first.command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION) {
        // centered on home. Without one the distance is unknown (and ArduPilot won't load this fence)
        if (home.lat === 0 && home.lng === 0) return 0
        center = home
      }
      const d = distance(center, location)
      if (d > first.p1) return 0
      total = Math.min(first.p1 - d, total)
    }
    if (sub.length < 3) continue

    const loop = [...sub, first]
    if (isInside(loop, location)) {
      if (first.command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION) return 0
    } else if (first.command === MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION) return 0

    for (let i = 0; i + 1 < loop.length; i++) {
      const a = loop[i]!
      const b = loop[i + 1]!
      const toLocation = distance(a, location)
      const angle = ((bearing(a, location) - bearing(a, b)) * Math.PI) / 180
      const along = Math.cos(angle) * toLocation
      // only where our point is still within the line's length
      if (along < 0 || along > distance(a, b)) continue
      total = Math.min(total, Math.abs(Math.sin(angle) * toLocation))
    }
  }
  // the points too: outside the polygon the nearest can be a corner
  for (const item of list.flat()) {
    if (item.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || item.command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION) continue
    total = Math.min(total, distance(item, location))
  }
  return total
}
