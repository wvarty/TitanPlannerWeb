/**
 * The vehicle's fence as a plan is checked against it: the ceiling, floor and circle from its parameters, the polygon
 * fence from the plan's fence items, and whether the fence is on. Offline only the polygon fence is known, and an unknown
 * state counts as on. TP Controls/TerrainProfile/MissionFence.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { distanceOf, type LatLng } from './geodesy.ts'
import type { MissionItem } from './item.ts'

/**
 * Whether it is on. 'disabled': an RC switch or a DO_FENCE_ENABLE can still turn it on; 'report only': on with
 * FENCE_ACTION 0; 'after takeoff' and 'when armed': off until then, by FENCE_AUTOENABLE.
 */
export type FenceState = 'enabled' | 'disabled' | 'report only' | 'after takeoff' | 'when armed'
export const FENCE_STATE_TEXT: Readonly<Record<FenceState, string>> = {
  enabled: 'on', 'after takeoff': 'on after takeoff', 'when armed': 'on when armed', 'report only': 'reports only', disabled: 'off',
}
/** How a point of the plan is outside the fence, as the map says it. */
export type FenceBreach = 'above the ceiling' | 'below the floor' | 'outside the circle' | 'outside the fence area' | 'inside an exclusion zone'

export interface FenceLimit {
  /** Meters above home */
  altitude: number
  /** FENCE_TYPE includes it (older Plane: it is set). Whether the fence is on is the state's. */
  used: boolean
}
/** The vehicle stays inside an inclusion and out of an exclusion. */
export type FenceArea = { inclusion: boolean } & ({ corners: LatLng[] } | { center: LatLng; radius: number })
export interface Fence {
  /** undefined when not connected, or the vehicle has no such parameter */
  ceiling?: FenceLimit | undefined
  floor?: FenceLimit | undefined
  /** FENCE_RADIUS in meters around home; 0 when the vehicle has none */
  radius?: number
  /** FENCE_TYPE has the circle */
  circleUsed?: boolean
  areas: FenceArea[]
  /** FENCE_TYPE has the polygon; left out where it isn't known, which counts as used */
  polygonUsed?: boolean
  /** FENCE_OPTIONS bit 1: inside any one inclusion is enough, instead of inside all of them */
  union?: boolean
  /** undefined when not connected */
  state?: FenceState | undefined
}

type Read = (param: string) => number | undefined
/** `reported`: the geofence bit of SYS_STATUS, undefined where the vehicle hasn't reported a fence. */
export function fenceFrom(param: Read, reported: boolean | undefined, areas: FenceArea[] = []): Fence {
  const type = param('FENCE_TYPE')
  const bits = Math.trunc(type ?? 0)
  // AC_Fence (Copter, and Plane since it moved to it) has FENCE_ALT_MAX with bit 0 and FENCE_ALT_MIN with bit 3. Older Plane
  // has FENCE_MAXALT and FENCE_MINALT, where 0 turns a limit off and both are off unless the maximum is above the minimum.
  const [max, min] = [param('FENCE_ALT_MAX'), param('FENCE_ALT_MIN')]
  const [oldMax, oldMin] = [param('FENCE_MAXALT'), param('FENCE_MINALT')]
  const old = max === undefined && min === undefined
  const ordered = (oldMax ?? 0) > (oldMin ?? 0)
  const limit = (altitude: number | undefined, used: boolean): FenceLimit | undefined => (altitude === undefined ? undefined : { altitude, used })
  const radius = param('FENCE_RADIUS')
  const fence: Fence = {
    ceiling: old ? limit(oldMax, oldMax !== 0 && ordered) : limit(max, (bits & 1) !== 0),
    floor: old ? limit(oldMin, oldMin !== 0 && ordered) : limit(min, (bits & 8) !== 0),
    radius: radius ?? 0, circleUsed: radius !== undefined && (bits & 2) !== 0,
    areas, polygonUsed: type === undefined || (bits & 4) !== 0, union: (Math.trunc(param('FENCE_OPTIONS') ?? 0) & 2) !== 0,
  }
  if (!isEmptyFence(fence)) fence.state = fenceState(param, reported)
  return fence
}
/** Whether there is nothing of a fence to draw or check. */
export const isEmptyFence = (f: Fence): boolean => !f.ceiling && !f.floor && !((f.radius ?? 0) > 0) && f.areas.length === 0

/**
 * A FENCE_ACTION that only reports a breach, or turns the fence off, decides first. Otherwise the vehicle's own report
 * follows FENCE_ENABLE, an RC switch, a DO_FENCE_ENABLE and auto-enable alike, so it decides when there is one;
 * FENCE_ENABLE stands in otherwise.
 */
export function fenceState(param: Read, reported: boolean | undefined): FenceState {
  const enable = param('FENCE_ENABLE')
  const action = param('FENCE_ACTION')
  const auto = Math.trunc(param('FENCE_AUTOENABLE') ?? 0)
  const autoEnable: FenceState = auto === 1 || auto === 2 ? 'after takeoff' : auto === 3 ? 'when armed' : 'disabled'
  // older Plane, without FENCE_ENABLE, turned the fence off with FENCE_ACTION 0 and only reported with 2
  if (enable === undefined && action === 0) return 'disabled'
  if (enable === undefined && action === 2) return 'report only'
  // AC_Fence's FENCE_ACTION 0 only reports a breach however the fence comes on, and SYS_STATUS then shows the fence off, so
  // only the parameters say whether it will be on
  if (action === 0) return enable !== 0 || autoEnable !== 'disabled' ? 'report only' : 'disabled'
  return (reported ?? enable !== 0) ? 'enabled' : autoEnable
}
/** The vehicle will hold to it on this flight: it is on, or turns itself on. */
export const isFenceActive = (f: Fence): boolean => f.state !== 'disabled' && f.state !== 'report only'
export const isLimitEnforced = (f: Fence, limit: FenceLimit | undefined): limit is FenceLimit => limit?.used === true && isFenceActive(f)
export const isCircleEnforced = (f: Fence): boolean => f.circleUsed === true && (f.radius ?? 0) > 0 && isFenceActive(f)

/**
 * The areas of the polygon fence among a plan's items, as ArduPilot loads them: a polygon's corners follow one another,
 * each with their count in param 1, and a circle has its radius there. Polygons of fewer than three corners and circles
 * without a radius are left out. Other items are skipped, so they don't split a polygon they sit in.
 */
export function fenceAreas(items: readonly MissionItem[]): FenceArea[] {
  const areas: FenceArea[] = []
  let polygon: { inclusion: boolean; corners: LatLng[]; count: number } | undefined
  for (const { command, p1, lat, lng } of items) {
    switch (command) {
      case MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION:
      case MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION: {
        const inclusion = command === MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION
        if (polygon?.inclusion !== inclusion || polygon.corners.length >= polygon.count) {
          const corners: LatLng[] = []
          polygon = { inclusion, corners, count: Math.trunc(p1) }
          areas.push({ inclusion, corners })
        }
        polygon.corners.push({ lat, lng })
        break
      }
      case MAV_CMD.FENCE_CIRCLE_INCLUSION:
      case MAV_CMD.FENCE_CIRCLE_EXCLUSION:
        polygon = undefined
        if (p1 > 0) areas.push({ inclusion: command === MAV_CMD.FENCE_CIRCLE_INCLUSION, center: { lat, lng }, radius: p1 })
        break
      case MAV_CMD.FENCE_RETURN_POINT:
      case MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION:
        polygon = undefined
    }
  }
  return areas.filter((a) => !('corners' in a) || a.corners.length >= 3)
}

export function areaContains(area: FenceArea, { lat, lng }: LatLng): boolean {
  if (!('corners' in area)) return distanceOf(area.center, { lat, lng }) <= area.radius
  // a ray from the point crosses the edges an odd number of times when it is inside
  let inside = false
  area.corners.forEach((a, i) => {
    const b = area.corners.at(i - 1)!
    if (a.lat > lat !== b.lat > lat && lng < ((b.lng - a.lng) * (lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside
  })
  return inside
}

export interface FencePoint extends LatLng {
  /** Above sea level, as the ceiling and the floor here are */
  altitude: number
  onGround: boolean
}
/**
 * How a point is outside the fence the vehicle will hold to, as ArduPilot checks it; the floor only once the route has been
 * above it, which is when it counts.
 */
export function checkFence(f: Fence, p: FencePoint, floorArmed: boolean, ceiling: number, floor: number, home: LatLng | undefined): FenceBreach[] {
  const out: FenceBreach[] = []
  if (isLimitEnforced(f, f.ceiling) && !p.onGround && p.altitude > ceiling) out.push('above the ceiling')
  if (isLimitEnforced(f, f.floor) && floorArmed && !p.onGround && p.altitude < floor) out.push('below the floor')
  if (isCircleEnforced(f) && home && distanceOf(home, p) > f.radius!) out.push('outside the circle')
  if (f.polygonUsed !== false && isFenceActive(f)) {
    const inclusions = f.areas.filter((a) => a.inclusion)
    const outside = inclusions.filter((a) => !areaContains(a, p)).length
    if (f.union ? outside > 0 && outside === inclusions.length : outside > 0) out.push('outside the fence area')
    if (f.areas.some((a) => !a.inclusion && areaContains(a, p))) out.push('inside an exclusion zone')
  }
  return out
}
