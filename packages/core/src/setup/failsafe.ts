/** What each failsafe goes by, under the first of its names the vehicle has. TP ConfigFailSafe.cs. */
import type { ParamValues } from './types.ts'

export const failsafeNames = {
  lowVoltage: ['LOW_VOLT', 'FS_BATT_VOLTAGE', 'BATT_LOW_VOLT'], lowCapacity: ['FS_BATT_MAH', 'BATT_LOW_MAH'], lowTimer: ['BATT_LOW_TIMER'], lowAction: ['BATT_FS_LOW_ACT', 'FS_BATT_ENABLE'],
  criticalVoltage: ['BATT_CRT_VOLT'], criticalCapacity: ['BATT_CRT_MAH'], criticalAction: ['BATT_FS_CRT_ACT'],
  throttleEnable: ['FS_THR_ENABLE', 'THR_FAILSAFE'], throttleValue: ['FS_THR_VALUE', 'THR_FS_VALUE'], throttleAction: ['THR_FS_ACTION'],
  both: ['FS_ACTION', 'FS_LONG_ACTN'], shortTimeout: ['FS_SHORT_TIMEOUT'], shortAction: ['FS_SHORT_ACTN'], longTimeout: ['FS_LONG_TIMEOUT'], timeout: ['FS_TIMEOUT'],
  groundEnable: ['FS_GCS_ENABLE', 'FS_GCS_ENABL'], groundTimeout: ['FS_GCS_TIMEOUT'],
} as const
export type FailsafeSetting = keyof typeof failsafeNames
export const nameOf = (p: ParamValues, what: FailsafeSetting): string | undefined => failsafeNames[what].find((n) => p.has(n))
export interface Moment { at: string; text: string }
/** What the vehicle's own settings say happens when the radio or the ground station is lost. `option`: what a parameter's value is called. */
export function whatHappens(p: ParamValues, lost: 'battery' | 'radio' | 'ground', option: (param: string) => string | undefined): { title: string; moments: Moment[]; warnings: string[] } {
  const value = (w: FailsafeSetting) => { const n = nameOf(p, w); return n === undefined ? undefined : p.get(n)!.value }
  const action = (w: FailsafeSetting) => { const n = nameOf(p, w); return (n && option(n)) ?? 'nothing' }
  const s = (v: number) => `${Number(v.toFixed(2))} s`
  const warnings: string[] = [], chosen: string[] = []
  const then = (w: FailsafeSetting) => { const a = action(w); chosen.push(a); return a }
  let title: string, moments: Moment[]
  if (lost === 'battery') {
    title = 'Battery'
    const step = (volt: FailsafeSetting, mah: FailsafeSetting, act: FailsafeSetting): Moment[] => {
      const v = value(volt) ?? 0, m = value(mah) ?? 0
      return v <= 0 && m <= 0 ? [] : [{ at: v > 0 ? `${Number(v.toFixed(2))} V` : `${m} mAh`, text: `${v > 0 && m > 0 ? `Or ${m} mAh left. ` : ''}Then: ${then(act)}.` }]
    }
    moments = [...step('lowVoltage', 'lowCapacity', 'lowAction'), ...step('criticalVoltage', 'criticalCapacity', 'criticalAction')]
    if (moments.length === 0) moments = [{ at: 'never', text: 'It does nothing for the battery: no voltage or capacity is set.' }]
  } else {
    const ground = lost === 'ground', enable: FailsafeSetting = ground ? 'groundEnable' : 'throttleEnable'
    title = ground ? 'Ground station' : 'Radio'
    if (!value(enable)) moments = [{ at: 'never', text: `It does nothing when the ${ground ? 'ground station' : 'radio'} is lost.` }]
    else {
      const start: Moment = { at: '0 s', text: 'Nothing is heard. It carries on with what it was doing.' }
      const both = nameOf(p, 'both') !== undefined
      if (both && nameOf(p, 'longTimeout')) {
        // an ArduPlane: the ground station has only the long one
        const short = value('shortTimeout') ?? 0
        const long = value('longTimeout') ?? 0
        moments = [...(short > 0 || ground ? [start] : []), ...(ground ? [] : [{ at: s(short), text: `Then: ${then('shortAction')}.` }]), { at: s(long), text: `Still nothing. Then: ${then('both')}.` }]
      } else moments = [start, { at: s(ground ? value('groundTimeout') ?? value('timeout') ?? 5 : value('timeout') ?? 0), text: `Then: ${then(both ? 'both' : enable)}.` }]
    }
  }
  if (chosen.some((a) => /RTL/i.test(a)) && p.get('RTL_AUTOLAND')?.value === 0) warnings.push('RTL does not land by itself: RTL_AUTOLAND is 0.')
  if (p.has('FS_OPTIONS') && p.get('FS_OPTIONS')!.value !== 0) warnings.push('FS_OPTIONS makes exceptions: see it in the Full Parameter List.')
  return { title, moments, warnings }
}
