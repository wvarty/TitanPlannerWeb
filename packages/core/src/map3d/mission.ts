/** The mission in the scene: its points, the heights they are drawn at and the line between them. TP Overlays/MissionOverlay.cs. */
import { MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import { distanceOf, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import { isRegionOfInterest } from '../mission/flight.ts'
import type { MissionItem } from '../mission/item.ts'
import { followsTerrain, toAsl } from '../mission/items.ts'

/** The ground's height above sea level, undefined until it is known. Asked every frame. */
export type GroundAt = (lat: number, lng: number) => number | undefined
export interface ScenePoint extends LatLngAlt {
  frame: number
  kind: 'home' | 'waypoint' | 'roi' | 'guided' | 'target'
  /** "H", the item's number, "R", "G" or none */
  label: string
  /** whether the vehicle flies to it */
  onRoute: boolean
  /** the item's MAV_CMD, which the 2D map colors its marker by; none for what is no item */
  command?: number
}
const at0 = (p: LatLng): boolean => p.lat === 0 && p.lng === 0
const NOT_FLOWN: ReadonlySet<number> = new Set([MAV_CMD.RETURN_TO_LAUNCH, MAV_CMD.CONTINUE_AND_CHANGE_ALT, MAV_CMD.DELAY, MAV_CMD.GUIDED_ENABLE])

/** Home and the items that are somewhere. `planned`: where home will be, for a vehicle that hasn't one yet. */
export function scenePoints(home: LatLngAlt | undefined, planned: LatLngAlt | undefined, items: readonly { seq: number; item: MissionItem }[]): ScenePoint[] {
  if (items.length === 0) return []
  const points: ScenePoint[] = []
  const start = [home, planned].find((h) => h && !at0(h))
  if (start) points.push({ lat: start.lat, lng: start.lng, alt: start.alt, frame: MAV_FRAME.GLOBAL, kind: 'home', label: 'H', onRoute: false })
  for (const { seq, item } of [...items].sort((a, b) => a.seq - b.seq)) {
    const { command, lat, lng, alt, frame } = item
    const roi = isRegionOfInterest(command)
    if (seq === 0 || at0(item) || !(roi || command === MAV_CMD.DO_LAND_START || (command < MAV_CMD.LAST && !NOT_FLOWN.has(command)))) continue
    points.push({ lat, lng, alt, frame, kind: roi ? 'roi' : 'waypoint', label: roi ? 'R' : String(seq), onRoute: !roi && command !== MAV_CMD.DO_LAND_START, command })
  }
  return points
}

/** What relative altitudes count from: the ground at home, which the vehicle is drawn above too, or home's own altitude until that is known. */
export const homeReference = (home: LatLngAlt | undefined, ground: GroundAt): number | undefined =>
  home && !at0(home) ? ground(home.lat, home.lng) ?? home.alt : undefined

/**
 * The height above sea level a point is drawn at: home on the ground, others where their frame puts them. Without home
 * relative altitudes count from the ground under the point.
 */
export function drawHeight(p: ScenePoint, reference: number | undefined, ground: GroundAt): number {
  const under = ground(p.lat, p.lng)
  return p.kind === 'home' ? under ?? p.alt : toAsl(p.alt, p.frame, reference ?? under ?? 0, under)
}

const SPACING = 30
const MAX_STEPS = 200
/**
 * The line from the first waypoint on, through what is flown to; none for less than two. A leg into a point with a terrain
 * altitude follows the ground, its height above it going over from the start's to the end's. `complete` is false while ground
 * under it isn't known: there it goes straight.
 */
export function planLine(points: readonly ScenePoint[], reference: number | undefined, ground: GroundAt): { path: LatLngAlt[]; complete: boolean } {
  const route = points.filter((p) => p.onRoute)
  const path: LatLngAlt[] = []
  let complete = true
  const look: GroundAt = (lat, lng) => {
    const g = ground(lat, lng)
    complete &&= g !== undefined
    return g
  }
  if (route.length < 2) return { path, complete }
  let last: LatLngAlt | undefined
  for (const p of route) {
    const here = { lat: p.lat, lng: p.lng, alt: drawHeight(p, reference, look) }
    if (last && followsTerrain(p.frame)) {
      const steps = Math.min(MAX_STEPS, Math.ceil(distanceOf(last, here) / SPACING))
      const fromGround = look(last.lat, last.lng)
      const toGround = look(here.lat, here.lng)
      for (let k = 1; k < steps; k++) {
        const t = k / steps
        const lat = last.lat + (here.lat - last.lat) * t
        const lng = last.lng + (here.lng - last.lng) * t
        const g = look(lat, lng)
        path.push({
          lat, lng, alt: g === undefined || fromGround === undefined || toGround === undefined
            ? last.alt + (here.alt - last.alt) * t
            : g + (last.alt - fromGround) * (1 - t) + (here.alt - toGround) * t,
        })
      }
    }
    path.push(here)
    last = here
  }
  return { path, complete }
}

/** What isn't in the mission but is gone to: where Guided mode was sent, and the target the vehicle says it has. */
export function targetPoints(mode: string, guided: MissionItem | undefined, target: LatLngAlt | undefined, homeAlt: number): ScenePoint[] {
  const points: ScenePoint[] = []
  if (guided && !at0(guided) && mode.toLowerCase() === 'guided')
    points.push({ lat: guided.lat, lng: guided.lng, alt: guided.alt, frame: guided.frame, kind: 'guided', label: 'G', onRoute: false })
  if (target && !at0(target)) {
    const same = guided !== undefined && Math.abs(target.lat - guided.lat) < 1e-4 && Math.abs(target.lng - guided.lng) < 1e-4
    // Above sea level as the vehicle counts it, so drawn as its height above home is.
    if (points.length === 0 || !same) points.push({
      lat: target.lat, lng: target.lng, alt: target.alt - homeAlt, frame: homeAlt === 0 ? MAV_FRAME.GLOBAL : MAV_FRAME.GLOBAL_RELATIVE_ALT,
      kind: 'target', label: same ? 'G' : '', onRoute: false,
    })
  }
  return points
}
/** What the vehicle is on its way to in its auto, guided and return modes. */
export function navigationTarget(mode: string, wpno: number, points: readonly ScenePoint[]): ScenePoint | undefined {
  switch (mode.toLowerCase()) {
    case 'guided': return points.find((p) => p.kind === 'guided')
    case 'rtl': case 'land': case 'smart_rtl': case 'smartrtl': return points.find((p) => p.kind === 'home')
    // by its number: items without a position, as a landing where it is, aren't in the list
    case 'auto': return wpno > 0 ? points.find((p) => p.label === String(wpno)) : undefined
    default: return undefined
  }
}

/** Markers nearer to the vehicle than this fade, and are gone at a quarter of it. 200 ft. */
export const MARKER_FADE = 61
export const markerOpacity = (distance: number): number => Math.max(0, Math.min(1, (distance - MARKER_FADE / 4) / (MARKER_FADE * 0.75)))

/** A locating ring's share of its full size and its opacity, from its age, 0 to 1: quick at first, fading all the way. TP VehicleMarkerOverlay.Pulse. */
export const beaconPulse = (age: number): { scale: number; opacity: number } => ({ scale: 0.15 + 0.85 * (1 - (1 - age) ** 2), opacity: 1 - age })
