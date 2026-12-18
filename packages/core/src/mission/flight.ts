/**
 * What the commands of a mission have the vehicle do, and the graph of the ways through it: on to the next point and back
 * or ahead by its jumps. TP ExtLibs/Utilities/Mission/CommandUtils.cs and MissionGraph.cs.
 */
import { LOCATION_COMMANDS, MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import { distance, type LatLng, type LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'

const oneOf = (...ids: number[]) => {
  const set: ReadonlySet<number> = new Set(ids)
  return (command: number): boolean => set.has(command)
}
export const isLoiter = oneOf(MAV_CMD.LOITER_UNLIM, MAV_CMD.LOITER_TIME, MAV_CMD.LOITER_TURNS, MAV_CMD.LOITER_TO_ALT)
export const isTakeoff = oneOf(MAV_CMD.TAKEOFF, MAV_CMD.TAKEOFF_LOCAL, MAV_CMD.VTOL_TAKEOFF)
export const isLand = oneOf(MAV_CMD.LAND, MAV_CMD.VTOL_LAND, MAV_CMD.LAND_LOCAL)
/** It ends the flight's path: nothing after it in the mission is flown. */
export const isTerminal = oneOf(MAV_CMD.DO_RALLY_LAND, MAV_CMD.RETURN_TO_LAUNCH, MAV_CMD.DO_FLIGHTTERMINATION, MAV_CMD.LOITER_UNLIM)
/** The vehicle is on the ground after it, which only a takeoff can follow. */
export const endsOnGround = (command: number): boolean => isLand(command) || command === MAV_CMD.RETURN_TO_LAUNCH
/** It marks a point in the mission without being one: a jump's tag, where the landing or the return path starts. */
export const isBookmark = oneOf(MAV_CMD.JUMP_TAG, MAV_CMD.DO_LAND_START, MAV_CMD.DO_RETURN_PATH_START)
export const isRegionOfInterest = oneOf(MAV_CMD.ROI, MAV_CMD.DO_SET_ROI, MAV_CMD.DO_SET_ROI_LOCATION)
export const isJump = oneOf(MAV_CMD.DO_JUMP, MAV_CMD.DO_JUMP_TAG)
const isFenceCorner = oneOf(MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION)

const KNOWN: ReadonlySet<number> = new Set(Object.values(MAV_CMD))
/** At 0, 0 an item has no position. */
export const isLocated = (p: LatLng): boolean => !(p.lat === 0 && p.lng === 0) && !Number.isNaN(p.lat) && !Number.isNaN(p.lng)
/**
 * Whether it has a position that counts. Not a takeoff's: ArduPilot takes off from where the vehicle is. A command this
 * doesn't know is taken to have one.
 */
export const hasLocation = (item: MissionItem): boolean =>
  isLocated(item) && !isTakeoff(item.command) && (LOCATION_COMMANDS.has(item.command) || !KNOWN.has(item.command))

/** Plane's radius where WP_LOITER_RAD is a meter or less (its LOITER_RADIUS_DEFAULT). */
const PLANE_LOITER_RADIUS = 60
/**
 * The radius a plane flies a loiter at, as Plane's update_loiter has it; negative is counterclockwise. One of a meter or
 * less is `otherwise`, its direction too unless the command's is counterclockwise. A timed loiter has no radius of its
 * own: the vehicle keeps its direction, and gives back 1 or -1.
 */
export function loiterRadius(item: MissionItem, otherwise: number): number {
  const radius = item.command === MAV_CMD.LOITER_TO_ALT ? item.p2 : item.command === MAV_CMD.LOITER_TIME ? (item.p3 < 0 ? -1 : 0) : item.p3
  // kept in whole meters, so anything under 2 is 1 at the most
  if (Math.abs(radius) >= 2) return radius
  return radius < 0 ? -Math.abs(otherwise) : otherwise
}
/**
 * The radius of the circle the vehicle flies for an item, undefined where it flies none. Planes circle every loiter;
 * copters and rovers LOITER_TURNS, where it has a radius, and they stay at the others.
 */
export function orbitOf(item: MissionItem, vehicle: VehicleClass, otherwise: number): number | undefined {
  if (!isLoiter(item.command) || !hasLocation(item)) return undefined
  if (vehicle === 'Plane')
    return loiterRadius(item, Math.abs(otherwise) >= 2 ? otherwise : otherwise < 0 ? -PLANE_LOITER_RADIUS : PLANE_LOITER_RADIUS)
  return item.command === MAV_CMD.LOITER_TURNS && Math.abs(item.p3) >= 1 ? item.p3 : undefined
}
/** Whether the line on from the loiter is a tangent to its circle, and not through its center. */
export const isLeftOnTangent = (item: MissionItem): boolean => isLoiter(item.command) && !isTerminal(item.command) && item.p4 > 0

/**
 * Whether it is a point of a route: what is flown to, and a fence polygon's corners. Takeoffs, landings and what ends the
 * flight are too, though they may have no position: `locationOf` has it.
 */
export function isNode(item: MissionItem): boolean {
  const { command } = item
  // an old one that isn't flown to, for all that it is among the ones that are
  if (command === MAV_CMD.ROI) return false
  if (isFenceCorner(command) || isTerminal(command) || isTakeoff(command) || isLand(command)) return true
  return command < MAV_CMD.LAST && hasLocation(item)
}
/** A delay, or a waypoint or loiter at 0, 0, which is here: the vehicle stops for it at the point before. */
export const isStopInPlace = (item: MissionItem): boolean =>
  item.command > 0 && item.command < MAV_CMD.LAST && item.command !== MAV_CMD.ROI && !isNode(item)

// as C# has an int of one: a parameter that isn't a number is far below 0
const int = (x: number): number => (Number.isNaN(x) ? -2147483648 : Math.trunc(x))
/** Above 0 is how often it repeats, 0 not at all, below 0 forever. */
export const jumpCount = (item: MissionItem): number => int(item.p2)
/** Where each tag is. Of two the first counts, as in AP_Mission's get_index_of_jump_tag. */
export function jumpTags(items: readonly MissionItem[]): ReadonlyMap<number, number> {
  const tags = new Map<number, number>()
  items.forEach((item, i) => {
    if (item.command === MAV_CMD.JUMP_TAG && !tags.has(int(item.p1))) tags.set(int(item.p1), i)
  })
  return tags
}
/** The index a jump goes to, undefined where there is nothing. */
export function jumpTarget(item: MissionItem, items: readonly MissionItem[], tags: ReadonlyMap<number, number>): number | undefined {
  const target = item.command === MAV_CMD.DO_JUMP ? int(item.p1) - 1 : tags.get(int(item.p1))
  return target !== undefined && target >= 0 && target < items.length ? target : undefined
}
/** Whether a copter comes to a stop there, which a spline starts or ends with. */
export function stopsForSpline({ command, p1 }: MissionItem): boolean {
  switch (command) {
    case MAV_CMD.WAYPOINT:
    case MAV_CMD.SPLINE_WAYPOINT:
    case MAV_CMD.LOITER_TIME: return p1 > 0
    case MAV_CMD.LOITER_TURNS:
    case MAV_CMD.PAYLOAD_PLACE: return true
    default: return isTakeoff(command) || isLand(command)
  }
}

// ---- the graph ----

export interface MissionNode {
  /** In the mission, where waypoint 1 is 0 */
  readonly index: number
  readonly item: MissionItem
  readonly incoming: MissionEdge[]
  readonly outgoing: MissionEdge[]
  /** The vehicle stops here for what comes before the next point, such as a delay. */
  readonly stopsHere: boolean
}
export interface MissionEdge {
  readonly from: MissionNode
  readonly to: MissionNode
  /** A jump's count; undefined for going on in the mission's own order. */
  readonly repeat: number | undefined
}
export interface MissionBookmark {
  readonly index: number
  readonly item: MissionItem
  /** The first point the mission comes to from it. */
  readonly target: MissionNode | undefined
}
export interface MissionGraph {
  readonly home: LatLngAlt | undefined
  readonly nodes: readonly MissionNode[]
  /** Those of the mission's own order before the jumps. */
  readonly edges: readonly MissionEdge[]
  readonly bookmarks: readonly MissionBookmark[]
}
/** Home, or undefined until it is known: one at 0, 0 isn't. */
export const knownHome = (home: LatLngAlt | undefined): LatLngAlt | undefined => (home && isLocated(home) ? home : undefined)

export function missionGraph(home: LatLngAlt | undefined, items: readonly MissionItem[]): MissionGraph {
  const tags = jumpTags(items)
  const at = new Map<number, MissionNode>()
  items.forEach((item, index) => {
    if (!isNode(item)) return
    let stopsHere = false
    for (let i = index + 1; i < items.length && !isNode(items[i]!) && !isJump(items[i]!.command); i++) stopsHere ||= isStopInPlace(items[i]!)
    at.set(index, { index, item, incoming: [], outgoing: [], stopsHere })
  })

  // The points the mission goes on to from an item, as AP_Mission's get_next_cmd finds them: on to the next one, following
  // each jump on the way, through further ones it leads to, and past it unless it repeats forever. A jump to nowhere, such
  // as one just added, is passed over.
  const waysFrom = (start: number): { node: MissionNode; repeat: number | undefined }[] => {
    const found: { node: MissionNode; repeat: number | undefined }[] = []
    const followed = new Set<number>()
    const follow = (index: number, repeat: number | undefined) => {
      for (let i = index; i < items.length; i++) {
        const node = at.get(i)
        if (node) return void found.push({ node, repeat })
        const item = items[i]!
        const count = isJump(item.command) ? jumpCount(item) : 0
        if (count === 0) continue
        const target = jumpTarget(item, items, tags)
        if (target !== undefined && !followed.has(i)) {
          followed.add(i)
          follow(target, repeat ?? count)
        }
        if (count < 0) return
      }
    }
    follow(start, undefined)
    return found
  }

  const nodes = [...at.values()]
  const edges: MissionEdge[] = []
  const ways = nodes.map((node) => {
    const { command } = node.item
    // one that never ends has nothing after it, but the vehicle can take off again once it is down
    if (isTerminal(command) && !endsOnGround(command)) return []
    const after = waysFrom(node.index + 1)
    return endsOnGround(command) ? after.filter((w) => isTakeoff(w.node.item.command)) : after
  })
  for (const jumps of [false, true])
    nodes.forEach((from, i) => {
      for (const { node: to, repeat } of ways[i]!) {
        if ((repeat !== undefined) !== jumps || from.outgoing.some((e) => e.to === to)) continue
        const edge = { from, to, repeat }
        edges.push(edge)
        from.outgoing.push(edge)
        to.incoming.push(edge)
      }
    })

  const bookmarks: MissionBookmark[] = []
  items.forEach((item, index) => {
    if (!isBookmark(item.command)) return
    const targets = waysFrom(index)
    bookmarks.push({ index, item, target: (targets.find((w) => w.repeat === undefined) ?? targets[0])?.node })
  })
  return { home: knownHome(home), nodes, edges, bookmarks }
}

const positionOf = ({ lat, lng, alt }: MissionItem): LatLngAlt => ({ lat, lng, alt })
/**
 * Where the vehicle is at a node: its own position; home for a return to launch (a rally point may be used instead, which
 * the mission doesn't tell); and for a takeoff, or a landing without a position, where it comes to it from. A takeoff
 * nothing leads to is at home. Undefined where that isn't known.
 */
export function locationOf(node: MissionNode, home: LatLngAlt | undefined): LatLngAlt | undefined {
  const visited = new Set<MissionNode>()
  for (let at: MissionNode | undefined = node; at && !visited.has(at);) {
    visited.add(at)
    const command: number = at.item.command
    if (hasLocation(at.item)) return positionOf(at.item)
    if (command === MAV_CMD.RETURN_TO_LAUNCH) break
    if (!isTakeoff(command) && !isLand(command)) return undefined
    const before: MissionEdge | undefined = at.incoming.find((e) => e.repeat === undefined)
    // a takeoff that is only jumped to is also where the mission starts
    at = (before ?? (isLand(command) ? at.incoming[0] : undefined))?.from
  }
  const known = knownHome(home)
  return known && { lat: known.lat, lng: known.lng, alt: known.alt }
}
/**
 * Where a takeoff takes off from: first where the mission does in its order, then where each jump back to it comes from,
 * landed or in the air, where it only climbs. At the height it climbs to.
 */
export function takeoffLocations(node: MissionNode, home: LatLngAlt | undefined): LatLngAlt[] {
  const found: LatLngAlt[] = []
  for (const p of [locationOf(node, home), ...node.incoming.filter((e) => e.repeat !== undefined).map((e) => locationOf(e.from, home))])
    if (p && !found.some((a) => distance(a, p) < 0.1)) found.push({ lat: p.lat, lng: p.lng, alt: node.item.alt })
  return found
}
