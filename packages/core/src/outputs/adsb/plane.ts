/** One aircraft. TP ExtLibs/Utilities/adsb.cs PointLatLngAltHdg. */
import { ADSB_EMITTER_TYPE, MAV_COLLISION_THREAT_LEVEL } from '../../mavlink/generated/enums.ts'
import { newpos, type LatLngAlt } from '../../mission/geodesy.ts'

/** 'receiver' is one of the user's own, 'vehicle' the MAVLink vehicle's */
export type PlaneSource = 'api' | 'receiver' | 'vehicle'
export interface Plane extends LatLngAlt {
  /** The ICAO address: six hexadecimal digits */
  id: string
  callsign: string
  /** Degrees. It stands for nothing when `trackKnown` is false. */
  heading: number
  trackKnown: boolean
  /** m/s, up positive */
  speed: number
  verticalSpeed: number
  /** The digits as they are said: 1200 is 1200 */
  squawk: number
  /** The wake category, such as A3, and the type, such as B738 */
  category: string
  type: string
  onGround: boolean
  threat: MAV_COLLISION_THREAT_LEVEL
  source: PlaneSource
  /** When it was last received, and when it was where it says; ms since 1970 */
  time: number
  positionTime: number
  /** Something the vehicle's object avoidance sees, and how large it is (m): ArduPilot's OA_DB, shown as a circle. */
  obstacle?: number | undefined
}
export type PlaneUpdate = Partial<Omit<Plane, 'id' | 'source' | 'time' | 'threat'>> & { id: string }

export const icao = (v: number | string): string =>
  typeof v === 'number' ? v.toString(16).toUpperCase().padStart(6, '0') : v.trim().replace(/^~/, '').toUpperCase().padStart(6, '0')

/** Longest a position is carried forward, in seconds */
export const MAX_PREDICT = 10
/** TP drops a plane so long after it was last heard, and an obstacle after 10 s. */
export const KEEP_SECONDS = 30
export const KEEP_OBSTACLE_SECONDS = 10

/**
 * Where it should be at a time: carried from its last position along its track, so that the maps move smoothly between two updates.
 * One on the ground, without a track or standing still stays where it was reported.
 */
export function predict(p: Pick<Plane, 'lat' | 'lng' | 'alt' | 'heading' | 'speed' | 'verticalSpeed' | 'onGround' | 'trackKnown' | 'time' | 'positionTime'>, at: number): LatLngAlt {
  const here = { lat: p.lat, lng: p.lng, alt: p.alt }
  const dt = Math.min((at - (p.positionTime || p.time)) / 1000, MAX_PREDICT)
  if (p.onGround || !p.trackKnown || p.speed <= 0 || !(dt > 0) || !(p.positionTime || p.time)) return here
  return { ...newpos(here, p.heading, p.speed * dt), alt: p.alt + p.verticalSpeed * dt }
}

const E = ADSB_EMITTER_TYPE
/** MAVLink's number for each wake category, and TP's name for it */
const categories: Record<string, readonly [number, string]> = {
  A0: [E.NO_INFO, 'No Info'], A1: [E.LIGHT, 'Light'], A2: [E.SMALL, 'Small'], A3: [E.LARGE, 'Large'], A4: [E.HIGH_VORTEX_LARGE, 'High Vortex Large'],
  A5: [E.HEAVY, 'Heavy'], A6: [E.HIGHLY_MANUV, 'Highly Maneuverable'], A7: [E.ROTOCRAFT, 'Rotorcraft'],
  B0: [E.UNASSIGNED, 'Unassigned'], B1: [E.GLIDER, 'Glider'], B2: [E.LIGHTER_AIR, 'Lighter Air'], B3: [E.PARACHUTE, 'Parachute'], B4: [E.ULTRA_LIGHT, 'Ultra Light'],
  B5: [E.UNASSIGNED2, 'Unassigned'], B6: [E.UAV, 'UAV'], B7: [E.SPACE, 'Space'],
  C0: [E.UNASSGINED3, 'Unassigned'], C1: [E.EMERGENCY_SURFACE, 'Emergency Surface'], C2: [E.SERVICE_SURFACE, 'Service Surface'], C3: [E.POINT_OBSTACLE, 'Point Obstacle'],
  C4: [E.NO_INFO, 'Cluster Obstacle'], C5: [E.NO_INFO, 'Line Obstacle'], C6: [E.NO_INFO, 'Unassigned'], C7: [E.NO_INFO, 'Unassigned'],
}
export const emitterOf = (category: string): number => categories[category]?.[0] ?? E.NO_INFO
export const categoryName = (category: string): string => categories[category]?.[1] ?? category
export const categoryOf = (emitter: number): string => Object.entries(categories).find(([, [e]]) => e === emitter)?.[0] ?? ''
