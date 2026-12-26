/**
 * The HUD between a vehicle's reports. Every number that a mark of it is drawn by is eased every frame with the filters the
 * vehicle's model on the map is eased with, each with the map's own numbers (core map3d/tracker.ts VehicleTracker; TP
 * Scene/VehicleTracker.cs and SimpleKalmanFilter.cs): the horizon turns as the model does, and the tapes, the marks on them
 * and the arrows go with it, and not in the steps the reports come in. What is only written is left as it was reported.
 */
import { Kalman } from '@tgcs/core/map3d/tracker.ts'
import type { HudData } from './data.ts'

/** an angle that goes round, 0 to 360; one about level, -180 to 180; any other number */
type Kind = 'round' | 'level' | 'plain'
const kinds = {
  roll: 'level', pitch: 'level',
  heading: 'round', groundcourse: 'round', targetHeading: 'round', azToMav: 'round', targetBearing: 'round', windDir: 'round',
  alt: 'plain', height: 'plain', targetAlt: 'plain', airspeed: 'plain', groundspeed: 'plain', targetSpeed: 'plain', accelAir: 'plain', climb: 'plain',
  verticalSpeed: 'plain', aoa: 'plain', ssa: 'plain', slip: 'plain', turnRate: 'plain', xtrackError: 'plain', windSpeed: 'plain',
} as const satisfies Partial<Record<keyof HudData, Kind>>
type Eased = keyof typeof kinds
const names = Object.keys(kinds) as Eased[]
/** 0 says there is none of these: one that comes or goes does so at once, and is not slid in from nothing */
const none: ReadonlySet<Eased> = new Set(['targetAlt', 'targetSpeed'])
/** the tracker's: the yaw, the other angles, and what is in meters */
const filter = (name: Eased): Kalman => (name === 'heading' ? new Kalman(0.015, 2.5) : kinds[name] === 'plain' ? new Kalman(0.02, 1.5) : new Kalman(0.015, 2))

const signed = (deg: number): number => (deg > 180 ? deg - 360 : deg)
/** how far two angles are apart, the short way round */
const apart = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180)
/** what is drawn is where it was reported once it is this near it, in its own unit */
const THERE = 0.02
/** a place this far from the one that is drawn is gone to at once, in meters: the tracker's */
const JUMP = 100

export class HudEase {
  readonly #filters = new Map<Eased, Kalman>(names.map((n) => [n, filter(n)]))
  /** those that have a value to go on from */
  readonly #going = new Set<Eased>()
  readonly #north = new Kalman(0.02, 1.5)
  readonly #east = new Kalman(0.02, 1.5)
  #placed = false
  #of: string | undefined

  /**
   * The data as it is drawn at `now`, in ms, and whether that is still on its way to what was reported. `of`: whose data it
   * is; another vehicle's starts where it is, not where the last one was.
   */
  update(d: HudData, now: number, of?: string): { data: HudData; moving: boolean } {
    // nothing to ease: no vehicle, or an attitude that is no number, which the HUD says in its own way
    if (!d.connected || ![d.roll, d.pitch, d.heading].every(Number.isFinite)) {
      this.#going.clear()
      this.#placed = false
      return { data: d, moving: false }
    }
    if (of !== this.#of) {
      this.#going.clear()
      this.#placed = false
      this.#of = of
    }
    const out: Partial<Record<Eased, number>> = {}
    let off = 0
    for (const name of names) {
      const k = this.#filters.get(name)!, to = d[name]
      if (!Number.isFinite(to)) {
        this.#going.delete(name)
        continue
      }
      if (!this.#going.has(name) || (none.has(name) && (to === 0 || k.value === 0))) {
        k.reset(to)
        this.#going.add(name)
      }
      const kind: Kind = kinds[name]
      const at = kind === 'plain' ? k.update(to, now) : kind === 'round' ? k.updateAngle(to, now) : signed(k.updateAngle(to, now))
      out[name] = at
      off = Math.max(off, kind === 'plain' ? Math.abs(at - to) : apart(at, to))
    }
    // its place over the ground, where it is known: the grid moves under it
    let { north, east } = d
    if (Number.isFinite(d.north) && Number.isFinite(d.east)) {
      if (!this.#placed || Math.hypot(d.north - this.#north.value, d.east - this.#east.value) > JUMP) {
        this.#north.reset(d.north)
        this.#east.reset(d.east)
        this.#placed = true
      }
      north = this.#north.update(d.north, now)
      east = this.#east.update(d.east, now)
      off = Math.max(off, Math.hypot(north - d.north, east - d.east))
    } else this.#placed = false
    return { data: { ...d, ...out, north, east }, moving: off > THERE }
  }
}
