// What SETUP's Mandatory Hardware pages see of the vehicles in fake.ts.
import type { DriveEnd } from '@tgcs/core/api/calibration.ts'
import type { linkMethods, LinkEvents } from '@tgcs/core/api/link.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { AccelEnd } from '@tgcs/core/setup/accel-cal.ts'
import { CompassTracker } from '@tgcs/core/setup/compass-cal.ts'

const list = (o: Record<string, number>, type: number): Param[] => Object.entries(o).map(([name, value]) => ({ name, value, type, defaultValue: value }))
const each = (n: number, of: (i: number) => Record<string, number>): Record<string, number> => Object.assign({}, ...Array.from({ length: n }, (_, i) => of(i + 1))) as Record<string, number>
export function setupParams(plane: boolean): Param[] {
  const functions = plane ? [4, 19, 70, 21, 4, 2, 0, 0] : [33, 34, 35, 36, 0, 0, 0, 0]
  return [
    ...list({
      ...(plane ? {} : { FRAME_CLASS: 1, FRAME_TYPE: 1, MOT_PWM_TYPE: 6, MOT_PWM_MIN: 1000, MOT_PWM_MAX: 2000, ESC_CALIBRATION: 0, SIMPLE: 2, SUPER_SIMPLE: 0, FS_THR_ENABLE: 1, FS_THR_VALUE: 975, FS_GCS_ENABLE: 1 }),
      ...(plane ? { THR_FAILSAFE: 1, THR_FS_VALUE: 950, FS_SHORT_ACTN: 0, FS_LONG_ACTN: 1, FS_GCS_ENABL: 1, RTL_AUTOLAND: 0 } : {}),
      ...each(16, (i) => ({ [`SERVO${i}_FUNCTION`]: functions[i - 1] ?? 0, [`SERVO${i}_MIN`]: 1100, [`SERVO${i}_TRIM`]: 1500, [`SERVO${i}_MAX`]: 1900, [`SERVO${i}_REVERSED`]: 0, [`RC${i}_REVERSED`]: 0, [`RC${i}_OPTION`]: i === 7 ? 9 : 0, ...(i > 1 && { [`RC${i}_MIN`]: 1100, [`RC${i}_MAX`]: 1900, [`RC${i}_TRIM`]: 1500 }) })),
      FLTMODE_CH: 8, RC_PROTOCOLS: 1, RCMAP_ROLL: 1, RCMAP_PITCH: 2, RCMAP_THROTTLE: 3, RCMAP_YAW: 4,
      ...each(7, (i) => ({ [`SERIAL${i}_BAUD`]: 57, [`SERIAL${i}_PROTOCOL`]: [2, 2, 5, 5, -1, 23, -1][i - 1]!, [`SERIAL${i}_OPTIONS`]: 0, ...(i < 3 && { [`BRD_SER${i}_RTSCTS`]: 2 }) })),
      BATT_FS_LOW_ACT: plane ? 1 : 2, BATT_FS_CRT_ACT: 1, BATT_VOLT_PIN: 14, BATT_CURR_PIN: 15, BATT2_MONITOR: 0, COMPASS_USE2: 1, COMPASS_USE3: 0, COMPASS_ORIENT: 0, COMPASS_EXTERNAL: 1, COMPASS_EXTERN2: 0, COMPASS_LEARN: 0, ADSB_TYPE: 0, AVD_ENABLE: 0, SERVO_BLH_OTYPE: 0, SERVO_DSHOT_ESC: 0,
    }, 2),
    ...list({
      INS_ACC_ID: 3408138, INS_ACC2_ID: 2752538, INS_GYR_ID: 3408138, BARO1_DEVID: 751362, COMPASS_DEV_ID: 97539, COMPASS_DEV_ID2: 658945, COMPASS_PRIO1_ID: 97539, COMPASS_PRIO2_ID: 658945, COMPASS_PRIO3_ID: 0, BATT_LOW_MAH: 1000, BATT_CRT_MAH: 400, SERVO_BLH_MASK: 0, SERVO_BLH_RVMASK: 0,
    }, 6),
    ...list({
      ...(plane ? { FS_SHORT_TIMEOUT: 1.5, FS_LONG_TIMEOUT: 5 } : { FS_GCS_TIMEOUT: 5, MOT_SPIN_MIN: 0.15, MOT_SPIN_MAX: 0.95 }), BATT_CRT_VOLT: 20.4, BATT_LOW_TIMER: 10, BATT_VOLT_MULT: 18.182, BATT_AMP_PERVLT: 36.364, COMPASS_CAL_FIT: 16,
      COMPASS_OFS_X: 12, COMPASS_OFS_Y: -30, COMPASS_OFS_Z: 5, COMPASS_OFS2_X: 0, COMPASS_OFS2_Y: 0, COMPASS_OFS2_Z: 0,
    }, 9),
  ]
}
export const setupState = (plane: boolean): Record<string, number> => ({ ch5in: 1100, ch6in: 1500, ch7in: 1900, ...(plane ? { ch1out: 1712, ch2out: 1432, ch3out: 1000, ch4out: 1500, ch5out: 1700 } : { ch1out: 1000, ch2out: 1000, ch3out: 1000, ch4out: 1000 }) })

type Mine = 'accel.calibrate' | 'accel.confirm' | 'compass.state' | 'compass.calibrate' | 'motor.test' | 'motor.stop' | 'outputs.drive' | 'outputs.stop' | 'rc.rate' | 'params.readNames' | 'transponder.ask'
export function setupHandlers(emit: <K extends keyof LinkEvents>(event: K, data: LinkEvents[K]) => void): Pick<Handlers<typeof linkMethods>, Mine> {
  const ok = { outcome: 'accepted', result: 0, text: 'ACCEPTED' } as const, tracker = new CompassTracker()
  tracker.state.started = [97539, 658945, 0]
  let confirm = () => {}, stopDrive = () => {}
  return {
    'accel.calibrate': (_, { progress, signal }) => new Promise<AccelEnd>((done, fail) => {
      let pos = 0
      const next = () => (++pos > 6 ? done({ ok: true, text: "Calibrated. Restart the flight controller now: the vehicle won't arm until then." }) : progress({ pos, ready: true }))
      confirm = () => { progress({ pos, ready: false }); setTimeout(next, 300) }
      signal.addEventListener('abort', () => fail(new Error('Cancelled')))
      setTimeout(next, 300)
    }),
    'accel.confirm': () => confirm(),
    'compass.state': () => tracker.state,
    'compass.calibrate': ({ vehicle, action }) => {
      if (action === 'start') {
        tracker.started(Date.now())
        for (const id of [0, 1]) tracker.progress({ compass_id: id, completion_pct: 40 + 20 * id, attempt: 1 } as Parameters<typeof tracker.progress>[0], Date.now())
      } else tracker.end(action === 'accept', Date.now())
      emit('compassCal', { key: vehicle, state: tracker.state })
      return ok
    },
    // as long as a vehicle takes to answer
    'motor.test': () => new Promise((done) => setTimeout(() => done(ok), 150)),
    'motor.stop': () => ok,
    'outputs.drive': ({ outputs }, { progress }) => new Promise<DriveEnd>((done) => {
      progress({ driving: true })
      const timer = setTimeout(() => done({ how: 'done', left: [] }), Math.max(...outputs.map((o) => o.path.at(-1)![0])))
      stopDrive = () => { clearTimeout(timer); done({ how: 'stopped', left: [] }) }
    }),
    'outputs.stop': () => stopDrive(),
    'rc.rate': () => undefined,
    'params.readNames': () => [],
    'transponder.ask': () => ({ flightId: 'TITAN1', registration: 'N123' }),
  }
}
/** Keeps the names of what is called, so that a test can see what a page does by itself, and with what each was called. */
export function recorded<T extends object>(handlers: T): T {
  const all = globalThis as { fakeCalls?: string[]; fakeSent?: [string, unknown][] }, calls: string[] = (all.fakeCalls = []), sent: [string, unknown][] = (all.fakeSent = [])
  return Object.fromEntries(Object.entries(handlers).map(([name, run]) => [name, (...a: unknown[]) => {
    calls.push(name)
    // the joystick's and the map's come many times a second
    if (sent.length < 2000) sent.push([name, a[0]])
    return (run as (...b: unknown[]) => unknown)(...a)
  }])) as T
}
