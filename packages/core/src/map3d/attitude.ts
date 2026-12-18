/** Which way up a tailsitter is. TP Scene/TailsitterFrame.cs. */

/** A body to north-east-down rotation, by row. */
export type Rotation = readonly number[]
const RAD = Math.PI / 180

/** From ArduPilot's Euler angles (yaw, then pitch, then roll), in degrees. */
export function fromEuler(roll: number, pitch: number, yaw: number): Rotation {
  const cr = Math.cos(roll * RAD), sr = Math.sin(roll * RAD)
  const cp = Math.cos(pitch * RAD), sp = Math.sin(pitch * RAD)
  const cy = Math.cos(yaw * RAD), sy = Math.sin(yaw * RAD)
  return [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy, cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy, -sp, sr * cp, cr * cp]
}
export function toEuler(m: Rotation): { roll: number; pitch: number; yaw: number } {
  return { roll: Math.atan2(m[7]!, m[8]!) / RAD, pitch: -Math.asin(Math.max(-1, Math.min(1, m[6]!))) / RAD, yaw: Math.atan2(m[3]!, m[0]!) / RAD }
}
/** Turned nose up by so many degrees about its own wings. */
export function pitchedUp(m: Rotation, angle: number): Rotation {
  const c = Math.cos(angle * RAD), s = Math.sin(angle * RAD)
  return [0, 3, 6].flatMap((r) => [m[r]! * c - m[r + 2]! * s, m[r + 1]!, m[r]! * s + m[r + 2]! * c])
}
/** The degrees of the turn from one to the other. */
export function between(m: Rotation, n: Rotation): number {
  const trace = m.reduce((sum, v, i) => sum + v * n[i]!, 0)
  return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) / RAD
}

/** The frame a vehicle's state says its attitude is in. `either`: its mode flies both, so the attitude decides. */
export type Expect = 'wing' | 'hover' | 'either'

// Turning less than NEAR from one report to the next read in the other frame, and more than FAR read in the one it was in,
// is the frame changing: only a real turn of more than FAR between two reports could pass for it.
const NEAR = 35
const FAR = 55
/** How long the state can say the other frame with no change seen in the attitude: longer than a transition takes. */
export const SETTLE_MS = 5000

/**
 * ArduPlane reports a tailsitter's attitude in the hover frame while it flies as a multicopter (the airframe turned nose
 * down about its wings by 90° and Q_TRIM_PITCH, so level while it hangs nose up) and in the airframe's own on the wing. The
 * frame changes at the end of a transition, after the mode has, so the change is found in the attitude: from one report to
 * the next it turns by the hover frame's angle while the airframe, read in the other frame, has hardly moved.
 */
export class TailsitterFrame {
  #hover = false
  #seen = false
  #angle = 0
  #last = { roll: 0, pitch: 0, yaw: 0 }
  #airframe: Rotation = []
  #disagreeSince: number | undefined
  get hover(): boolean {
    return this.#hover
  }
  clear(): void {
    this.#seen = this.#hover = false
    this.#disagreeSince = undefined
  }
  /**
   * Takes a report, in degrees; `angle` is the hover frame's, nose down from the airframe. Returns the degrees the airframe
   * was turned nose up when the frame was changed because the state said so for long enough, without the attitude showing it.
   */
  update(expect: Expect, angle: number, roll: number, pitch: number, yaw: number, now: number): number {
    const remember = () => {
      this.#angle = angle
      this.#last = { roll, pitch, yaw }
      this.#airframe = pitchedUp(fromEuler(roll, pitch, yaw), this.#hover ? angle : 0)
    }
    if (!this.#seen) {
      this.#hover = expect === 'hover'
      this.#seen = true
      this.#disagreeSince = undefined
      remember()
      return 0
    }
    const { roll: r, pitch: p, yaw: y } = this.#last
    if (angle !== this.#angle) remember()
    else if (roll !== r || pitch !== p || yaw !== y) {
      const reported = fromEuler(roll, pitch, yaw)
      const same = between(this.#airframe, pitchedUp(reported, this.#hover ? angle : 0))
      const other = between(this.#airframe, pitchedUp(reported, this.#hover ? 0 : angle))
      const expected = expect === (this.#hover ? 'wing' : 'hover')
      if (expected ? other < same : other < NEAR && same > FAR) this.#hover = !this.#hover
      remember()
    }
    if (expect === 'either' || (expect === 'hover') === this.#hover) {
      this.#disagreeSince = undefined
      return 0
    }
    this.#disagreeSince ??= now
    if (now - this.#disagreeSince < SETTLE_MS) return 0
    this.#hover = !this.#hover
    this.#disagreeSince = undefined
    remember()
    return this.#hover ? angle : -angle
  }
}

// ArduPlane's modes that always hover (QSTABILIZE, QHOVER, QLOITER, QLAND, QAUTOTUNE, QACRO), and those that hover for some
// of what they fly (AUTO, RTL, AVOID_ADSB and GUIDED with their VTOL legs, QRTL with its approach on the wing)
const HOVER_MODES: readonly number[] = [17, 18, 19, 20, 22, 23]
const MIXED_MODES: readonly number[] = [10, 11, 14, 15, 21]
/** MAV_VTOL_STATE: the hover frame lasts from the end of the transition into hover to the end of the one out of it. */
const VTOL_STATES: Readonly<Record<number, Expect>> = { 1: 'hover', 2: 'wing', 3: 'hover', 4: 'wing' }
/** TP Map3D.Vehicles.cs TailsitterExpect. `vtolState`: while the vehicle sends EXTENDED_SYS_STATE, which is exact. */
export const expectedFrame = (mode: number, vtolState?: number): Expect =>
  VTOL_STATES[vtolState ?? 0] ?? (HOVER_MODES.includes(mode) ? 'hover' : MIXED_MODES.includes(mode) ? 'either' : 'wing')
