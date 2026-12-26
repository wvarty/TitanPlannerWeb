import type { TrackerConfig, TrackerType } from '@tgcs/core/outputs/tracker.ts'
import type { readSetting } from '../../../stores/index.ts'

type Read = typeof readSetting
type Of<T> = readonly [key: string, first: T]
export interface AxisFields { range: Of<number>; trim: Of<number>; reverse: Of<boolean>; pulses: Of<number>; center: Of<number>; speed: Of<number>; acceleration: Of<number> }
/** TP's names of the controllers, which its settings keep */
export const types: readonly { value: string; label: string; type: TrackerType }[] = [
  { value: 'Maestro', label: 'Maestro', type: 'maestro' }, { value: 'ArduTracker', label: 'ArduTracker', type: 'ardutracker' }, { value: 'DegreeTracker', label: 'DegreeTracker', type: 'degree' },
]
export const fields: { pan: AxisFields; tilt: AxisFields } = {
  pan: { range: ['Tracker_TXT_panrange', 360], trim: ['Tracker_TRK_pantrim', 0], reverse: ['Tracker_CHK_revpan', false], pulses: ['Tracker_TXT_pwmrangepan', 1000], center: ['Tracker_TXT_centerpan', 1500], speed: ['Tracker_TXT_panspeed', 100], acceleration: ['Tracker_TXT_panaccel', 5] },
  tilt: { range: ['Tracker_TXT_tiltrange', 90], trim: ['Tracker_TRK_tilttrim', 0], reverse: ['Tracker_CHK_revtilt', false], pulses: ['Tracker_TXT_pwmrangetilt', 1000], center: ['Tracker_TXT_centertilt', 1500], speed: ['Tracker_TXT_tiltspeed', 100], acceleration: ['Tracker_TXT_tiltaccel', 5] },
}
/** What the settings say, as the link host takes it. TP TrackerGeneric.cs BUT_connect_Click. */
export function trackerConfig(read: Read): TrackerConfig {
  const axis = (f: AxisFields) => ({
    range: read<number>(...f.range), trim: read<number>(...f.trim), reverse: read<boolean>(...f.reverse), pulses: read<number>(...f.pulses),
    center: read<number>(...f.center), speed: Math.trunc(read<number>(...f.speed)), acceleration: Math.trunc(read<number>(...f.acceleration)),
  })
  const name = read('Tracker_CMB_interface', 'Maestro')
  return { type: types.find((t) => t.value === name)?.type ?? 'maestro', pan: axis(fields.pan), tilt: axis(fields.tilt) }
}
