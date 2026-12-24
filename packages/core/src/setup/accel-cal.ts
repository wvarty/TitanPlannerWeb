/** The six positions of the accelerometer calibration, as the vehicle asks for them (ACCELCAL_VEHICLE_POS). TP ConfigAccelerometerCalibration.cs. */
export const positions = [
  { pos: 1, name: 'level', short: 'Level' }, { pos: 2, name: 'on its left side', short: 'Left side' }, { pos: 3, name: 'on its right side', short: 'Right side' },
  { pos: 4, name: 'nose down', short: 'Nose down' }, { pos: 5, name: 'nose up', short: 'Nose up' }, { pos: 6, name: 'on its back', short: 'Upside down' },
] as const
export const ACCEL_SUCCESS = 16777215, ACCEL_FAILED = 16777216
/** It asks for a position every second, after calibrating its gyros for up to half a minute; longer than that without a word and it is gone. ms */
const GONE = 40_000
/** a position asked for again this soon after it was confirmed was on its way already */
const CONFIRM = 1500

export interface AccelStep {
  /** 0 until the vehicle asks for the first */
  pos: number
  /** it waits for the person to say that the vehicle is in position */
  ready: boolean
  /** the vehicle's own words, where it doesn't ask by number */
  said?: string | undefined
}
export interface AccelEnd { ok: boolean; text: string }
const ended = (ok: boolean): AccelEnd => ok
  ? { ok, text: "Calibrated. Restart the flight controller now: the vehicle won't arm until then." }
  : { ok, text: 'The calibration failed. Start it again, and hold the vehicle still in each position until it asks for the next.' }

/** Follows one calibration. Each method says how it ended, once it has. */
export class AccelCalibration {
  step: AccelStep = { pos: 0, ready: false }
  #heard: number
  #confirmed = -Infinity
  constructor(now: number) {
    this.#heard = now
  }
  /** The vehicle asks for a position every second, until it is confirmed. */
  asked(pos: number, now: number): AccelEnd | undefined {
    this.#heard = now
    if (pos === ACCEL_SUCCESS || pos === ACCEL_FAILED)
      // it goes on saying how the last calibration ended until this one is under way
      return this.step.pos === 0 ? undefined : ended(pos === ACCEL_SUCCESS)
    if (!positions.some((p) => p.pos === pos) || (pos === this.step.pos && (this.step.ready || now - this.#confirmed < CONFIRM))) return undefined
    this.step = { pos, ready: true }
    return undefined
  }
  /** What the vehicle says while it is calibrated. */
  said(text: string): AccelEnd | undefined {
    const s = text.toLowerCase()
    if (s.includes('calibration successful') || s.includes('calibration failed')) return ended(s.includes('successful'))
    if (s.includes('calibration cancelled')) return { ok: false, text: 'The vehicle was armed, which ended the calibration.' }
    // in its own words, where it doesn't ask for the positions by number
    if (this.step.pos === 0 && (s.includes('place vehicle') || s.includes('calibration'))) this.step = { pos: 0, ready: true, said: text }
    return undefined
  }
  /** The person says it is in position: it takes its reading, and asks for the next. */
  confirm(now: number): void {
    this.#confirmed = now
    this.step = { ...this.step, ready: false }
  }
  /** the vehicle's answer to the start; undefined for one that takes it */
  static refused: AccelEnd = { ok: false, text: "The vehicle didn't start the calibration. It has to be disarmed, and kept still as it starts." }
  gone(now: number): AccelEnd | undefined {
    return now - this.#heard > GONE ? { ok: false, text: 'Nothing was heard from the vehicle. Check the connection, then start again.' } : undefined
  }
}
