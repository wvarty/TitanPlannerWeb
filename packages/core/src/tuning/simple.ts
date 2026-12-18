/** Basic Tuning of a copter: a few sliders, each with the gains that go by it. TP ConfigSimplePids.cs and acsimplepids.xml. */
import type { ParamMeta } from '../params/metadata.ts'
import type { Param } from '../params/param.ts'
import { limitsOf } from './changes.ts'

export interface SimpleItem {
  readonly title: string
  readonly description: string
  readonly name: string
  /** where it usually is, of what it can be */
  readonly min: number
  readonly max: number
  /** the words at the slider's ends */
  readonly ends: readonly [string, string]
  /** what is set with it: this many times its value */
  readonly with: readonly (readonly [name: string, multiplier: number])[]
}
const sensitivity = (name: string): SimpleItem => ({
  title: 'Roll and pitch sensitivity', name: `${name}_RLL_P`, min: 0.08, max: 0.4, ends: ['Gentle', 'Sharp'],
  description: 'Slide to the right if the copter is sluggish or slide to the left if the copter is twitchy.',
  with: [[`${name}_RLL_I`, 1], [`${name}_PIT_P`, 1], [`${name}_PIT_I`, 1]],
})
const climb = (name: string, min: number, max: number): SimpleItem => ({
  title: 'Climb sensitivity', name: `${name}_P`, min, max, ends: ['Gentle', 'Sharp'],
  description: 'Slide to the right to climb more aggressively or slide to the left to climb more gently.', with: [[`${name}_I`, 2]],
})
export const SIMPLE: readonly SimpleItem[] = [
  { title: 'Roll and pitch feel', description: 'Slide to the left for a softer response to the sticks or to the right for a crisper one.', name: 'RC_FEEL_RP', min: 0, max: 100, ends: ['Soft', 'Crisp'], with: [] },
  { title: 'Roll and pitch feel', description: 'Slide to the left for a crisper response to the sticks or to the right for a softer one.', name: 'ATC_INPUT_TC', min: 0.05, max: 0.3, ends: ['Crisp', 'Soft'], with: [] },
  sensitivity('RATE'), sensitivity('ATC_RAT'),
  { title: 'Hover throttle', description: 'How much throttle is needed to maintain a steady hover.', name: 'THR_MID', min: 200, max: 800, ends: ['Less', 'More'], with: [] },
  { title: 'Hover throttle', description: 'How much throttle is needed to maintain a steady hover, from 0 to 1. The copter learns it in flight.', name: 'MOT_THST_HOVER', min: 0.2, max: 0.6, ends: ['Less', 'More'], with: [] },
  climb('THR_ACCEL', 0.3, 1), climb('ACCEL_Z', 0.3, 1), climb('PSC_ACCZ', 0.2, 0.75), climb('PSC_D_ACC', 0.02, 0.075),
]

export interface ShownSimple { item: SimpleItem; least: number; most: number; step: number; decimals: number }
/**
 * Those the vehicle has. A slider goes over the documented range, or the usual one, and as far as the vehicle's value where
 * that is outside: TP leaves such a value off a documented range.
 */
export function shownSimple(params: ReadonlyMap<string, Param>, meta: (name: string) => ParamMeta | undefined): ShownSimple[] {
  return SIMPLE.flatMap((item) => {
    const param = params.get(item.name)
    if (!param) return []
    const m = meta(item.name)
    const l = limitsOf({ row: { label: item.title, names: [item.name] }, at: 0, param, scale: 1 }, m)
    // without a documented step a hundredth is too coarse for the smallest of them
    const step = m?.increment ? l.step : item.max > 100 ? 1 : item.max < 0.1 ? 0.001 : 0.01
    return [{ item, least: Math.min(l.min ?? item.min, param.value), most: Math.max(l.max ?? item.max, param.value), step, decimals: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) }]
  })
}
/** What a slider sets, its own parameter first, of those the vehicle has. */
export const simpleWrites = (item: SimpleItem, value: number, params: ReadonlyMap<string, Param>): [name: string, value: number][] =>
  ([[item.name, 1], ...item.with] as const).filter(([n]) => params.has(n)).map(([n, by]) => [n, Number((value * by).toPrecision(7))])
