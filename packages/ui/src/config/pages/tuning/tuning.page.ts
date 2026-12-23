import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'

const tuning = (name: 'PlaneTuning' | 'CopterTuning' | 'RoverTuning') => lazy<object>(() => import('./TuningView.tsx').then((m) => ({ default: m[name] })))
const is = (...firmware: string[]): Page['shown'] => (c) => c.connected && c.firmware !== undefined && firmware.includes(c.firmware)
const gains = 'PID gains rate roll pitch yaw'
/** TP SoftwareConfig.cs, its order and conditions. GeoFence is 10, Onboard OSD 60, MAVFtp 70, the full list 80. */
export const pages: Page[] = [
  { id: 'simple-tuning', title: 'Basic Tuning', order: 20, display: 'displayBasicTuning', shown: is('ArduCopter2'), keywords: 'sensitivity feel hover throttle', View: lazy(() => import('./simple.tsx').then((m) => ({ default: m.SimpleTuning }))) },
  { id: 'copter-tuning', title: 'Extended Tuning', order: 30, display: 'displayExtendedTuning', shown: is('ArduCopter2'), keywords: `${gains} notch filter ATC_RAT PSC`, View: tuning('CopterTuning') },
  { id: 'plane-tuning', title: 'Basic Tuning', order: 20, display: 'displayBasicTuning', shown: is('ArduPlane'), keywords: `${gains} TECS L1 airspeed throttle`, View: tuning('PlaneTuning') },
  { id: 'qp-tuning', title: 'VTOL Tuning', order: 30, display: 'displayExtendedTuning', shown: (c) => is('ArduPlane')!(c) && (c.params.get('Q_ENABLE')?.value ?? 0) !== 0, keywords: `${gains} quadplane QP Extended Tuning Q_A_RAT`, View: tuning('CopterTuning') },
  { id: 'rover-tuning', title: 'Basic Tuning', order: 20, display: 'displayBasicTuning', shown: is('ArduRover'), keywords: 'steering speed throttle', View: tuning('RoverTuning') },
  { id: 'tracker-tuning', title: 'Extended Tuning', order: 30, display: 'displayExtendedTuning', shown: is('ArduTracker'), keywords: 'antenna tracker servo', View: lazy(() => import('./tracker.tsx').then((m) => ({ default: m.TrackerTuning }))) },
  { id: 'ateryx-sensors', title: 'Ateryx Zero Sensors', order: 92, shown: is('Ateryx'), View: lazy(() => import('./ateryx.tsx').then((m) => ({ default: m.AteryxSensors }))) },
  { id: 'ateryx-pids', title: 'Ateryx Pids', order: 94, shown: is('Ateryx'), keywords: gains, View: lazy(() => import('./ateryx.tsx').then((m) => ({ default: m.AteryxPids }))) },
]
