/** Where the gimbal's line of sight meets the ground. TP ExtLibs/ArduPilot/GimbalPoint.cs ProjectPoint. */
import { DEG, newpos, type LatLng, type LatLngAlt } from '@tgcs/core/mission/geodesy.ts'

const STEP = 50
const REACH = 1000
/** Degrees and meters; `pitch` below zero looks down, `pan` is from the nose. A sentence when it meets none. */
export async function gimbalTarget(v: LatLng & { altasl: number; yaw: number; pitch: number; pan: number }, heights: (points: LatLng[]) => Promise<(number | null)[]>): Promise<LatLngAlt | string> {
  if (v.lat === 0 && v.lng === 0) return 'The vehicle has no position yet.'
  if (v.pitch === 0 && v.pan === 0) return "The vehicle doesn't report a gimbal's angles, or it looks straight ahead."
  if (v.pitch >= 0) return 'The gimbal looks at the horizon or above it.'
  const distances = Array.from({ length: REACH / STEP }, (_, i) => 10 + i * STEP)
  const points = distances.map((d) => newpos({ lat: v.lat, lng: v.lng }, v.pan + v.yaw, d))
  const ground = await heights(points)
  if (ground.some((h) => h === null)) return "The ground's height around the vehicle isn't known."
  // the sight line's height at a distance, less the ground's there; it meets the ground where that changes sign
  const over = (i: number) => v.altasl + Math.tan(v.pitch * DEG) * distances[i]! - ground[i]!
  const i = distances.findIndex((_, k) => over(k) <= 0)
  if (i < 0) return `The gimbal's line of sight doesn't meet the ground within ${REACH} m.`
  if (i === 0) return { ...points[0]!, alt: ground[0]! }
  const t = over(i - 1) / (over(i - 1) - over(i))
  return { ...newpos({ lat: v.lat, lng: v.lng }, v.pan + v.yaw, distances[i - 1]! + t * STEP), alt: ground[i - 1]! + t * (ground[i]! - ground[i - 1]!) }
}
