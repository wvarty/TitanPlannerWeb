/** The RC channels and the mode switch. TP RcFunction.cs, ConfigFlightModes.cs, ConfigRadioInput.cs. */
import type { ParamValues, Write } from './types.ts'

export const LEAST = 800, MOST = 2200
export const isReceived = (pulse: number | undefined): pulse is number => pulse !== undefined && pulse > LEAST && pulse < MOST
const whole = (p: ParamValues, name: string, without = 0) => Math.round(p.get(name)?.value ?? without)

export interface Sticks { roll: number; pitch: number; throttle: number; yaw: number }
export const sticksOf = (p: ParamValues): Sticks => ({ roll: whole(p, 'RCMAP_ROLL', 1), pitch: whole(p, 'RCMAP_PITCH', 2), throttle: whole(p, 'RCMAP_THROTTLE', 3), yaw: whole(p, 'RCMAP_YAW', 4) })
export const modeChannelParam = (p: ParamValues): string | undefined => ['FLTMODE_CH', 'MODE_CH'].find((n) => p.has(n))
export const modeChannel = (p: ParamValues): number => whole(p, modeChannelParam(p) ?? '')
/** What the vehicle does with a channel; empty for nothing. `optionName`: what an option's value is called. */
export function channelFunction(p: ParamValues, channel: number, rover: boolean, optionName: (param: string, value: number) => string | undefined): string {
  const s = sticksOf(p)
  if (channel === s.roll) return rover ? 'Steering' : 'Roll'
  if (channel === s.pitch) return 'Pitch'
  if (channel === s.throttle) return 'Throttle'
  if (channel === s.yaw) return 'Yaw'
  if (channel === modeChannel(p)) return 'Flight mode'
  const name = [`RC${channel}_OPTION`, `CH${channel}_OPTION`, `CH${channel}_OPT`].find((n) => p.has(n))
  const option = name ? whole(p, name) : 0
  return option === 0 ? '' : optionName(name!, option) || `Function ${option}`
}

export const modeRanges = ['Up to 1230', '1231 - 1360', '1361 - 1490', '1491 - 1620', '1621 - 1749', '1750 and up'] as const
/** Which of the six positions a pulse is, from 0; -1 with no signal. */
export const positionOf = (pulse: number | undefined): number => !isReceived(pulse) ? -1 : pulse >= 1750 ? 5 : pulse > 1620 ? 4 : pulse > 1490 ? 3 : pulse > 1360 ? 2 : pulse > 1230 ? 1 : 0
/** The mode parameter of a position, from 1, by what each firmware calls it. */
export const modeParam = (p: ParamValues, n: number): string | undefined => [`FLTMODE${n}`, `MODE${n}`, `COM_FLTMODE${n}`].find((name) => p.has(name))
const simple = ['althold', 'auto', 'autotune', 'land', 'loiter', 'ofloiter', 'poshold', 'rtl', 'sport', 'stabilize', 'flowhold', 'zigzag']
/** Whether a copter's mode can be flown in Simple or Super Simple. */
export const canBeSimple = (mode: string): boolean => simple.some((s) => mode.toLowerCase().replaceAll(/[\s_]/g, '').includes(s))
/** Where ArduPilot takes an auxiliary switch to be: the other way round on a reversed channel, if RC_OPTIONS lets it be. */
export function switchPlace(p: ParamValues, channel: number, pulse: number): 'low' | 'middle' | 'high' {
  if (pulse >= 1200 && pulse <= 1800) return 'middle'
  const reversed = whole(p, `RC${channel}_REVERSED`) === 1 && (whole(p, 'RC_OPTIONS') & 128) !== 0
  return pulse > 1800 !== reversed ? 'high' : 'low'
}
export const usualOptions = Array.from({ length: 8 }, (_, i) => `RC${i + 5}_OPTION`)
/** The list someone typed, or the usual one for none. */
export function parseOptions(text: string): string[] {
  const names = [...new Set(text.split(/[,\n\r]/).map((s) => s.trim().toUpperCase()).filter(Boolean))]
  return names.length > 0 ? names : usualOptions
}

export const CHANNELS = 16
const LOW_END = 1300, HIGH_END = 1700, LEAST_MOVE = 50
export interface Range { min: number; trim: number; max: number }
export type RadioStep = 'none' | 'move' | 'rest' | 'save'
/** The calibration as it goes: what each channel went to. `pulses` are by channel, from index 0. */
export class RadioCalibration {
  step: RadioStep = 'none'
  readonly min = Array<number>(CHANNELS).fill(3000)
  readonly max = Array<number>(CHANNELS).fill(0)
  start(): void {
    this.min.fill(3000)
    this.max.fill(0)
    this.step = 'move'
  }
  take(pulses: readonly number[]): void {
    // TP: nothing counts while the first channel isn't there
    if (this.step !== 'move' || !isReceived(pulses[0])) return
    pulses.slice(0, CHANNELS).forEach((v, i) => {
      if (!isReceived(v)) return
      this.min[i] = Math.min(this.min[i]!, v)
      this.max[i] = Math.max(this.max[i]!, v)
    })
  }
  /** channels from 1 */
  isFound(channel: number): boolean { return this.step !== 'none' && isReceived(this.min[channel - 1]) }
  wentAllTheWay(channel: number): boolean { return this.min[channel - 1]! < LOW_END && this.max[channel - 1]! > HIGH_END }
  rangeOf(channel: number, pulse: number): Range {
    const min = this.min[channel - 1]!, max = this.max[channel - 1]!
    return { min, max, trim: this.step === 'move' ? 0 : Math.min(Math.max(pulse, min), max) }
  }
  /** In the middle, but for the throttle all the way down. */
  isAtRest(channel: number, pulse: number, throttle: boolean, reversed: boolean): boolean {
    const min = this.min[channel - 1]!, max = this.max[channel - 1]!
    return Math.abs(pulse - (throttle ? reversed ? max : min : (min + max) / 2)) < 100
  }
  /** The channels that moved, and what to write of each. */
  writes(pulses: readonly number[]): { channel: number; writes: Write[] }[] {
    return this.min.flatMap((min, i) => {
      const max = this.max[i]!
      // a channel that isn't received just now has no rest to save: TP saves its least
      if (max - min < LEAST_MOVE || !isReceived(pulses[i])) return []
      const { trim } = { trim: Math.min(Math.max(pulses[i], min), max) }
      return [{ channel: i + 1, writes: [{ name: `RC${i + 1}_MIN`, value: min }, { name: `RC${i + 1}_MAX`, value: max }, { name: `RC${i + 1}_TRIM`, value: trim }] }]
    })
  }
}
/** The sticks by their names and the rest by their numbers. */
export function channelNames(p: ParamValues, channels: readonly number[], nameOf: (channel: number) => string): string {
  const s = Object.values(sticksOf(p)) as number[]
  const others = channels.filter((c) => !s.includes(c))
  return [...channels.filter((c) => s.includes(c)).map(nameOf), ...(others.length > 0 ? [`${others.length === 1 ? 'channel' : 'channels'} ${others.join(', ')}`] : [])].join(', ')
}
