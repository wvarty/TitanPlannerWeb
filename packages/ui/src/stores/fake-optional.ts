// What SETUP's Optional Hardware pages see of the vehicles in fake.ts.
import type { JoystickSetup } from '@tgcs/core/api/joystick.ts'
import type { linkMethods, LinkEvents } from '@tgcs/core/api/link.ts'
import { JoystickEngine } from '@tgcs/core/joystick/engine.ts'
import { functionName } from '@tgcs/core/joystick/functions.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'

export function optionalParams(plane: boolean): Param[] {
  const values = {
    RNGFND1_TYPE: 7, RNGFND1_ADDR: 102, RNGFND1_MIN: 0.2, RNGFND1_MAX: 50, RNGFND1_ORIENT: 25, RNGFND1_GNDCLR: 0.1, RNGFND1_POS_X: 0.12, RNGFND1_POS_Y: 0, RNGFND1_POS_Z: 0.04, RNGFND1_PIN: -1, RNGFND1_SCALING: 3, RNGFND1_OFFSET: 0, RNGFND2_TYPE: 0,
    ...(plane && { ARSPD_TYPE: 1, ARSPD_BUS: 1, ARSPD_PSI_RANGE: 1, ARSPD_TUBE_ORDR: 2, ARSPD_USE: 1, ARSPD_SKIP_CAL: 0, ARSPD_RATIO: 1.99, ARSPD_AUTOCAL: 0 }),
    MNT1_TYPE: 1, MNT1_DEFLT_MODE: 3, MNT1_RC_RATE: 30, MNT1_PITCH_MIN: -90, MNT1_PITCH_MAX: 0, MNT1_ROLL_MIN: -30, MNT1_ROLL_MAX: 30, MNT1_YAW_MIN: -90, MNT1_YAW_MAX: 90, MNT1_NEUTRAL_X: 0, MNT1_NEUTRAL_Y: 0, MNT1_NEUTRAL_Z: 0, MNT1_RETRACT_X: 0, MNT1_RETRACT_Y: 0, MNT1_RETRACT_Z: 0,
    CAM1_TYPE: 1, CAM1_DURATION: 0.1, CAM1_SERVO_ON: 1300, CAM1_SERVO_OFF: 1100, RELAY1_FUNCTION: 1, RELAY1_PIN: 54, RELAY2_FUNCTION: 0, RELAY2_PIN: 55,
    CHUTE_ENABLED: 1, CHUTE_TYPE: 10, CHUTE_SERVO_OFF: 1100, CHUTE_SERVO_ON: 1300, CHUTE_ALT_MIN: 10, CHUTE_DELAY_MS: 500, CHUTE_OPTIONS: 1, FLOW_TYPE: 2, FLOW_FXSCALER: 0, FLOW_FYSCALER: 0, FLOW_ORIENT_YAW: 9000, FLOW_POS_X: 0, FLOW_POS_Y: 0, FLOW_POS_Z: 0.05,
    GPS1_CAN_OVRIDE: 0, GPS2_CAN_OVRIDE: 0, GPS1_CAN_NODEID: 124, GPS2_CAN_NODEID: 125, INS_LOG_BAT_MASK: 1, INS_LOG_BAT_CNT: 1024, INS_LOG_BAT_OPT: 0, LOG_BITMASK: 176126,
    SR0_EXTRA1: 4, SR0_EXTRA2: 4, SR0_POSITION: 2, SR1_EXTRA1: 0, SR1_EXTRA2: 0, SR1_POSITION: 1,
  }
  return Object.entries(values).map(([name, value]) => ({ name, value, type: 9, defaultValue: value }))
}

type Mine = 'joystick.run' | 'joystick.change' | 'joystick.reading' | 'compassmot.run' | 'compassmot.finish' | 'rtk.status' | 'rtk.positions' | 'esp8266.read'
export function optionalHandlers(emit: <K extends keyof LinkEvents>(event: K, data: LinkEvents[K]) => void): Pick<Handlers<typeof linkMethods>, Mine> {
  let engine: JoystickEngine | undefined, finish = () => {}
  const use = ({ config, options }: JoystickSetup) => { engine = new JoystickEngine(config, options) }
  return {
    'joystick.run': (setup, { signal }) => new Promise((done) => {
      use(setup)
      signal.addEventListener('abort', () => {
        engine = undefined
        done({ ended: 'stopped' })
      })
    }),
    'joystick.change': use,
    'joystick.reading': (reading) => {
      if (!engine) return null
      const channels = engine.channels(reading, () => undefined)
      for (const { slot, down } of engine.pressed(reading)) if (down) emit('joystickButton', { vehicle: '', action: functionName(slot.function), ok: true, text: '' })
      return { channels, sent: true }
    },
    'compassmot.run': (_, { progress, signal }) => new Promise((done) => {
      let throttle = 0
      progress('started')
      const timer = setInterval(() => progress({ throttle: (throttle = Math.min(70, throttle + 5)), current: throttle / 3, interference: throttle / 5, x: 0.1, y: -0.2, z: 0.05 }), 50)
      const end = (ok: boolean, text: string) => {
        clearInterval(timer)
        done({ ok, text })
      }
      finish = () => end(true, 'Calibration successful')
      signal.addEventListener('abort', () => end(false, 'Canceled'))
    }),
    'compassmot.finish': () => finish(),
    'rtk.status': () => ({
      state: 'stopped', source: '', text: '', received: 0, sent: 0, tooLong: 0, messages: [], heard: {}, satellites: {}, base: null, survey: null, mode: '', file: '',
    }),
    'rtk.positions': () => [],
    // `&esp=1`: there is one on the second vehicle's telemetry port, and it takes a while
    'esp8266.read': async ({ vehicle }) => {
      if (vehicle !== 'udp:14550/2/1' || !new URLSearchParams(globalThis.location?.search).has('esp')) return null
      await new Promise((r) => setTimeout(r, 1500))
      return { ssid: 'SECOND', password: '', channel: 1, baud: 921600, join: false, ip: '', gateway: '', subnet: '', address: '192.168.4.1', hostPort: 14550, clientPort: 14555, debug: false }
    },
  }
}
