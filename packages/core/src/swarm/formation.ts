/** Holding a station beside a leader. TP Swarm/Formation.cs. */
import { fromAxisAngle, multiply, wrap180, type Quat } from '../camera/rotation.ts'
import { bearingOf, DEG, distanceOf, gpsOffset, newpos, type LatLngAlt } from '../mission/geodesy.ts'
import { heightFor, type Craft, type CraftState } from './craft.ts'

/** Meters to the right of the leader, ahead of it and above it. */
export interface Offset { x: number; y: number; z: number }

/** The station of an offset, its height above the follower's home. */
export function stationOf(leader: CraftState, offset: Offset, follower: CraftState): LatLngAlt {
  const c = Math.cos(leader.yaw * DEG), s = Math.sin(leader.yaw * DEG)
  const at = gpsOffset(leader, offset.x * c + offset.y * s, offset.y * c - offset.x * s)
  return { lat: at.lat, lng: at.lng, alt: heightFor(leader.alt, leader, follower) + offset.z }
}
/** Where a vehicle is of a leader now. TP FormationControl.getOffsetFromLeader; ours has the height too, which TP's "Update Pos" set to 0. */
export function offsetOf(leader: CraftState, follower: CraftState): Offset {
  const d = distanceOf(leader, follower)
  const bearing = (bearingOf(leader, follower) - leader.yaw) * DEG
  return { x: d * Math.sin(bearing), y: d * Math.cos(bearing), z: heightFor(follower.alt, follower, leader) - leader.alt }
}
/** Followers with no place yet: in a line to the right, 10 m apart, at places nobody has. TP had 1 m. */
export function freeOffset(taken: readonly Offset[]): Offset {
  for (let x = 10; ; x += 10) if (!taken.some((o) => Math.hypot(o.x - x, o.y) < 5 && Math.abs(o.z) < 5)) return { x, y: 0, z: 0 }
}
/** The first two that would fly in one place, the leader (at 0,0,0) included. */
export function sharedPlace(places: readonly { key: string; offset: Offset }[], apart = 2): [string, string] | undefined {
  for (const [i, a] of places.entries())
    for (const b of places.slice(i + 1)) if (Math.hypot(a.offset.x - b.offset.x, a.offset.y - b.offset.y, a.offset.z - b.offset.z) < apart) return [a.key, b.key]
  return undefined
}

/** TP PID, of ArduPilot's AC_PID: the input goes through a low-pass filter, the integral is bounded. */
export class Pid {
  #input: number | undefined
  #change = 0
  #sum = 0
  readonly #k: { p: number; i: number; d: number; imax: number; dt: number }
  readonly #alpha: number
  constructor(k: { p: number; i: number; d: number; imax: number; dt: number; hz: number }) {
    this.#k = k
    this.#alpha = k.dt / (k.dt + 1 / (2 * Math.PI * k.hz))
  }
  next(input: number, holdSum = false): number {
    const { p, i, d, imax, dt } = this.#k
    const change = this.#input === undefined ? 0 : this.#alpha * (input - this.#input)
    this.#input = this.#input === undefined ? input : this.#input + change
    this.#change = change / dt
    this.#sum = holdSum ? 0 : clamp(this.#sum + this.#input * i * dt, -imax, imax)
    return this.#input * p + this.#sum + this.#change * d
  }
}
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v))
/** TP Quaternion.from_euler312: yaw, then roll, then pitch. */
export const fromEuler312 = (roll: number, pitch: number, yaw: number): Quat => multiply(multiply(fromAxisAngle([0, 0, 1], yaw), fromAxisAngle([1, 0, 0], roll)), fromAxisAngle([0, 1, 0], pitch))

export interface PlaneAttitude { q: Quat; thrust: number; roll: number; pitch: number }
/** A plane has no position control in Guided that could hold a station, so this steers it by attitude and thrust. */
export class PlaneStation {
  readonly #pitch = new Pid({ p: 1, i: 0.03, d: 0.02, imax: 10, hz: 20, dt: 0.1 })
  readonly #thrust = new Pid({ p: 0.01, i: 0.001, d: 0, imax: 0.5, hz: 20, dt: 0.1 })

  next(me: CraftState, target: LatLngAlt, leader: CraftState, offset: Offset): PlaneAttitude {
    const away = distanceOf(me, target)
    // points behind and ahead of the station, along the leader's course: to join it from behind, and to fly along it
    const behind = newpos(target, leader.yaw, away * -0.25)
    const ahead = newpos(target, leader.yaw, 10 + away)
    const near = away < 100
    const course = bearingOf(me, near ? ahead : behind)
    const toTarget = bearingOf(me, target)
    // the station is behind it: it has to slow down
    const passed = near && Math.abs(wrap180(toTarget - course)) > 45
    const along = passed ? -away : away

    const steer = wrap180(bearingOf(me, away < 30 ? ahead : away > 100 ? behind : target) - me.yaw)
    let roll = 0
    if (Math.abs(steer) < 85) {
      // the circle through both, tangent to its course, averaged with the one that the leader's turn gives the station
      const inside = 90 - Math.abs(steer)
      const circle = (Math.max(away, 40) / Math.sin((180 - inside * 2) * DEG)) * Math.sin(inside * DEG)
      const radius = (Math.abs(circle) + Math.abs(leader.radius - offset.x)) / 2
      roll = Math.sign(steer) * ((me.groundspeed ** 2 / radius / 9.8) / DEG)
    }
    // TP has no limit: past half a turn the autopilot would bank to the other side
    roll = clamp((Number.isFinite(roll) ? roll : 0) + clamp(steer, -20, 20), -80, 80)
    const pitch = clamp(this.#pitch.next(target.alt - me.alt), -80, 80)
    const thrust = clamp(this.#thrust.next(along, along > 40), 0.1, 1)
    return { q: fromEuler312(roll * DEG, pitch * DEG, wrap180(course - me.yaw) * DEG), thrust, roll, pitch }
  }
}

/** One follower's next command, ten times a second. Gives how far it is from its station. */
export function holdStation(craft: Craft, leader: Craft, offset: Offset, stations: Map<string, PlaneStation>): number {
  const me = craft.now, lead = leader.now
  const target = stationOf(lead, offset, me)
  if (craft.plane) {
    let station = stations.get(craft.key)
    if (!station) stations.set(craft.key, (station = new PlaneStation()))
    const { q, thrust } = station.next(me, target, lead, offset)
    craft.attitude(q, thrust)
  } else {
    craft.goTo(target, { x: lead.vx, y: lead.vy, z: lead.vz })
    if (Math.abs(wrap180(me.yaw - lead.yaw)) > 3) craft.face(lead.yaw)
  }
  return distanceOf(me, target)
}
