/**
 * A fixed wing autoland sequence: a loiter to the hold altitude past the far end of the landing box, a downwind leg to the
 * right of the final approach line that starts where the loiter touches it, a flat base leg, and a final approach that
 * crosses the box's near short end and lands in its middle. A third of the descent to the start of the landing zone is
 * flown on downwind; the rest from the end of the base leg at the pre-approach angle, which sets how far out that is.
 *
 * It is plain mission rows: `findAutolands` recognizes it again in a mission, from its commands and its geometry, so it
 * survives saving, loading, undo and the way to the vehicle and back. TP Utilities/AutolandPattern.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { formatFixed } from './dotnet.ts'
import { bearing, DEG, distanceOf, type LatLng, type LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { newItem } from './items.ts'

/** Meters, degrees and seconds. */
export interface AutolandParams {
  /** The direction of travel on final, towards and past LAND */
  heading: number
  /** Of the loiter and the start of downwind */
  holdAlt: number
  /** The slope from the end of the base leg down to the start of the landing zone */
  preApproach: number
  /** The slope from there, the box's near short end, down to LAND */
  finalApproach: number
  loiterTime: number
  /** How far the downwind leg runs to the right of the final approach line */
  downwindOffset: number
  /** Along the runway: LAND is in its middle */
  boxLength: number
  /** Across the runway. Only drawn: no row carries it. */
  boxWidth: number
  /** What the loiter is placed with: the vehicle's WP_LOITER_RAD */
  loiterRadius: number
  /**
   * Writes the radius into the loiter's rows, so clockwise, instead of 0. Needed when the vehicle's own is negative, which
   * would loiter counterclockwise and miss the tangent onto downwind.
   */
  clockwiseRadius: boolean
  landAlt: number
  /** Of every row */
  frame: number
}
export const AUTOLAND_DEFAULTS: AutolandParams = {
  heading: 0, holdAlt: 50, preApproach: 4.5, finalApproach: 3, loiterTime: 60, downwindOffset: 170, boxLength: 175, boxWidth: 25, loiterRadius: 60,
  clockwiseRadius: false, landAlt: 0, frame: 3,
}
export const DEFAULT_OBSTACLE_HEIGHT = 25
/** How far above the obstacle height the base leg is flown. */
export const OBSTACLE_MARGIN = 10
const DOWNWIND_SHARE = 1 / 3
const MIN_BOX_LENGTH = 40
const MIN_BOX_WIDTH = 5
const MIN_ANGLE = 0.5
const MAX_ANGLE = 30
/** The least height of the hold above the start of the landing zone. */
const MIN_DESCENT = 1
const STEEP_PRE_APPROACH = 6
const STEEP_FINAL_APPROACH = 3
/** How far a row may sit from where the sequence puts it and still be recognized. */
const MATCH_DISTANCE = 1.5
const MATCH_ALT = 0.5
const MATCH_PARAM = 0.01

const COMMANDS = [MAV_CMD.DO_LAND_START, MAV_CMD.LOITER_TO_ALT, MAV_CMD.LOITER_TIME, MAV_CMD.WAYPOINT, MAV_CMD.WAYPOINT, MAV_CMD.WAYPOINT, MAV_CMD.WAYPOINT, MAV_CMD.LAND] as const
/** Its rows, from DO_LAND_START. */
export const AUTOLAND_ROW = { LAND_START: 0, LOITER_TO_ALT: 1, LOITER_TIME: 2, DOWNWIND_START: 3, DOWNWIND_END: 4, BASE_END: 5, ZONE_START: 6, LAND: 7 } as const
const ROWS = COMMANDS.length

export interface AutolandLayout {
  /** The inputs after clamping: the rows were made from exactly these. */
  params: AutolandParams
  land: LatLngAlt
  /** Eight, in AUTOLAND_ROW's order */
  rows: MissionItem[]
  /** At the start of the landing zone */
  zoneAlt: number
  baseAlt: number
  /** How far before LAND the base leg crosses the extended centerline */
  baseDistance: number
  /** What the base leg clears by OBSTACLE_MARGIN */
  obstacleHeight: number
  loiterCenter: LatLngAlt
  downwindStart: LatLngAlt
  downwindMiddle: LatLngAlt
  downwindEnd: LatLngAlt
  baseMiddle: LatLngAlt
  baseEnd: LatLngAlt
  zoneStart: LatLngAlt
  /** Three points down the pre-approach, each at the altitude the descent passes it. Only drawn. */
  approachPoints: LatLngAlt[]
  /** The landing box: near left, near right, far right, far left; near is the approach end */
  box: LatLngAlt[]
  /** The middle of its far end */
  boxEnd: LatLngAlt
  /** Why an input was changed to make the sequence */
  warnings: string[]
  /** Angles worth a second look, which nothing was changed for */
  advisories: string[]
  preApproachSteep: boolean
  finalApproachSteep: boolean
}

// ---- a flat frame about LAND, the same both ways, so a sequence read back and laid out again lands on itself ----

const EARTH = 6378137
/** Meters along a heading from a point, and to the right of it. */
export function toLocal(origin: LatLng, heading: number, p: LatLng): { along: number; right: number } {
  const north = (p.lat - origin.lat) * DEG * EARTH
  const east = (p.lng - origin.lng) * DEG * EARTH * Math.cos(origin.lat * DEG)
  const h = heading * DEG
  return { along: north * Math.cos(h) + east * Math.sin(h), right: -north * Math.sin(h) + east * Math.cos(h) }
}
export function fromLocal(origin: LatLng, heading: number, along: number, right: number, alt = 0): LatLngAlt {
  const h = heading * DEG
  const north = along * Math.cos(h) - right * Math.sin(h)
  const east = along * Math.sin(h) + right * Math.cos(h)
  return { lat: origin.lat + north / EARTH / DEG, lng: origin.lng + east / (EARTH * Math.cos(origin.lat * DEG)) / DEG, alt }
}
const wrap360 = (deg: number): number => ((deg % 360) + 360) % 360
/** To the 0.1 degrees the panel shows: an angle read back from the rows carries a little rounding. */
const isSteep = (angle: number, limit: number): boolean => Math.round(angle * 10) / 10 > limit

/**
 * The hold altitude that puts the base leg OBSTACLE_MARGIN above obstacles of this height, with a third of the descent
 * flown on downwind as always.
 */
export function holdForObstacle(params: Partial<AutolandParams>, obstacle: number): number {
  const p = { ...AUTOLAND_DEFAULTS, ...params }
  const angle = Math.min(MAX_ANGLE, Math.max(MIN_ANGLE, p.finalApproach))
  const zone = p.landAlt + (Math.max(MIN_BOX_LENGTH, p.boxLength) / 2) * Math.tan(angle * DEG)
  return (Math.max(0, obstacle) + OBSTACLE_MARGIN + p.landAlt - zone * DOWNWIND_SHARE) / (1 - DOWNWIND_SHARE)
}

/** Lays the sequence out about LAND. Inputs out of range are clamped, and the layout says which. */
export function layOutAutoland(land: LatLng, params: Partial<AutolandParams>): AutolandLayout {
  const p = { ...AUTOLAND_DEFAULTS, ...params }
  const warnings: string[] = []
  const advisories: string[] = []
  const angle = (deg: number, name: string): number => {
    if (deg >= MIN_ANGLE && deg <= MAX_ANGLE) return deg
    const clamped = deg > MAX_ANGLE ? MAX_ANGLE : MIN_ANGLE
    warnings.push(`${name} limited to ${clamped} deg`)
    return clamped
  }
  // the comparisons are this way round for an input that isn't a number
  p.heading = wrap360(p.heading)
  if (!(p.loiterRadius > 0)) p.loiterRadius = AUTOLAND_DEFAULTS.loiterRadius
  if (!(p.boxLength >= MIN_BOX_LENGTH)) {
    p.boxLength = MIN_BOX_LENGTH
    warnings.push(`Box length raised to ${MIN_BOX_LENGTH} m`)
  }
  if (!(p.boxWidth >= MIN_BOX_WIDTH)) {
    p.boxWidth = MIN_BOX_WIDTH
    warnings.push(`Box width raised to ${MIN_BOX_WIDTH} m`)
  }
  p.preApproach = angle(p.preApproach, 'Pre-approach angle')
  p.finalApproach = angle(p.finalApproach, 'Final approach angle')
  if (!(p.loiterTime >= 0)) p.loiterTime = 0
  if (!(p.downwindOffset >= p.loiterRadius)) {
    p.downwindOffset = p.loiterRadius
    warnings.push(`Downwind offset raised to the loiter radius (${formatFixed(p.loiterRadius, 0)} m)`)
  }
  const half = p.boxLength / 2
  const zoneAlt = p.landAlt + half * Math.tan(p.finalApproach * DEG)
  if (!(p.holdAlt >= zoneAlt + MIN_DESCENT)) {
    p.holdAlt = Math.ceil(zoneAlt + MIN_DESCENT)
    warnings.push(`Hold altitude raised to ${formatFixed(p.holdAlt, 0)} m, above the landing zone start`)
  }
  const baseAlt = p.holdAlt - (p.holdAlt - zoneAlt) * DOWNWIND_SHARE
  const baseDistance = half + (baseAlt - zoneAlt) / Math.tan(p.preApproach * DEG)
  const preApproachSteep = isSteep(p.preApproach, STEEP_PRE_APPROACH)
  const finalApproachSteep = isSteep(p.finalApproach, STEEP_FINAL_APPROACH)
  if (preApproachSteep) advisories.push(`Pre-approach angle is steeper than ${STEEP_PRE_APPROACH} deg (${formatFixed(p.preApproach, 1)} deg)`)
  if (finalApproachSteep) advisories.push(`Final approach angle is steeper than ${STEEP_FINAL_APPROACH} deg (${formatFixed(p.finalApproach, 1)} deg)`)

  const at = (along: number, right: number, alt: number) => fromLocal(land, p.heading, along, right, alt)
  const d = p.downwindOffset
  const w = p.boxWidth / 2
  const points = {
    loiterCenter: at(half, d - p.loiterRadius, p.holdAlt), downwindStart: at(half, d, p.holdAlt),
    downwindMiddle: at((half - baseDistance) / 2, d, (p.holdAlt + baseAlt) / 2), downwindEnd: at(-baseDistance, d, baseAlt),
    baseMiddle: at(-baseDistance, d / 2, baseAlt), baseEnd: at(-baseDistance, 0, baseAlt), zoneStart: at(-half, 0, zoneAlt),
  }
  const landing = { lat: land.lat, lng: land.lng, alt: p.landAlt }
  const radius = p.clockwiseRadius ? p.loiterRadius : 0
  const row = (command: number, p0: LatLngAlt, values: Partial<MissionItem> = {}) =>
    newItem(command, { frame: p.frame, lat: p0.lat, lng: p0.lng, alt: Number(p0.alt.toFixed(2)), ...values })
  return {
    params: p, land: landing, zoneAlt, baseAlt, baseDistance, obstacleHeight: baseAlt - p.landAlt - OBSTACLE_MARGIN, ...points,
    rows: [
      row(MAV_CMD.DO_LAND_START, points.loiterCenter),
      row(MAV_CMD.LOITER_TO_ALT, points.loiterCenter, { p1: 1, p2: radius }),
      row(MAV_CMD.LOITER_TIME, points.loiterCenter, { p1: p.loiterTime, p2: 1, p3: radius }),
      ...[points.downwindStart, points.downwindEnd, points.baseEnd, points.zoneStart].map((q) => row(MAV_CMD.WAYPOINT, q)),
      row(MAV_CMD.LAND, landing),
    ],
    approachPoints: [0.25, 0.5, 0.75].map((f) => at(-baseDistance + (baseDistance - half) * f, 0, baseAlt + (zoneAlt - baseAlt) * f)),
    box: [at(-half, -w, p.landAlt), at(-half, w, p.landAlt), at(half, w, p.landAlt), at(half, -w, p.landAlt)],
    boxEnd: at(half, 0, p.landAlt),
    warnings, advisories, preApproachSteep, finalApproachSteep,
  }
}

/**
 * A point beside one of the layout's, outside the circuit: to the left of the final approach line, or before the base leg.
 * The map puts a point's tag on that side.
 */
export function outsideCircuit({ land, params }: AutolandLayout, p: LatLngAlt, beforeBase: boolean, meters = 50): LatLngAlt {
  const { along, right } = toLocal(land, params.heading, p)
  return beforeBase ? fromLocal(land, params.heading, along - meters, right, p.alt) : fromLocal(land, params.heading, along, right - meters, p.alt)
}
export function isInBox({ land, params }: AutolandLayout, p: LatLng): boolean {
  const { along, right } = toLocal(land, params.heading, p)
  return Math.abs(along) <= params.boxLength / 2 && Math.abs(right) <= params.boxWidth / 2
}

// ---- finding them ----

/**
 * The sequence that starts at a row, undefined when those rows aren't one: the commands must be the sequence's, and the
 * rows must sit where the inputs read from them would put them, so a sequence edited by hand is left as plain rows.
 */
export function recognizeAutoland(items: readonly MissionItem[], start: number, boxWidth = AUTOLAND_DEFAULTS.boxWidth): AutolandLayout | undefined {
  const rows = items.slice(start, start + ROWS)
  if (start < 0 || rows.length < ROWS || rows.some((r, i) => r.command !== COMMANDS[i] || r.frame !== rows[0]!.frame)) return undefined
  const row = (name: keyof typeof AUTOLAND_ROW): MissionItem => rows[AUTOLAND_ROW[name]]!
  const land = row('LAND')
  const zone = row('ZONE_START')
  const loiter = row('LOITER_TO_ALT')

  // the landing heading runs from the start of the landing zone to LAND
  const { along: north, right: east } = toLocal(land, 0, zone)
  const half = Math.hypot(north, east)
  if (half < MIN_BOX_LENGTH / 2 - MATCH_DISTANCE) return undefined
  const heading = wrap360(Math.atan2(-east, -north) / DEG)
  const offset = toLocal(land, heading, row('DOWNWIND_START')).right
  const radius = offset - toLocal(land, heading, loiter).right
  const baseDistance = -toLocal(land, heading, row('BASE_END')).along
  const zoneHeight = zone.alt - land.alt
  const descent = loiter.alt - zone.alt
  if (!(zoneHeight > 0) || !(radius > 0) || !(baseDistance > half) || !(descent > 0)) return undefined

  const layout = layOutAutoland(land, {
    heading, holdAlt: loiter.alt, finalApproach: Math.atan(zoneHeight / half) / DEG, preApproach: Math.atan((descent * (1 - DOWNWIND_SHARE)) / (baseDistance - half)) / DEG,
    loiterTime: row('LOITER_TIME').p1, downwindOffset: offset, boxLength: half * 2, boxWidth: boxWidth > 0 ? boxWidth : AUTOLAND_DEFAULTS.boxWidth, loiterRadius: radius,
    clockwiseRadius: loiter.p2 > 0, landAlt: land.alt, frame: land.frame,
  })
  return layout.warnings.length === 0 && layout.rows.every((r, i) => matches(r, rows[i]!)) ? layout : undefined
}
function matches(expected: MissionItem, actual: MissionItem): boolean {
  // the loiter rows' radius is read back from where the loiter is, so it has the distance's tolerance
  const isLoiter = expected.command === MAV_CMD.LOITER_TO_ALT || expected.command === MAV_CMD.LOITER_TIME
  // ArduPlane doesn't keep whether a loiter waits for its heading, has a timed one's radius as its direction alone, and gives
  // LAND a direction: AP_Mission.cpp mission_cmd_to_mavlink_int. TP no longer knows a sequence it has read back.
  const kept: Partial<Record<keyof MissionItem, number>> = expected.command === MAV_CMD.LOITER_TO_ALT ? { p1: 0 } : expected.command === MAV_CMD.LOITER_TIME ? { p2: 0, p3: 1 } : expected.command === MAV_CMD.LAND ? { p4: 1 } : {}
  const near = (key: keyof MissionItem, within: number) => !(Math.abs(expected[key] - actual[key]) > within) || actual[key] === kept[key]
  const { along, right } = toLocal(expected, 0, actual)
  return near('p1', MATCH_PARAM) && near('p4', MATCH_PARAM) && near('p2', isLoiter ? MATCH_DISTANCE : MATCH_PARAM) && near('p3', isLoiter ? MATCH_DISTANCE : MATCH_PARAM)
    && near('alt', MATCH_ALT) && Math.hypot(along, right) <= MATCH_DISTANCE
}

/**
 * What tells a sequence that was turned into plain waypoints: where its DO_LAND_START and its LAND are. Kept in TP's
 * setting autoland_converted, joined by semicolons.
 */
export function autolandFingerprint(items: readonly MissionItem[], start: number): string {
  const at = (item: MissionItem | undefined) => (item ? `${item.lat.toFixed(8)},${item.lng.toFixed(8)}` : '')
  return start < 0 || start + ROWS > items.length ? '' : `${at(items[start])}|${at(items[start + AUTOLAND_ROW.LAND])}`
}
/** To about 20 cm: more than a file's or the vehicle's rounding, less than any real move. */
export function sameFingerprint(a: string, b: string): boolean {
  const parse = (s: string) => s.split(/[,|]/).map((n) => (n.trim() ? Number(n) : NaN))
  const [x, y] = [parse(a), parse(b)]
  return x.length === 4 && y.length === 4 && x.every((v, i) => Math.abs(v - y[i]!) <= 2e-6)
}

/**
 * Every autoland sequence in a mission, by the index of its DO_LAND_START. `boxWidth`: what to draw one's box with, by its
 * LAND. Those whose fingerprint is among `converted` were turned into plain waypoints and are left so.
 */
export function findAutolands(items: readonly MissionItem[], { boxWidth, converted = [] }: { boxWidth?: (land: LatLng) => number | undefined; converted?: readonly string[] } = {}): { start: number; layout: AutolandLayout }[] {
  const found: { start: number; layout: AutolandLayout }[] = []
  for (let i = 0; i + ROWS <= items.length; i++) {
    const land = items[i + AUTOLAND_ROW.LAND]!
    if (items[i]!.command !== MAV_CMD.DO_LAND_START || land.command !== MAV_CMD.LAND) continue
    const fingerprint = autolandFingerprint(items, i)
    if (converted.some((f) => sameFingerprint(f, fingerprint))) continue
    const layout = recognizeAutoland(items, i, boxWidth?.(land))
    if (!layout) continue
    found.push({ start: i, layout })
    i += ROWS - 1
  }
  return found
}

// ---- changing one ----

/**
 * What the map can drag: 'move', LAND, the whole sequence; 'rotate', the end of the base leg, and 'turn', past the box's
 * far end, about LAND; 'corner', the box's length and width; 'offset', the middle of downwind.
 */
export type AutolandHandle = 'move' | 'rotate' | 'turn' | 'corner' | 'offset'
/** The handle a row of the sequence is on the map. */
export const handleOfRow = (row: number): AutolandHandle | undefined => (row === AUTOLAND_ROW.LAND ? 'move' : row === AUTOLAND_ROW.BASE_END ? 'rotate' : undefined)
/** The inputs and LAND after dragging a handle to a point, for layOutAutoland. */
export function dragAutoland({ land, params }: AutolandLayout, handle: AutolandHandle, to: LatLng): { land: LatLngAlt; params: AutolandParams } {
  const { along, right } = toLocal(land, params.heading, to)
  const { along: north, right: east } = toLocal(land, 0, to)
  // too close to LAND there is no direction
  const towards = Math.hypot(north, east) > 1 ? wrap360(Math.atan2(east, north) / DEG) : undefined
  switch (handle) {
    case 'move': return { land: { lat: to.lat, lng: to.lng, alt: land.alt }, params }
    case 'rotate': return { land, params: { ...params, heading: towards === undefined ? params.heading : wrap360(towards + 180) } }
    case 'turn': return { land, params: { ...params, heading: towards ?? params.heading } }
    case 'corner': return { land, params: { ...params, boxLength: Math.max(MIN_BOX_LENGTH, Math.abs(along) * 2), boxWidth: Math.max(MIN_BOX_WIDTH, Math.abs(right) * 2) } }
    case 'offset': return { land, params: { ...params, downwindOffset: Math.max(params.loiterRadius, right) } }
  }
}

/** The landing heading a new one is given: along the takeoff, from home to the first mission point at least 30 m from it, else north. */
export function takeoffHeading(home: LatLngAlt | undefined, items: readonly MissionItem[]): number {
  if (!home || (home.lat === 0 && home.lng === 0)) return 0
  const first = items.find((i) => (i.lat !== 0 || i.lng !== 0) && distanceOf(home, i) >= 30)
  return first ? bearing(home, first) : 0
}
/**
 * What the loiter is placed with: the vehicle's WP_LOITER_RAD, else the PLAN screen's loiter radius. TP
 * FlightPlanner.Autoland.cs AutolandLoiterRadius.
 */
export function autolandRadius(wpLoiterRad: number | undefined, planRadius?: number): Pick<AutolandParams, 'loiterRadius' | 'clockwiseRadius'> {
  return wpLoiterRad ? { loiterRadius: Math.abs(wpLoiterRad), clockwiseRadius: wpLoiterRad < 0 } : { loiterRadius: planRadius ?? AUTOLAND_DEFAULTS.loiterRadius, clockwiseRadius: false }
}
