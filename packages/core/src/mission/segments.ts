/**
 * The lines, curves and circles a mission is drawn as: what the vehicle flies, not just lines from one waypoint to the
 * next. TP ExtLibs/Utilities/Mission/MissionSegmentizer.cs and ExtLibs/Utilities/Spline3.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import { endsOnGround, hasLocation, isLand, isLeftOnTangent, isTakeoff, locationOf, orbitOf, stopsForSpline, takeoffLocations, type MissionEdge, type MissionGraph, type MissionNode } from './flight.ts'
import { bearing, DEG, distance, newpos, type LatLngAlt } from './geodesy.ts'

/** What a segment is in the mission; more than one can hold. */
export const SEGMENT = {
  /** A jump, or a curve whose shape depends on one, or the part of a circle that is only flown when it goes round again */
  ALTERNATE: 1,
  /** To a command this has no way to draw: a straight line */
  UNKNOWN: 2,
  FROM_TAKEOFF: 4,
  /** From where a bookmark is to the point it marks: not flown */
  FROM_BOOKMARK: 8,
  RETURN_PATH: 16,
  LAND_SEQUENCE: 32,
} as const
export type SegmentKind = 'straight' | 'spline' | 'loiter' | 'arc'
export interface Segment {
  kind: SegmentKind
  /** SEGMENT's, or'd */
  flags: number
  /** undefined for a bookmark's */
  start: MissionNode | undefined
  /** undefined for a loiter's circle */
  end: MissionNode | undefined
  path: LatLngAlt[]
  /** Along the path, for the mark that adds a waypoint there */
  midpoint: LatLngAlt | undefined
}

interface Circle {
  node: MissionNode
  center: LatLngAlt
  entry: number | undefined
  exit: number | undefined
  radius: number
  clockwise: boolean
  flags: number
}

/** `loiterRadius`: for loiters without one of their own, in meters. */
export function missionSegments(graph: MissionGraph, vehicle: VehicleClass, loiterRadius: number): Segment[] {
  const segments: Segment[] = []
  const landing = new Set<MissionEdge>()
  const returning = new Set<MissionEdge>()
  for (const { item, target } of graph.bookmarks) {
    if (!target) continue
    if (item.command === MAV_CMD.DO_LAND_START) collectEdges(target, landing)
    if (item.command === MAV_CMD.DO_RETURN_PATH_START) collectEdges(target, returning)
    if (hasLocation(item) && hasLocation(target.item))
      segments.push({
        kind: 'straight', flags: SEGMENT.FROM_BOOKMARK | SEGMENT.ALTERNATE, start: undefined, end: target, midpoint: undefined,
        path: [at(item), at(target.item)],
      })
  }

  const circles = new Map<MissionNode, Circle>()
  const circleAt = (node: MissionNode): Circle | undefined => {
    const known = circles.get(node)
    if (known) return known
    const radius = orbitOf(node.item, vehicle, loiterRadius)
    if (radius === undefined) return undefined
    const circle = { node, center: at(node.item), radius: Math.abs(radius), clockwise: radius >= 0, entry: undefined, exit: undefined, flags: 0 }
    circles.set(node, circle)
    return circle
  }

  // The line or curve along an edge, from its start or where it takes off from. `again`: one of the other places a takeoff
  // is jumped back to from.
  const addEdge = (edge: MissionEdge, takeoffFrom?: LatLngAlt, again = false) => {
    const a = edge.from
    const b = edge.to
    let to = locationOf(b, graph.home)
    if (!to) return
    let from = takeoffFrom ?? at(a.item)
    // only the mission's own order says how a loiter is entered and left, unless jumps are all there is
    const primary = edge.repeat === undefined && !again

    const leaving = circleAt(a)
    const entering = circleAt(b)
    if (leaving) {
      if (entering && isSameCircle(leaving, entering)) {
        // on round it, and entered and left by the ways into and out of both
        if (primary) circles.set(b, leaving)
        return
      }
      const exit = exitBearing(a, to, leaving, vehicle)
      if (primary || leaving.exit === undefined) leaving.exit = exit
      from = newpos(leaving.center, exit, leaving.radius)
    }
    if (entering) {
      const entry = distance(entering.center, from) > 1e-6 ? bearing(entering.center, from) : 0
      if (primary || entering.entry === undefined) entering.entry = entry
      to = newpos(entering.center, entry, entering.radius)
    }

    const kind = kindInto(b)
    // one of the two at most. A loiter is part of the same sequence, but not of a takeoff or an unknown command next to it
    const sequence = landing.has(edge) ? SEGMENT.LAND_SEQUENCE : returning.has(edge) ? SEGMENT.RETURN_PATH : 0
    if (leaving) leaving.flags |= sequence
    if (entering) entering.flags |= sequence
    const flags = sequence | (kind ? 0 : SEGMENT.UNKNOWN) | (primary ? 0 : SEGMENT.ALTERNATE) | (isTakeoff(a.item.command) ? SEGMENT.FROM_TAKEOFF : 0)

    if (kind === 'spline') segments.push(...splines(graph, edge, flags, from))
    else if (kind === 'arc') segments.push(arc(edge, flags, from, to))
    // nothing to draw where it doesn't go anywhere
    else if (distance(from, to) > 0.01) segments.push(straight(edge, flags, from, to))
  }

  for (const edge of graph.edges) {
    // a takeoff, or a landing without a position, is where the vehicle already is
    if (!hasLocation(edge.to.item) && (isTakeoff(edge.to.item.command) || isLand(edge.to.item.command))) continue
    if (isTakeoff(edge.from.item.command)) takeoffLocations(edge.from, graph.home).forEach((p, i) => addEdge(edge, p, i > 0))
    else if (hasLocation(edge.from.item)) addEdge(edge)
  }
  // the ones nothing leads to or from too
  for (const node of graph.nodes) circleAt(node)
  for (const circle of new Set(circles.values())) segments.push(...circleSegments(circle))
  return segments
}

const at = ({ lat, lng, alt }: LatLngAlt): LatLngAlt => ({ lat, lng, alt })
const isSameCircle = (a: Circle, b: Circle): boolean =>
  a === b || (a.radius === b.radius && a.clockwise === b.clockwise && distance(a.center, b.center) < 0.01 * a.radius)

// undefined for a command this doesn't know
function kindInto(node: MissionNode): SegmentKind | undefined {
  switch (node.item.command) {
    case MAV_CMD.SPLINE_WAYPOINT: return 'spline'
    case MAV_CMD.ARC_WAYPOINT: return 'arc'
    case MAV_CMD.WAYPOINT:
    case MAV_CMD.LOITER_UNLIM:
    case MAV_CMD.LOITER_TURNS:
    case MAV_CMD.LOITER_TIME:
    case MAV_CMD.LOITER_TO_ALT:
    case MAV_CMD.RETURN_TO_LAUNCH:
    case MAV_CMD.LAND:
    case MAV_CMD.LAND_LOCAL:
    case MAV_CMD.VTOL_LAND:
    case MAV_CMD.PAYLOAD_PLACE: return 'straight'
    default: return undefined
  }
}

/** The edges that can be reached from a node, up to where the vehicle is down. */
function collectEdges(from: MissionNode, edges: Set<MissionEdge>): void {
  const queue = [from]
  const visited = new Set(queue)
  for (let node = queue.shift(); node; node = queue.shift())
    for (const edge of node.outgoing) {
      edges.add(edge)
      if (endsOnGround(edge.to.item.command) || visited.has(edge.to)) continue
      visited.add(edge.to)
      queue.push(edge.to)
    }
}

function straight({ from: start, to: end }: MissionEdge, flags: number, from: LatLngAlt, to: LatLngAlt): Segment {
  const meters = distance(from, to)
  return { kind: 'straight', flags, start, end, path: [from, to], midpoint: meters > 1e-6 ? newpos(from, bearing(from, to), meters / 2) : from }
}

const SAMPLES_PER_TURN = 40
function arc(edge: MissionEdge, flags: number, from: LatLngAlt, to: LatLngAlt): Segment {
  // kept in whole degrees
  const degrees = Math.trunc(edge.to.item.p1)
  const half = (degrees * Math.PI) / 360

  // on flat ground around the start, east and north in meters, so that it ends at its waypoint however wide the circle:
  // half the chord each way from its middle
  const perDegree = 6371000 * DEG
  const perLng = perDegree * Math.max(1e-6, Math.cos(from.lat * DEG))
  const east = ((to.lng - from.lng) * perLng) / 2
  const north = ((to.lat - from.lat) * perDegree) / 2

  // Straight within a degree of whole turns, where the radius has no bounds, as in ArduPilot's SCurve, which also flies an
  // arc between two waypoints at the same place as nothing. An angle that isn't a number fails the comparison too.
  if (!(Math.abs(Math.sin(half)) >= Math.sin(0.5 * DEG) - 1e-12) || east * east + north * north < 1e-4) return straight(edge, flags, from, to)

  // The center, off the chord's middle as a share of half of it: above 0 is right of it. The tangent has all four cases:
  // either way round, under and over 180 degrees.
  const offset = 1 / Math.tan(half)
  const centerEast = east + north * offset
  const centerNorth = north - east * offset

  // ArduPilot goes round more than once, 540 being a circle and a half. No more than two turns are drawn, and not one, so
  // the midpoint isn't on top of an end.
  let sweep = Math.abs(degrees)
  if (sweep > 720) sweep -= Math.ceil((sweep - 720) / 360) * 360
  const samples = Math.max(2, Math.trunc((SAMPLES_PER_TURN * sweep) / 360) + 2)
  // the start, turned clockwise about the center
  const point = (t: number): LatLngAlt => {
    const a = Math.sign(degrees) * sweep * DEG * t
    const e = centerEast - centerEast * Math.cos(a) - centerNorth * Math.sin(a)
    const n = centerNorth + centerEast * Math.sin(a) - centerNorth * Math.cos(a)
    return { lat: from.lat + n / perDegree, lng: from.lng + e / perLng, alt: from.alt }
  }
  return { kind: 'arc', flags, start: edge.from, end: edge.to, path: sample(samples, point), midpoint: point(0.5) }
}
const sample = (n: number, point: (t: number) => LatLngAlt): LatLngAlt[] => Array.from({ length: n + 1 }, (_, i) => point(i / n))

// ---- circles ----

// The way round from the entry to the exit, and the rest of it. All of it is the way where they are at the same place, or
// where one of them isn't known: a loiter goes all the way round at least once.
function circleSegments(c: Circle): Segment[] {
  const entry = c.entry ?? c.exit ?? 0
  const exit = c.exit ?? entry
  const turn = c.clockwise ? exit - entry : entry - exit
  const sweep = ((turn % 360) + 360) % 360
  const part = (from: number, degrees: number, flags: number): Segment => {
    const point = (t: number) => newpos(c.center, from + (c.clockwise ? 1 : -1) * degrees * t, c.radius)
    return { kind: 'loiter', flags, start: c.node, end: undefined, path: sample(Math.trunc((SAMPLES_PER_TURN * degrees) / 360) + 2, point), midpoint: point(0.5) }
  }
  if (sweep < 1 || sweep > 359) return [part(entry, 360, c.flags)]
  return [part(entry, sweep, c.flags), part(exit, 360 - sweep, c.flags | SEGMENT.ALTERNATE)]
}

function exitBearing(node: MissionNode, to: LatLngAlt, c: Circle, vehicle: VehicleClass): number {
  // copters and rovers go round a number of times from where they came to the circle, and leave from there
  if (vehicle !== 'Plane' && c.entry !== undefined) {
    const turned = (Math.max(0, node.item.p1) % 1) * 360
    return c.entry + (c.clockwise ? turned : -turned)
  }
  const meters = distance(c.center, to)
  // to the center itself there is no bearing, and it has to leave somewhere
  const towards = meters > 1e-6 ? bearing(c.center, to) : 0
  if (vehicle !== 'Plane') return towards
  let change = 0
  // inside the circle there is no tangent: https://github.com/ArduPilot/ardupilot/pull/26102
  if (meters < c.radius) change = (2 * Math.asin((c.radius - meters) / c.radius / 2)) / DEG
  // the center, the next point and the exit make a right triangle, with the right angle at the exit
  else if (isLeftOnTangent(node.item)) change = Math.acos(c.radius / meters) / DEG
  return towards + (c.clockwise ? -change : change)
}

// ---- splines ----

/** How a spline starts or ends: with a stop, in line with a straight leg next to it, or on a curve through both. */
export type SplineEnd = { type: 'stop' } | { type: 'straight' | 'spline'; neighbor: LatLngAlt }
type Vector = readonly [north: number, east: number, up: number]
const combine = (...terms: [number, Vector][]): Vector => [0, 1, 2].map((i) => terms.reduce((sum, [k, v]) => sum + k * v[i]!, 0)) as unknown as Vector

/** ArduPilot's SplineCurve from one waypoint to the next: the point a share of the way along, as it counts them. */
export function splineCurve(from: LatLngAlt, to: LatLngAlt, start: SplineEnd, end: SplineEnd): (t: number) => LatLngAlt {
  const perDegree = 1e7 * 0.01113195
  const perLng = perDegree * Math.cos(from.lat * DEG)
  const local = (p: LatLngAlt): Vector => [(p.lat - from.lat) * perDegree, (p.lng - from.lng) * perLng, p.alt - from.alt]
  const span = local(to)
  let a = start.type === 'stop' ? combine([0.1, span]) : start.type === 'straight' ? combine([-1, local(start.neighbor)]) : combine([1, span], [-1, local(start.neighbor)])
  let b = end.type === 'stop' ? combine([0.1, span]) : end.type === 'straight' ? combine([1, local(end.neighbor)], [-1, span]) : local(end.neighbor)
  // by their lengths together, as those of a hairpin nearly cancel as vectors
  const tangents = Math.hypot(...a) + Math.hypot(...b)
  if (tangents > 1e-6) {
    const scale = Math.min(1, (4 * Math.hypot(...span)) / tangents)
    a = combine([scale, a])
    b = combine([scale, b])
  }
  const c2 = combine([-2, a], [3, span], [-1, b])
  const c3 = combine([1, a], [-2, span], [1, b])
  return (t) => {
    const [north, east, up] = combine([t, a], [t * t, c2], [t * t * t, c3])
    return { lat: from.lat + north / perDegree, lng: from.lng + east / perLng, alt: from.alt + up }
  }
}

// Each way into the start and on from the end bends the curve its own way. They are all the same where the vehicle stops.
function splines(graph: MissionGraph, edge: MissionEdge, flags: number, from: LatLngAlt): Segment[] {
  const { from: start, to: end } = edge
  const starts = start.incoming.map((way) => {
    const before = locationOf(way.from, graph.home)
    // home's height is above the sea, and the takeoff's the one it climbed to
    return splineEnd(start, start, before && { ...before, alt: way.from.item.alt })
  })
  const ends = end.outgoing.map((way) => splineEnd(end, way.to, hasLocation(way.to.item) ? at(way.to.item) : undefined))
  return oneStop(starts).flatMap((a, i) => oneStop(ends).map((b, j): Segment => {
    const curve = splineCurve(from, at(end.item), a, b)
    return { kind: 'spline', flags: i + j > 0 ? flags | SEGMENT.ALTERNATE : flags, start, end, path: sample(40, curve), midpoint: curve(0.5) }
  }))
}
// `by`: what the leg on that side leads to
const splineEnd = (node: MissionNode, by: MissionNode, neighbor: LatLngAlt | undefined): SplineEnd =>
  !neighbor || node.stopsHere || stopsForSpline(node.item) ? { type: 'stop' } : { type: by.item.command === MAV_CMD.SPLINE_WAYPOINT ? 'spline' : 'straight', neighbor }
const oneStop = (ends: SplineEnd[]): SplineEnd[] =>
  ends.length === 0 ? [{ type: 'stop' }] : ends.filter((e, i) => e.type !== 'stop' || ends.findIndex((a) => a.type === 'stop') === i)
