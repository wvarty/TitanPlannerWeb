/** What the vehicle gets from a joystick: TP JoystickBase.cs mainloop, pickchannel, Expo and getButtonState. */
import { CHANNELS, noChannel, type Axis, type JoyButton, type JoyConfig } from './config.ts'

/** One reading. Axes are 0 to 65535, as DirectInput gives them to TP. */
export interface Reading {
  axes: Partial<Record<Axis, number>>
  /** the hat, in degrees from up, clockwise; -1 when it is let go */
  hat: number
  buttons: readonly boolean[]
}
export interface Options {
  elevons: boolean
  manual: boolean
}
/** a parameter of the vehicle */
export type Param = (name: string) => number | undefined

export const MIN_RATE = 25, MAX_RATE = 100, DEFAULT_RATE = 50
export const clampRate = (hz: number): number => Math.max(MIN_RATE, Math.min(MAX_RATE, Math.round(hz)))

const MAX = 65535
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
const map = (x: number, inMin: number, inMax: number, outMin: number, outMax: number) => ((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin

/** TP Expo: `input` is -500 to 500. Above 0 it is softer around the middle. */
export function expo(input: number, percent: number, min: number, max: number, mid: number): number {
  const linear = input >= 0 ? map(input, 0, 500, mid, max) : map(input, -500, 0, min, mid)
  const factor = input > 250 ? 500 - input : input < -250 ? -500 - input : input
  return linear - (factor * percent) / 100
}

export class JoystickEngine {
  config: JoyConfig
  options: Options
  /** a hat pushed and held moves its channel a step at each reading */
  #upDown = 32767
  #leftRight = 32767
  readonly #custom: [number | undefined, number | undefined] = [undefined, undefined]
  #down: boolean[] | undefined

  constructor(config: JoyConfig, options: Options) {
    this.config = config
    this.options = options
  }

  /** The channels for a reading, [0] being channel 1. `null` for one that has no axis and is left to the transmitter. */
  channels(r: Reading, param: Param): (number | null)[] {
    if (r.hat >= 0) {
      const a = r.hat % 360
      if (a > 270 || a < 90) this.#upDown += 500
      if (a > 90 && a < 270) this.#upDown -= 500
      if (a > 0 && a < 180) this.#leftRight += 500
      if (a > 180) this.#leftRight -= 500
      this.#upDown = clamp(this.#upDown, 0, MAX)
      this.#leftRight = clamp(this.#leftRight, 0, MAX)
    }
    for (const b of this.config.buttons) {
      const n = b.function === 'Button_axis0' ? 0 : b.function === 'Button_axis1' ? 1 : undefined
      if (n === undefined || b.buttonno < 0) continue
      if (r.buttons[b.buttonno]) this.#custom[n] = b.p2
      // let go just now, or not pressed yet: TP has the channel at its maximum until the first press
      else if (this.#custom[n] === undefined || this.#down?.[b.buttonno]) this.#custom[n] = b.p1
    }
    const of = (n: number) => this.config.channels[n] ?? noChannel
    const out = Array.from({ length: CHANNELS }, (_, i) => (of(i + 1).axis === 'None' ? null : this.#pick(i + 1, r, param, of(i + 1).reverse)))
    if (this.options.elevons) {
      const roll = this.#pick(1, r, param, false), pitch = this.#pick(2, r, param, false)
      const half = (reversed: boolean, sum: number) => Math.trunc((reversed ? -sum : sum) / 2) + 1500
      if (out[0] !== null) out[0] = half(of(1).reverse, pitch - 1500 - (roll - 1500))
      if (out[1] !== null) out[1] = half(of(2).reverse, pitch - 1500 + (roll - 1500))
    }
    return out
  }

  #pick(n: number, r: Reading, param: Param, reverse: boolean): number {
    const { axis, expo: percent } = this.config.channels[n] ?? noChannel
    if (axis === 'UINT16_MAX') return MAX
    let min = param(`RC${n}_MIN`) ?? 1000, max = param(`RC${n}_MAX`) ?? 2000, trim = param(`RC${n}_TRIM`) ?? 1500
    if (this.options.manual) [min, max, trim] = [-1000, 1000, 0]
    if (n === 3) trim = Math.trunc((min + max) / 2)
    const range = Math.abs(max - min) || 1
    const custom = (v: number | undefined) => (v === undefined ? MAX / 2 : clamp(((v - min) / range) * MAX, 0, MAX))
    const raw = axis === 'None' ? 32767
      : axis === 'Pass' ? ((trim - min) / range) * MAX
      : axis === 'Hatud1' ? this.#upDown
      : axis === 'Hatlr2' ? this.#leftRight
      : axis === 'Custom1' ? custom(this.#custom[0])
      : axis === 'Custom2' ? custom(this.#custom[1])
      : r.axes[axis] ?? 32767
    // the trim is where the channel rests, whatever its ends: not bent, and not halfway between them
    if (axis === 'Pass') return Math.trunc(clamp(trim, min, max))
    const moved = Math.trunc(map(Math.trunc(raw), 0, MAX, -500, 500))
    return Math.trunc(clamp(expo(reverse ? -moved : moved, percent, min, max, trim), min, max))
  }

  /**
   * The slots whose button was pressed or let go since the last reading. Those already down at the first one count only
   * once they were let go and pressed again: a button held while the joystick is enabled does nothing.
   */
  pressed(r: Reading): { slot: JoyButton; down: boolean }[] {
    const was = this.#down
    this.#down = [...r.buttons]
    if (!was) return []
    return this.config.buttons.flatMap((slot) => {
      const down = r.buttons[slot.buttonno] ?? false
      return slot.buttonno >= 0 && down !== (was[slot.buttonno] ?? false) ? [{ slot, down }] : []
    })
  }
}

/** The axis that traveled furthest, if that is more than the threshold, else a hat that moved. TP MostMovedAxis. */
export function mostMovedAxis(travel: ReadonlyMap<Axis, { min: number; max: number }>, threshold: number): Axis {
  let best: Axis = 'None', far = 0, hat: Axis = 'None'
  for (const [axis, { min, max }] of travel) {
    const by = max - min
    if (axis === 'Hatud1' || axis === 'Hatlr2') {
      if (by !== 0) hat = axis
    } else if (by > far) [best, far] = [axis, by]
  }
  return far > threshold ? best : hat
}
