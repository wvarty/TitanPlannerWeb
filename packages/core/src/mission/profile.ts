/**
 * A mission's altitude and the ground under it along its route, flown in mission order from home, with the rally points
 * and the vehicle's fence. Altitudes are meters above sea level and distances meters along the route.
 * TP Controls/TerrainProfile/MissionProfile.cs, and what TerrainProfilePanel.cs works out to draw it.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import type { DisplayUnits } from '../util/units.ts'
import { formatFixed } from './dotnet.ts'
import { checkFence, isCircleEnforced, isEmptyFence, isFenceActive, type Fence, type FenceBreach } from './fence-check.ts'
import { isTakeoff, knownHome, missionGraph } from './flight.ts'
import { DEG, distanceOf, type LatLng, type LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { followsTerrain, toAsl } from './items.ts'
import { missionSegments, SEGMENT } from './segments.ts'

/** The ground's altitude, NaN where it isn't known. Called many times, so it has to be quick. */
export type Ground = (lat: number, lng: number) => number

export interface ProfileInput {
  home: LatLngAlt | undefined
  mission: readonly MissionItem[]
  /** Any items: only the RALLY_POINTs count */
  rally?: readonly MissionItem[]
  fence?: Fence
  /** Planes glide in to land, any other comes straight down. */
  vehicle: VehicleClass
  /** Meters; the map's spline curves out of a plane's loiter start on it. */
  loiterRadius?: number
  /**
   * Meters: the ground under a leg longer than this is not asked for, as each degree of it is a tile of 26 MB. A home that far
   * from the mission is one that was left somewhere else, and its legs are left out where the mission has others.
   */
  farLeg?: number
}
export interface ProfilePoint extends LatLng {
  /** "H" for home, "RTL", "R" and its number for a rally point, else the item's number */
  label: string
  /** In its list; -1 for home and RTL */
  item: number
  distance: number
  altitude: number
  /** NaN where it isn't known */
  ground: number
  /** Home or a landing */
  onGround: boolean
  /** A rally point's meters from the nearest point of the route */
  offRoute: number
  breaches: FenceBreach[]
}
export interface ProfileSample extends LatLng {
  distance: number
  /** NaN along the rally points' line, which isn't flown */
  altitude: number
  ground: number
  /**
   * Whether going below the ground here is a conflict: not next to home and landings, where the route meets the ground on
   * purpose and the few meters the terrain data is off would read as one.
   */
  checked: boolean
  /** On a leg between two points in the air, so not the climb from home or the way down, which come close to the ground by design */
  enRoute: boolean
}
export interface MissionProfile {
  /** Home and the mission items along the route, in the order they are flown */
  waypoints: ProfilePoint[]
  rallyPoints: ProfilePoint[]
  samples: ProfileSample[]
  length: number
  /** There is no mission route, so the ground is laid out along a line through the rally points, home first. Nothing flies along it. */
  rallyChain: boolean
  /** False while the ground under part of the route isn't known yet */
  groundComplete: boolean
  /** Meters from home to the mission, where home is too far away to be on the route (`farLeg`) */
  homeAway: number | undefined
  /** The legs whose ground is not asked for (`farLeg`), by what they lead to */
  farLegs: { label: string; meters: number }[]
  /** How many terrain tiles, of a degree each, are under the legs whose ground is not asked for */
  farTiles: number
  /** Meters, the legs from and to home among them */
  longestLeg: number
  /** The least height above the ground on the legs in the air (of the rally points themselves along their line), undefined where none is known */
  clearance: { meters: number; distance: number } | undefined
  /** How far below the ground the route goes at worst */
  conflict: { meters: number; distance: number } | undefined
  fence: Fence | undefined
  /** Above sea level, NaN without one or without home */
  ceiling: number
  floor: number
  /** Where the route crosses the circle fence the vehicle will hold to */
  circleCrossings: number[]
  /** Those outside the fence the vehicle will hold to, waypoints first */
  outsideFence: ProfilePoint[]
}

// within this of where the route meets the ground, its clearance doesn't count
const CONTACT_MARGIN = 30
// Samples no further apart than this (finer than SRTM1's 30 m, so a narrow ridge isn't stepped over), at least the first
// count for a short route but no more than the second for a long one
const MAX_SPACING = 20
const MIN_SAMPLES = 600
const MAX_SAMPLES = 6000
// of a leg whose ground isn't asked for
const FAR_STEPS = 100

interface RoutePoint extends LatLng {
  altitude: number
  /** None for the point over a landing */
  label?: string
  item: number
  followsTerrain?: boolean
  onGround?: boolean
  /** The map's curve into it, neither end included */
  curve?: LatLng[]
}

/** Undefined when there is nothing to draw. Rally points sit at the route's nearest point. */
export function missionProfile(input: ProfileInput, ground: Ground): MissionProfile | undefined {
  const home = knownHome(input.home)
  const { route: flown, reference } = routeOf(home, input.mission, input.vehicle !== 'Plane', ground)
  let route = flown
  followCurves(route, input)
  const rallyPoints = rallyOf(input.rally ?? [], reference, ground)
  const rallyChain = route.length < 2
  if (rallyChain) {
    if (rallyPoints.length === 0) return undefined
    route = [...route.filter((p) => p.label === 'H'), ...rallyPoints.map((p) => ({ lat: p.lat, lng: p.lng, altitude: NaN, item: -1 }))]
    if (route.length < 2) return undefined
  }
  const { farLeg = Infinity } = input
  const legs = route.slice(1).map((b, i) => ({ a: route[i]!, b, meters: legLength(route[i]!, b) }))
  const longestLeg = legs.reduce((most, l) => Math.max(most, l.meters), 0)
  const farTiles = tilesUnder(legs.filter((l) => l.meters > farLeg).map(({ a, b }) => [a, ...(b.curve ?? []), b]))
  let homeAway: number | undefined
  if (route[0]!.label === 'H') {
    const meters = legLength(route[0]!, route[1]!)
    const rest = route.filter((p) => p.label !== 'H' && p.label !== 'RTL')
    if (meters > farLeg && rest.length > 1) {
      homeAway = meters
      route = rest
    }
  }

  const distances = [0]
  for (let i = 1; i < route.length; i++) distances.push(distances[i - 1]! + legLength(route[i - 1]!, route[i]!))
  const length = distances.at(-1)!
  if (length <= 0) return undefined

  const { samples, complete } = sampleRoute(route, distances, rallyChain, ground, farLeg)
  const profile: MissionProfile = {
    waypoints: route.flatMap((p, i) => p.label === undefined ? [] : [{
      label: p.label, item: p.item, lat: p.lat, lng: p.lng, distance: distances[i]!, altitude: p.altitude, ground: ground(p.lat, p.lng),
      onGround: p.onGround ?? false, offRoute: 0, breaches: [],
    }]),
    rallyPoints, samples, length, rallyChain, groundComplete: complete && !rallyPoints.some((p) => Number.isNaN(p.ground)), homeAway, farTiles, longestLeg,
    farLegs: route.flatMap((p, i) => (i > 0 && distances[i]! - distances[i - 1]! > farLeg ? [{ label: p.label ?? String(p.item + 1), meters: distances[i]! - distances[i - 1]! }] : [])),
    clearance: undefined, conflict: undefined,
    fence: input.fence, ceiling: NaN, floor: NaN, circleCrossings: [], outsideFence: [],
  }
  const noteClearance = (meters: number, distance: number) => {
    if (!Number.isNaN(meters) && !(meters >= (profile.clearance?.meters ?? Infinity))) profile.clearance = { meters, distance }
  }
  for (const s of profile.samples) {
    const above = s.altitude - s.ground
    if (s.enRoute) noteClearance(above, s.distance)
    if (s.checked && -above > (profile.conflict?.meters ?? 0)) profile.conflict = { meters: -above, distance: s.distance }
  }
  rallyPoints.forEach((p, i) => {
    if (rallyChain) {
      p.distance = distances[route.length - rallyPoints.length + i]!
      // nothing flies between them, so the clearance is the points' own
      noteClearance(p.altitude - p.ground, p.distance)
    } else Object.assign(p, nearestOnRoute(profile.samples, p))
  })
  checkProfile(profile, home, reference)
  return profile
}

function routeOf(home: LatLngAlt | undefined, items: readonly MissionItem[], verticalLanding: boolean, ground: Ground): { route: RoutePoint[]; reference: number | undefined } {
  const route: RoutePoint[] = []
  // what relative altitudes count from: home's, or the ground under the first item without one
  let reference: number | undefined
  if (home) {
    // The vehicle takes off from the ground at home, so home sits on the terrain the route is drawn against. The altitude
    // typed in or reported for it is only used until that loads: a simulator often reports 0, and one set before its tile
    // loaded reads 0.
    const under = ground(home.lat, home.lng)
    reference = Number.isNaN(under) ? home.alt : under
    route.push({ lat: home.lat, lng: home.lng, altitude: reference, label: 'H', item: -1, onGround: true })
  }
  items.forEach((item, i) => {
    const { command } = item
    if (!isRoutePoint(command)) return
    const last = route.at(-1)
    const label = String(i + 1)
    if (command === MAV_CMD.RETURN_TO_LAUNCH) {
      // back to home at the altitude it is flying at
      if (home && last) route.push({ lat: home.lat, lng: home.lng, altitude: last.altitude, label: 'RTL', item: -1 })
      return
    }
    // takeoffs climb where the vehicle is, and items at 0, 0 mean here
    const located = !isTakeoff(command) && (item.lat !== 0 || item.lng !== 0)
    const at = located ? item : last
    if (!at) return
    const { lat, lng } = at
    const under = ground(lat, lng)
    reference ??= Number.isNaN(under) ? 0 : under
    if (command === MAV_CMD.LAND || command === MAV_CMD.VTOL_LAND) {
      // a vertical landing flies there first, then comes straight down
      if ((verticalLanding || command === MAV_CMD.VTOL_LAND) && last && located) route.push({ lat, lng, altitude: last.altitude, item: i })
      route.push({ lat, lng, altitude: Number.isNaN(under) ? reference : under, label, item: i, onGround: true })
      return
    }
    route.push({ lat, lng, altitude: toAsl(item.alt, item.frame, reference, under), label, item: i, followsTerrain: followsTerrain(item.frame) })
  })
  return { route, reference }
}
function isRoutePoint(command: number): boolean {
  switch (command) {
    case MAV_CMD.WAYPOINT:
    case MAV_CMD.SPLINE_WAYPOINT:
    case MAV_CMD.ARC_WAYPOINT:
    case MAV_CMD.PAYLOAD_PLACE:
    case MAV_CMD.LOITER_UNLIM:
    case MAV_CMD.LOITER_TURNS:
    case MAV_CMD.LOITER_TIME:
    case MAV_CMD.LOITER_TO_ALT:
    case MAV_CMD.TAKEOFF:
    case MAV_CMD.VTOL_TAKEOFF:
    case MAV_CMD.LAND:
    case MAV_CMD.VTOL_LAND:
    case MAV_CMD.RETURN_TO_LAUNCH: return true
    default: return false
  }
}

// Labelled R and their row. Their altitude follows the frame as the mission's does; without home or a mission it counts
// from the ground under the first of them.
function rallyOf(items: readonly MissionItem[], reference: number | undefined, ground: Ground): ProfilePoint[] {
  return items.flatMap((item, i) => {
    const { command, lat, lng } = item
    if (command !== MAV_CMD.RALLY_POINT || (lat === 0 && lng === 0)) return []
    const under = ground(lat, lng)
    reference ??= Number.isNaN(under) ? 0 : under
    return [{ label: `R${i + 1}`, item: i, lat, lng, distance: 0, altitude: toAsl(item.alt, item.frame, reference, under), ground: under, onGround: false, offRoute: 0, breaches: [] }]
  })
}

// Gives each spline or arc waypoint's leg the curve the map draws into it, so the ground is sampled under where the vehicle
// flies. A leg the map has no curve for stays straight.
function followCurves(route: RoutePoint[], { home, mission, vehicle, loiterRadius = 0 }: ProfileInput): void {
  const curved = route.filter((p) => p.label !== undefined && (mission[p.item]?.command === MAV_CMD.SPLINE_WAYPOINT || mission[p.item]?.command === MAV_CMD.ARC_WAYPOINT))
  if (curved.length === 0) return
  const segments = missionSegments(missionGraph(home, mission), vehicle, loiterRadius)
  for (const p of curved) {
    const path = segments.find((s) => (s.kind === 'spline' || s.kind === 'arc') && !(s.flags & SEGMENT.ALTERNATE) && s.end?.index === p.item)?.path
    if (path && path.length > 2) p.curve = path.slice(1, -1)
  }
}

const legLength = (a: RoutePoint, b: RoutePoint): number => {
  const points = [a, ...(b.curve ?? []), b]
  return points.reduce((sum, p, i) => (i > 0 ? sum + distanceOf(points[i - 1]!, p) : 0), 0)
}

function tilesUnder(lines: readonly (readonly LatLng[])[]): number {
  const tiles = new Set<string>()
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!]
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.lat - a.lat), Math.abs(b.lng - a.lng)) * 50))
      for (let k = 0; k <= steps; k++) tiles.add(`${Math.floor(a.lat + ((b.lat - a.lat) * k) / steps)},${Math.floor(a.lng + ((b.lng - a.lng) * k) / steps)}`)
    }
  }
  return tiles.size
}

function sampleRoute(route: readonly RoutePoint[], distances: readonly number[], rallyChain: boolean, ground: Ground, farLeg: number): { samples: ProfileSample[]; complete: boolean } {
  // the far legs don't take the samples from the others
  const length = distances.reduce((sum, d, i) => (i > 0 && d - distances[i - 1]! <= farLeg ? sum + d - distances[i - 1]! : sum), 0)
  let complete = true
  const contacts = route.flatMap((p, i) => (p.onGround ? [distances[i]!] : []))
  const spacing = Math.max(length / MAX_SAMPLES, Math.min(MAX_SPACING, length / MIN_SAMPLES))
  const samples: ProfileSample[] = []
  for (let leg = 1; leg < route.length; leg++) {
    const a = route[leg - 1]!
    const b = route[leg]!
    const meters = distances[leg]! - distances[leg - 1]!
    const far = meters > farLeg
    const steps = far ? FAR_STEPS : Math.max(1, Math.ceil(meters / spacing))
    const enRoute = !rallyChain && !a.onGround && !b.onGround
    const along = b.curve ? walker([a, ...b.curve, b]) : (t: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t })
    // a terrain-frame leg holds the height above the ground, eased from the start's to the end's
    const aboveA = b.followsTerrain ? a.altitude - ground(a.lat, a.lng) : NaN
    const aboveB = b.followsTerrain ? b.altitude - ground(b.lat, b.lng) : NaN
    // the first leg adds its start; every leg adds its end, so a vertical leg is two points at one distance
    for (let k = leg === 1 ? 0 : 1; k <= steps; k++) {
      const t = k / steps
      const { lat, lng } = along(t)
      const distance = distances[leg - 1]! + meters * t
      const asked = !far || k === 0 || k === steps
      const under = asked ? ground(lat, lng) : NaN
      if (asked && Number.isNaN(under)) complete = false
      const held = under + aboveA + (aboveB - aboveA) * t
      samples.push({
        distance, lat, lng, ground: under, altitude: Number.isNaN(held) ? a.altitude + (b.altitude - a.altitude) * t : held,
        checked: !contacts.some((c) => Math.abs(distance - c) < CONTACT_MARGIN), enRoute,
      })
    }
  }
  return { samples, complete }
}
// points a share of the way along a curve by its length, asked for in increasing order
function walker(points: readonly LatLng[]): (t: number) => LatLng {
  const at = [0]
  for (let i = 1; i < points.length; i++) at.push(at[i - 1]! + distanceOf(points[i - 1]!, points[i]!))
  let i = 1
  return (share) => {
    const distance = share * at.at(-1)!
    while (i < points.length - 1 && at[i]! < distance) i++
    const span = at[i]! - at[i - 1]!
    const t = span > 0 ? Math.max(0, Math.min(1, (distance - at[i - 1]!) / span)) : 1
    const [a, b] = [points[i - 1]!, points[i]!]
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
  }
}

function nearestOnRoute(samples: readonly ProfileSample[], p: LatLng): { distance: number; offRoute: number } {
  let best = { distance: 0, offRoute: Infinity }
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!
    const b = samples[i]!
    // flat meters around the start of the stretch: close enough to pick the nearest point
    const perLat = 6371000 * DEG
    const perLng = perLat * Math.cos(a.lat * DEG)
    const [bx, by] = [(b.lng - a.lng) * perLng, (b.lat - a.lat) * perLat]
    const [px, py] = [(p.lng - a.lng) * perLng, (p.lat - a.lat) * perLat]
    const square = bx * bx + by * by
    const t = square > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / square)) : 0
    const off = Math.hypot(px - t * bx, py - t * by)
    if (off < best.offRoute) best = { distance: a.distance + t * (b.distance - a.distance), offRoute: off }
  }
  return best
}

// The floor counts once the route has been above it anywhere before a point, not only at an earlier waypoint: a leg that
// follows the terrain can climb over a ridge between two low ones. Rally points are reached from the air, so it always does
// for them. Home and landings are on the ground and checked for neither ceiling nor floor.
function checkProfile(profile: MissionProfile, home: LatLngAlt | undefined, reference: number | undefined): void {
  const { fence, samples } = profile
  if (!fence || isEmptyFence(fence)) return
  // measured from home; limits the vehicle won't hold to are still drawn
  if (home && reference !== undefined) {
    if (fence.ceiling) profile.ceiling = reference + fence.ceiling.altitude
    if (fence.floor) profile.floor = reference + fence.floor.altitude
    if (isCircleEnforced(fence) && !profile.rallyChain) {
      const over = samples.map((s) => distanceOf(home, s) - fence.radius!)
      over.forEach((now, i) => {
        const before = over[i - 1]
        if (before === undefined || before > 0 === now > 0) return
        const start = samples[i - 1]!.distance
        profile.circleCrossings.push(start + ((samples[i]!.distance - start) * before) / (before - now))
      })
    }
  }
  if (!isFenceActive(fence)) return
  const check = (p: ProfilePoint, armed: boolean) => {
    p.breaches = checkFence(fence, p, armed, profile.ceiling, profile.floor, home)
    if (p.breaches.length > 0) profile.outsideFence.push(p)
  }
  let armed = false
  let sample = 0
  for (const p of profile.waypoints) {
    if (p.item < 0) continue
    for (; sample < samples.length && samples[sample]!.distance < p.distance; sample++) armed ||= samples[sample]!.altitude > profile.floor
    check(p, armed)
    armed ||= p.altitude > profile.floor
  }
  for (const p of profile.rallyPoints) check(p, true)
}

// ---- for drawing it ----

/** The index of the first sample at or after a distance. */
export function sampleIndex({ samples }: MissionProfile, distance: number): number {
  let [low, high] = [0, samples.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (samples[middle]!.distance < distance) low = middle + 1
    else high = middle
  }
  return low
}
/** The route at a distance along it, between samples. */
export function profileAt(profile: MissionProfile, distance: number): ProfileSample {
  const { samples } = profile
  const first = samples[0]!
  const last = samples.at(-1)!
  if (distance <= first.distance) return first
  if (distance >= last.distance) return last
  // from the last sample at or before the distance
  let i = sampleIndex(profile, distance)
  while (samples[i]!.distance <= distance) i++
  const a = samples[i - 1]!
  const b = samples[i]!
  const t = (distance - a.distance) / (b.distance - a.distance)
  const between = (key: 'lat' | 'lng' | 'altitude' | 'ground') => a[key] + (b[key] - a[key]) * t
  return { distance, lat: between('lat'), lng: between('lng'), altitude: between('altitude'), ground: between('ground'), checked: a.checked && b.checked, enRoute: a.enRoute && b.enRoute }
}
/** The altitudes the plot shows for the stretch on view: all there is, with room over and under it. */
export function plotRange(profile: MissionProfile, start = 0, end = profile.length): { low: number; high: number } {
  const shown = profile.samples.slice(Math.max(0, sampleIndex(profile, start) - 1), sampleIndex(profile, end) + 1).flatMap((s) => [s.altitude, s.ground])
  for (const p of [...profile.waypoints, ...profile.rallyPoints]) if (p.distance >= start && p.distance <= end) shown.push(p.altitude)
  let [low, high] = [Infinity, -Infinity]
  for (const v of [...shown, profile.ceiling, profile.floor])
    if (!Number.isNaN(v)) [low, high] = [Math.min(low, v), Math.max(high, v)]
  if (low > high) [low, high] = [0, 100]
  const room = Math.max(5, (high - low) * 0.14)
  return { low: low - room, high: high + room }
}
/** The stretches of samples that go below the ground, one wider each side so the red meets the lines. */
export function conflictRuns({ samples }: MissionProfile): [first: number, last: number][] {
  const runs: [number, number][] = []
  let start = -1
  for (let i = 0; i <= samples.length; i++) {
    const s = samples[i]
    const below = s !== undefined && s.checked && s.altitude < s.ground
    if (below && start < 0) start = i
    else if (!below && start >= 0) {
      runs.push([Math.max(0, start - 1), Math.min(samples.length - 1, i)])
      start = -1
    }
  }
  return runs
}
/** A step between lines of an axis: 1, 2 or 5 and its tens, near the one asked for. */
export function niceStep(rough: number): number {
  if (!(rough > 0) || rough === Infinity) return 1
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const share = rough / magnitude
  return (share < 1.5 ? 1 : share < 3.5 ? 2 : share < 7.5 ? 5 : 10) * magnitude
}
/** An axis's value with as many decimals as its step needs. */
export const axisText = (value: number, step: number): string => formatFixed(value, step >= 1 ? 0 : Math.ceil(-Math.log10(step) - 1e-9))
/** Long routes are in km, or miles where distances are in feet: what a meter is times `multiplier`. */
export function routeUnit(meters: number, units: DisplayUnits): { name: string; multiplier: number } {
  const { name, multiplier } = units.dist
  const shown = meters * multiplier
  if (name === 'ft' && shown >= 5280) return { name: 'mi', multiplier: multiplier / 5280 }
  return name !== 'ft' && shown >= 1000 ? { name: 'km', multiplier: multiplier / 1000 } : { name, multiplier }
}
export function routeDistanceText(meters: number, units: DisplayUnits): string {
  const { name, multiplier } = routeUnit(meters, units)
  return `${formatFixed(meters * multiplier, name === units.dist.name ? 0 : 2)} ${name}`
}
