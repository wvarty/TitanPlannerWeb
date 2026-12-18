/** The vehicle's pose between telemetry updates. TP Scene/VehicleTracker.cs and SimpleKalmanFilter.cs. */
import { project, type LatLngAlt } from '../mission/geodesy.ts'
import { fromEuler, pitchedUp, TailsitterFrame, toEuler, type Expect } from './attitude.ts'
import type { WorldFrame } from './frame.ts'

const turn360 = (a: number): number => ((a % 360) + 360) % 360
const turn180 = (a: number): number => {
  const t = turn360(a)
  return t > 180 ? t - 360 : t
}

/** Position and velocity, with less gain the closer the prediction was. */
export class Kalman {
  #x = 0
  #v = 0
  #p = [1, 0, 0, 1]
  #last: number | undefined
  readonly #q: number
  readonly #r: number
  /** A lower q is smoother; a higher r trusts what is measured less. */
  constructor(q: number, r: number) {
    this.#q = q
    this.#r = r
  }
  get value(): number {
    return this.#x
  }
  reset(value: number): void {
    this.#x = value
    this.#v = 0
    this.#p = [1, 0, 0, 1]
    this.#last = undefined
  }
  /** Moves the estimate and keeps its rate and certainty. */
  shift(by: number): void {
    this.#x += by
  }
  /** `now` in ms */
  update(measured: number, now: number): number {
    const dt = this.#last === undefined ? 0.033 : Math.max(0.001, Math.min(0.5, (now - this.#last) / 1000))
    this.#last = now
    const [p00, p01, p10, p11] = this.#p as [number, number, number, number]
    const x = this.#x + this.#v * dt
    const a = p00 + dt * (p10 + p01) + dt * dt * p11 + this.#q * dt
    const b = p01 + dt * p11
    const c = p10 + dt * p11
    const d = p11 + this.#q * 3 * dt
    const off = measured - x
    const trust = Math.abs(off) < 1 ? 0.3 + 0.7 * Math.abs(off) : 1
    const k0 = (a / (a + this.#r)) * trust
    const k1 = (c / (a + this.#r)) * trust
    this.#x = x + k0 * off
    this.#v = Math.max(-500, Math.min(500, this.#v + k1 * off))
    this.#p = [(1 - k0) * a, (1 - k0) * b, c - k1 * a, d - k1 * b]
    return this.#x
  }
  /** Degrees, the short way round. Returns 0 to 360. */
  updateAngle(measured: number, now: number): number {
    return turn360(this.update(this.#x + turn180(measured - this.#x), now))
  }
}

/** What a vehicle reports */
export interface Fix {
  /** altitude above sea level */
  position: LatLngAlt
  /** when, in the clock `update` is given */
  time: number
  /** m/s north, east, down */
  velocity: { x: number; y: number; z: number }
  roll: number
  pitch: number
  yaw: number
  navBearing: number
  /** the course over the ground */
  gpsHeading: number
  armed: boolean
}
/** For a vehicle that is one. `hoverAngle`: 90 and Q_TRIM_PITCH */
export interface Tailsitter { expect: Expect; hoverAngle: number }

/** Longest a fix is carried on by its velocity, in ms: with the link lost the vehicle must not fly on. */
const CARRY = 2000
/** A fix this far from where the vehicle is drawn is jumped to. */
const JUMP = 100
/** The airframe's pitch in the model's frame: past it the frame moves on by 90°, as near straight up roll and yaw can't be told apart. */
const FRAME_LIMIT = 60
const NOSE_UP_EASE = 0.3

/**
 * Carries the last fix along by its velocity, then filters. The position is filtered in UTM, so that moving the scene's
 * origin doesn't make the vehicle slide.
 */
export class VehicleTracker {
  readonly #east = new Kalman(0.02, 1.5)
  readonly #north = new Kalman(0.02, 1.5)
  readonly #altitude = new Kalman(0.02, 1.5)
  readonly #roll = new Kalman(0.015, 2)
  readonly #pitch = new Kalman(0.015, 2)
  readonly #yaw = new Kalman(0.015, 2.5)
  readonly #navBearing = new Kalman(0.015, 2)
  readonly #gpsHeading = new Kalman(0.015, 2)
  readonly #modelRoll = new Kalman(0.015, 2)
  readonly #modelPitch = new Kalman(0.015, 2)
  readonly #modelYaw = new Kalman(0.015, 2.5)
  readonly #tailsitter = new TailsitterFrame()
  #started = false
  #zoneVersion = -1
  #modelStarted = false
  #drawnAsReported = false
  #modelFrame = 0
  #noseUp = 0
  #lastModel = 0

  /** in the scene; z above sea level */
  x = 0
  y = 0
  z = 0
  /** as reported, so in the hover frame for a tailsitter that hovers */
  roll = 0
  pitch = 0
  yaw = 0
  navBearing = 0
  gpsHeading = 0
  /** The model's: it is turned `noseUp` about its wings, then by these. Different from the above for a tailsitter only. */
  model = { roll: 0, pitch: 0, yaw: 0, noseUp: 0 }

  /** The next fix is gone straight to. */
  reset(): void {
    this.#started = this.#modelStarted = this.#drawnAsReported = false
  }

  /**
   * With `smooth` off it is as it last arrived. Disarmed the position isn't eased either, so that a first fix, or the GPS
   * settling, doesn't send the view gliding across the map.
   */
  update(frame: WorldFrame, fix: Fix, ground: number, smooth: boolean, now: number, tailsitter?: Tailsitter): void {
    const { roll, pitch, yaw } = fix
    if (!smooth) {
      Object.assign(this, frame.toLocal(fix.position.lat, fix.position.lng), { roll, pitch, yaw, navBearing: fix.navBearing, gpsHeading: fix.gpsHeading })
      this.z = Math.max(fix.position.alt, ground + 1)
      this.#started = false
      return this.#updateModel(fix, false, now, tailsitter)
    }
    const at = project(fix.position, fix.velocity, Math.max(0, Math.min(CARRY, now - fix.time)) / 1000)
    const local = frame.toLocal(at.lat, at.lng)
    const east = local.x + frame.originE
    const north = local.y + frame.originN
    const first = !this.#started || frame.zoneVersion !== this.#zoneVersion
    if (first) {
      this.#roll.reset(roll)
      this.#pitch.reset(pitch)
      this.#yaw.reset(yaw)
      this.#navBearing.reset(fix.navBearing)
      this.#gpsHeading.reset(fix.gpsHeading)
      this.#started = true
      this.#zoneVersion = frame.zoneVersion
    }
    if (first || !fix.armed || Math.hypot(east - this.#east.value, north - this.#north.value) > JUMP) {
      this.#east.reset(east)
      this.#north.reset(north)
      this.#altitude.reset(at.alt)
    }
    this.x = this.#east.update(east, now) - frame.originE
    this.y = this.#north.update(north, now) - frame.originN
    // on the ground the altitude often reads below it
    this.z = Math.max(this.#altitude.update(at.alt, now), ground + 1)
    this.roll = this.#roll.updateAngle(roll, now)
    this.pitch = this.#pitch.updateAngle(pitch, now)
    this.yaw = this.#yaw.updateAngle(yaw, now)
    this.navBearing = this.#navBearing.updateAngle(fix.navBearing, now)
    this.gpsHeading = this.#gpsHeading.updateAngle(fix.gpsHeading, now)
    this.#updateModel(fix, true, now, tailsitter)
  }

  /**
   * A tailsitter's airframe is smoothed as Euler angles in a frame turned #modelFrame nose up from it, which moves on by 90°
   * when its pitch in it gets too steep. The model is drawn turned back by noseUp, which eases to #modelFrame: when the
   * airframe is taken to have turned without the attitude showing it, the model turns there.
   */
  #updateModel({ roll, pitch, yaw }: Fix, smooth: boolean, now: number, tailsitter?: Tailsitter): void {
    if (!tailsitter) {
      this.#tailsitter.clear()
      this.#modelStarted = false
      this.#drawnAsReported = true
      this.model = { roll: this.roll, pitch: this.pitch, yaw: this.yaw, noseUp: 0 }
      return
    }
    const turned = this.#tailsitter.update(tailsitter.expect, tailsitter.hoverAngle, roll, pitch, yaw, now)
    // the airframe is the report turned this far nose up
    const reported = this.#tailsitter.hover ? tailsitter.hoverAngle : 0
    if (!smooth) {
      this.model = { roll, pitch, yaw, noseUp: reported }
      this.#modelStarted = this.#drawnAsReported = false
      return
    }
    const read = () => toEuler(pitchedUp(fromEuler(roll, pitch, yaw), reported - this.#modelFrame))
    let at
    if (!this.#modelStarted) {
      this.#modelFrame = reported
      at = read()
      if (Math.abs(at.pitch) > FRAME_LIMIT) {
        this.#modelFrame += at.pitch > 0 ? 90 : -90
        at = read()
      }
      this.#modelRoll.reset(at.roll)
      this.#modelPitch.reset(at.pitch)
      this.#modelYaw.reset(at.yaw)
      // drawn as reported until it was known for a tailsitter, the model turns from there; otherwise it starts there
      this.#noseUp = this.#drawnAsReported ? this.#modelFrame - reported : this.#modelFrame
      this.#drawnAsReported = false
      this.#modelStarted = true
      this.#lastModel = now
    } else {
      this.#modelFrame += turned
      at = read()
      if (Math.abs(at.pitch) > FRAME_LIMIT) {
        this.#turnFrame(at.pitch > 0 ? 90 : -90)
        at = read()
      }
    }
    const angles = {
      roll: this.#modelRoll.updateAngle(at.roll, now), pitch: this.#modelPitch.updateAngle(at.pitch, now), yaw: this.#modelYaw.updateAngle(at.yaw, now),
    }
    const dt = Math.max(0, Math.min(0.5, (now - this.#lastModel) / 1000))
    this.#lastModel = now
    this.#noseUp += (this.#modelFrame - this.#noseUp) * (1 - Math.exp(-dt / NOSE_UP_EASE))
    // a tailsitter that loops: whole turns leave the model where it is
    const turns = 360 * Math.trunc(this.#modelFrame / 360)
    this.#modelFrame -= turns
    this.#noseUp -= turns
    this.model = { ...angles, noseUp: this.#noseUp }
  }
  /** The smoothed angles go along into the new frame with their rates, so the model is drawn where it was. */
  #turnFrame(step: number): void {
    const [roll, pitch, yaw] = [this.#modelRoll.value, this.#modelPitch.value, this.#modelYaw.value]
    const to = toEuler(pitchedUp(fromEuler(roll, pitch, yaw), -step))
    this.#modelRoll.shift(turn180(to.roll - roll))
    this.#modelPitch.shift(turn180(to.pitch - pitch))
    this.#modelYaw.shift(turn180(to.yaw - yaw))
    this.#modelFrame += step
    this.#noseUp += step
  }
}
