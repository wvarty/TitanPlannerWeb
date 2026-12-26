import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import boat from './vehicles/boat.png?url'
import heli from './vehicles/heli.png?url'
import plane from './vehicles/plane.png?url'
import quad from './vehicles/quad.png?url'
import rover from './vehicles/rover.png?url'
import single from './vehicles/single.png?url'
import sub from './vehicles/sub.png?url'
import tracker from './vehicles/tracker.png?url'

export type Line = 'heading' | 'bearing' | 'course' | 'target' | 'radius'
/** TP ExtLibs/Maps GMapMarker*.cs: each kind of vehicle's picture, in pixels, and the lines it has. */
// The sysid TP writes on a copter is red on red, and is left out: VehicleLayer writes it under each where there are several.
export interface VehicleMarker {
  image: string
  width: number
  height: number
  lines: readonly Line[]
  /** its orange line is where the autopilot steers, nav_bearing, and not the bearing of the waypoint: Common.cs getMAVMarker */
  steers?: boolean
  /** it stays upright, its heading shown by the line alone */
  upright?: boolean
}
const all = ['heading', 'bearing', 'course', 'target'] as const, some = ['heading', 'course', 'target'] as const
const markers = {
  plane: { image: plane, width: 70, height: 70, lines: [...all, 'radius'] },
  rover: { image: rover, width: 70, height: 70, lines: all },
  boat: { image: boat, width: 21, height: 59, lines: all },
  sub: { image: sub, width: 59, height: 59, lines: all },
  heli: { image: heli, width: 60, height: 60, lines: some, steers: true },
  single: { image: single, width: 59, height: 59, lines: some, steers: true },
  tracker: { image: tracker, width: 40, height: 40, lines: ['heading', 'target'], upright: true },
  quad: { image: quad, width: 70, height: 70, lines: some, steers: true },
} satisfies Record<string, VehicleMarker>

/** TP Common.cs getMAVMarker. A type it doesn't know is a green pin there; here it is drawn as a copter. */
export function vehicleMarker({ type, firmware }: Pick<VehicleInfo, 'type' | 'firmware'>): VehicleMarker {
  if (type === MAV_TYPE.FIXED_WING || (type >= MAV_TYPE.VTOL_TAILSITTER_DUOROTOR && type <= MAV_TYPE.VTOL_RESERVED5)) return markers.plane
  if (type === MAV_TYPE.GROUND_ROVER) return markers.rover
  if (type === MAV_TYPE.SURFACE_BOAT) return markers.boat
  if (type === MAV_TYPE.SUBMARINE) return markers.sub
  if (type === MAV_TYPE.HELICOPTER) return markers.heli
  if (firmware === 'ArduTracker' || type === MAV_TYPE.ANTENNA_TRACKER) return markers.tracker
  return type === MAV_TYPE.COAXIAL ? markers.single : markers.quad
}
/** A picture of the user's own replaces them all: TP GMapMarkerCustom. */
export const customMarker = (image: string): VehicleMarker => ({ image, width: 70, height: 70, lines: all })
