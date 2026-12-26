/** The mission of the demo flight: around the field where SITL starts, which is Woodley's, Apollo XI. */
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { firstPlace } from './locations.ts'

const { Lat: lat, Lng: lng, Heading: heading } = firstPlace
export const demoHome = { lat, lng, heading }
/** `ahead` along the runway and `right` of it, in meters. */
function at(ahead: number, right: number): { lat: number; lng: number } {
  const h = (heading * Math.PI) / 180, north = ahead * Math.cos(h) - right * Math.sin(h), east = ahead * Math.sin(h) + right * Math.cos(h)
  return { lat: lat + north / 111_320, lng: lng + east / (111_320 * Math.cos((lat * Math.PI) / 180)) }
}
const item = (command: number, alt: number, o: Partial<MissionItem> = {}): MissionItem => ({ command, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, p1: 0, p2: 0, p3: 0, p4: 0, lat: 0, lng: 0, alt, ...o })
/** Takeoff and a box to the left of the runway. After its last point a plane comes home by itself, and circles there. */
export const demoMission: readonly MissionItem[] = [
  item(MAV_CMD.TAKEOFF, 50, { p1: 15 }),
  item(MAV_CMD.WAYPOINT, 80, at(600, 0)), item(MAV_CMD.WAYPOINT, 80, at(600, -500)), item(MAV_CMD.WAYPOINT, 80, at(-400, -500)), item(MAV_CMD.WAYPOINT, 80, at(-400, 0)),
]
/** As the vehicle keeps it: home first. */
export const withHome = (alt: number): MissionItem[] => [item(MAV_CMD.WAYPOINT, alt, { frame: MAV_FRAME.GLOBAL, lat, lng }), ...demoMission]
