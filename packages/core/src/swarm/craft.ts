/** A vehicle as a swarm sees it: where it is, and what it can be told. The link host makes one of a vehicle, a test of nothing. */
import type { Quat } from '../camera/rotation.ts'
import type { LatLngAlt } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'

/** SI, degrees; `alt` is above its own home, the velocity is north, east and down. */
export interface CraftState extends LatLngAlt {
  home: LatLngAlt
  yaw: number
  /** of its turn, below zero to the left */
  radius: number
  groundspeed: number
  vx: number
  vy: number
  vz: number
  armed: boolean
  mode: string
}
export interface Velocity { x: number; y: number; z: number }
/** What needs an answer gives why the vehicle didn't do it, or undefined. */
export interface Craft {
  readonly key: string
  readonly name: string
  readonly plane: boolean
  readonly now: CraftState
  /** ms since it was last heard */
  silent(): number
  /** asks for its position this many times a second */
  positions(hz: number): void
  goTo(p: LatLngAlt, velocity: Velocity): void
  waypoint(p: LatLngAlt): Promise<string | undefined>
  attitude(q: Quat, thrust: number): void
  face(yaw: number): void
  setMode(name: string): Promise<string | undefined>
  arm(): Promise<string | undefined>
  takeoff(alt: number): Promise<string | undefined>
  param(name: string): number | undefined
  setParam(name: string, value: number): Promise<string | undefined>
  mission(): MissionItem[]
}
export const STOPPED: Velocity = { x: 0, y: 0, z: 0 }
export const placed = (p: { lat: number; lng: number }): boolean => p.lat !== 0 || p.lng !== 0
/** A leader nothing was heard of for this long leads no longer: TP keeps on sending its last place. */
export const LOST = 5000

/** Thrown to end a run; its text is what the user reads. */
export class SwarmEnd extends Error {}
/** A height above one vehicle's home as a height above another's. TP sends it as it is, wrong by the difference of the two grounds. */
export const heightFor = (alt: number, of: CraftState, to: CraftState): number => (placed(of.home) && placed(to.home) ? alt + of.home.alt - to.home.alt : alt)
