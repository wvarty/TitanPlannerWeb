/**
 * What a joined phone or tablet may ask of the laptop's link host. Only what is listed is let through, by the laptop: files, firmware,
 * settings, scripts, programs, SSH and the links themselves never are, with or without control. spec/docs/13-mobile.md, "With the laptop"
 */
import type { linkMethods, LinkEvents } from '../api/link.ts'
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { Port } from '../rpc/index.ts'
import type { Role } from './session.ts'

type Name = keyof typeof linkMethods
/** Reads what the laptop knows already: nothing goes to the aircraft. */
const VIEW: ReadonlySet<string> = new Set<Name>(['link.list', 'vehicle.list', 'vehicle.state', 'vehicle.messages', 'vehicle.modes', 'params.list', 'params.counts', 'mission.items', 'inspector.rates', 'inspector.last', 'inspector.watch', 'camera.view', 'map3d.vehicles', 'ais.vessels'])
const CONTROL: ReadonlySet<string> = new Set<Name>([
  'vehicle.command', 'vehicle.commandInt', 'vehicle.arm', 'vehicle.setMode', 'vehicle.setWPCurrent', 'vehicle.guided', 'vehicle.setAlt', 'vehicle.reboot', 'vehicle.setOrigin', 'vehicle.triggerCamera', 'vehicle.getHome',
  'params.refresh', 'params.read', 'params.write', 'params.writeByName', 'mission.read', 'mission.write', 'mission.clear', 'plan.read', 'plan.write',
  'camera.act', 'camera.zoom', 'camera.rates', 'camera.lookAt', 'camera.roiAt', 'camera.track', 'camera.imagePoint', 'camera.wake',
])
/** The device's own business, which the laptop has settings of its own for: answered, and nothing is done. */
const OWN: Readonly<Record<string, unknown>> = {
  'share.dashboard': undefined, 'vehicle.select': undefined, 'host.configure': undefined, 'connect.configure': undefined, 'speech.configure': undefined, 'warnings.configure': undefined, 'warnings.colors': { colors: {} }, 'traffic.configure': undefined,
  'traffic.center': undefined, 'web.configure': undefined, 'remoteid.identity': undefined, 'signing.load': undefined, 'ports.list': [], 'output.states': [], 'connect.network': [], 'debug.mavlink': undefined, 'plan.places': undefined, 'plan.take': undefined, 'state.customFields': {}, 'scripts.state': { run: null, output: '' },
} satisfies Partial<Record<Name, unknown>>
const EVENTS: ReadonlySet<string> = new Set<keyof LinkEvents>(['link', 'linkRemoved', 'vehicle', 'vehicleRemoved', 'fast', 'state', 'message', 'params', 'mission', 'watched', 'camera', 'map3d', 'ais'])

export type Answer = { pass: true } | { say: unknown } | { refuse: string }
/** Commands that write the autopilot's firmware, or stop it in its bootloader. */
function firmware(method: string, params: unknown): boolean {
  const p = (typeof params === 'object' && params !== null ? params : {}) as Record<string, unknown>
  if (method === 'vehicle.reboot') return p['bootloader'] === true
  if (method !== 'vehicle.command' && method !== 'vehicle.commandInt') return false
  const list = Array.isArray(p['params']) ? (p['params'] as unknown[]) : [p['p1'], p['param1']]
  return p['command'] === MAV_CMD.FLASH_BOOTLOADER || (p['command'] === MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN && list.some((x) => x === 3))
}
export function answerTo(role: Role, controller: string, method: string, params: unknown): Answer {
  if (Object.hasOwn(OWN, method)) return { say: OWN[method] }
  if (VIEW.has(method)) return { pass: true }
  if (!CONTROL.has(method) || firmware(method, params)) return { refuse: 'This is done on the laptop.' }
  return role === 'control' ? { pass: true } : { refuse: `${controller} has control. Ask for control first.` }
}

/** The rpc between a window and the link host, with each request looked at before it gets there. */
export function gated(port: Port, ask: (method: string, params: unknown) => Answer, events?: ReadonlySet<string>): Port {
  return {
    postMessage(m, transfer) {
      const { t, e } = m as { t: string; e: unknown }
      if (events && t === 'evt' && !events.has(e as string)) return
      port.postMessage(m, transfer)
    },
    onMessage: (cb) => port.onMessage((raw) => {
      const m = raw as { t?: unknown; id: number; m: string; p: unknown }
      if (typeof raw !== 'object' || raw === null || m.t !== 'req') return m?.t === 'cancel' ? cb(raw) : undefined
      const a = ask(String(m.m), m.p)
      if ('pass' in a) cb(raw)
      else if ('say' in a) port.postMessage({ t: 'res', id: m.id, r: a.say })
      else port.postMessage({ t: 'err', id: m.id, e: { name: 'Error', message: a.refuse } })
    }),
  }
}
export const forDevice = (port: Port, state: () => { role: Role; controller: string }): Port => gated(port, (m, p) => answerTo(state().role, state().controller, m, p), EVENTS)
/** What else the laptop sends to an aircraft. Stopping is always let through. */
const LAPTOP: ReadonlySet<string> = new Set<Name>([
  'vehicle.sendMessage', 'vehicle.setAltOffset', 'joystick.run', 'swarm.run', 'swarm.goTo', 'scripts.run', 'passthrough.run', 'motor.test', 'outputs.drive', 'accel.calibrate', 'accel.confirm', 'compass.calibrate', 'compass.live',
  'compassmot.run', 'px4flow.focus', 'dataflash.erase', 'ftp.write', 'ftp.remove', 'ftp.rename', 'ftp.createDirectory', 'ftp.upload', 'transponder.connect', 'transponder.control', 'transponder.save', 'camera.setting',
  'signing.vehicle', 'signing.use', 'esp8266.write', 'esp8266.reset', 'terminal.write', 'repl.write', 'dowding.track', 'dowding.pointAt', 'params.readNames', 'output.start',
])
/** Those that go on flying the aircraft until they are ended: it isn't handed over meanwhile. */
const RUNS: Readonly<Record<string, string>> = {
  'joystick.run': 'the joystick', 'swarm.run': 'the swarm', 'scripts.run': 'the script', 'passthrough.run': 'the passthrough', 'outputs.drive': 'the output test', 'accel.calibrate': 'the calibration', 'compassmot.run': 'the CompassMot test',
} satisfies Partial<Record<Name, string>>
const FOLLOWS: Readonly<Record<string, string>> = { followme: 'Follow Me', movingbase: 'Moving Base' }
/** What of the laptop's own is flying the aircraft now, by its call. */
export type Running = Map<unknown, string>
/** Notes in `running` what goes on in a window, as its calls start and end. */
export function watchRuns(port: Port, running: Running): Port {
  const mine = new Map<number, object>()
  return {
    postMessage(m, transfer) {
      const { t, id } = m as { t: string; id: number }
      if (t === 'res' || t === 'err') {
        running.delete(mine.get(id))
        mine.delete(id)
      }
      port.postMessage(m, transfer)
    },
    onMessage: (cb) => port.onMessage((raw) => {
      const { t, id, m, p } = raw as { t: string; id: number; m: string; p: { id?: string } | undefined }
      if (t === 'req' && Object.hasOwn(RUNS, m)) {
        const key = {}
        mine.set(id, key)
        running.set(key, RUNS[m]!)
      } else if (t === 'req' && p?.id !== undefined && Object.hasOwn(FOLLOWS, p.id)) {
        if (m === 'output.start') running.set(p.id, FOLLOWS[p.id]!)
        else if (m === 'output.stop') running.delete(p.id)
      }
      cb(raw)
    }),
  }
}
/** The laptop's own windows, while a device has control: what would command the aircraft waits until it is taken back. */
export const forLaptop = (port: Port, controller: () => string | undefined): Port => gated(port, (m) => {
  const who = controller()
  return who !== undefined && (CONTROL.has(m) || LAPTOP.has(m)) ? { refuse: `${who} has control. Take it back in Connection first.` } : { pass: true }
})
