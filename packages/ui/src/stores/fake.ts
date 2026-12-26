// A link host that is not there: plausible vehicles, for building screens and for screenshots.
// `&params=all` gives the vehicles every parameter ArduPilot's documentation names, some 3000.
// `?fake=1` has one quad in Auto; `?fake=3` two links and three vehicles; `?fake=0` nothing connected.
import type { desktopMethods, DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { desktopMethods as desktopSchema } from '@tgcs/core/api/desktop.ts'
import { linkMethods, vehicleKey, type CommandResult, type FastState, type LinkEvents, type LinkInfo, type StatusMessage, type VehicleInfo } from '@tgcs/core/api/link.ts'
import type { TransferMethod, TransferProgress } from '@tgcs/core/api/plan.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { getModesList } from '@tgcs/core/state/modes.ts'
import { serve, type CallContext, type Handlers, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { flyExtras } from './fake-fly-extras.ts'
import { outputsHandlers } from './fake-outputs.ts'
import { recorded, setupHandlers, setupParams, setupState } from './fake-setup.ts'
import { optionalHandlers, optionalParams } from './fake-optional.ts'
import { MavlinkSensors } from '@tgcs/core/state/sensors.ts'

const sensed = (bits: number) => {
  const s = new MavlinkSensors()
  s.Value = bits
  return s.plain()
}
const [homeLat = -27.7654, homeLng = 153.3301, homeAlt = 12] = new URLSearchParams(globalThis.location?.search).get('home')?.split(',').map(Number) ?? []
/** `?home=46.02,7.75,1620` has them fly elsewhere */
const home = { lat: homeLat, lng: homeLng, alt: homeAlt }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Craft {
  info: VehicleInfo
  plane: boolean
  /** radius and middle of its circle, in meters from home; its speed and height */
  path: { r: number; x: number; y: number; v: number; h: number }
  armed: boolean
  mode: string
  battery: number
  params: Map<string, Param>
  mission: MissionItem[]
  messages: StatusMessage[]
  sent: Record<string, unknown>
}
const param = (name: string, value: number, type = 9, defaultValue = value): Param => ({ name, value, type, defaultValue })
function params(plane: boolean): Param[] {
  const modes = plane ? [0, 5, 10, 11, 12, 10] : [0, 2, 5, 3, 6, 9]
  const some = [
    ...modes.map((m, i) => param(`FLTMODE${i + 1}`, m, 2, 0)), param('BATT_CAPACITY', 5200, 6, 3300), param('BATT_LOW_VOLT', 21.6, 9, 0), param('BATT_MONITOR', 4, 2, 0),
    param('FENCE_ENABLE', 1, 2, 0), param('FENCE_ALT_MAX', 120), param('FENCE_RADIUS', 300), param('SYSID_THISMAV', 1, 4), param('RC1_MIN', 1100, 4), param('RC1_MAX', 1900, 4), param('RC1_TRIM', 1500, 4),
    param('COMPASS_USE', 1, 2), param('ARMING_CHECK', 1, 6), param('LOG_BITMASK', 176126, 6), param('INS_GYRO_FILTER', 40, 4, 20), param('EK3_ENABLE', 1, 2), param('GPS1_TYPE', 1, 2), param('BARO1_GND_PRESS', 101300),
  ]
  return [...some, ...(plane
    ? [param('AIRSPEED_CRUISE', 18, 9, 12), param('AIRSPEED_MIN', 12, 4, 9), param('AIRSPEED_MAX', 32, 4, 22), param('Q_ENABLE', 0, 2), param('RTL_ALTITUDE', 100), param('RLL_RATE_P', 0.08, 9, 0.08), param('RLL_RATE_I', 0.2, 9, 0.15), param('RLL2SRV_TCONST', 0.5), param('PTCH_RATE_P', 0.04), param('PTCH2SRV_TCONST', 0.5), param('TECS_CLMB_MAX', 5), param('THR_MAX', 75, 1), param('THR_MIN', 0, 1), param('NAVL1_PERIOD', 17), ...osdParams()]
    : [param('RTL_ALT', 3000, 6, 1500), param('WPNAV_SPEED', 800, 9, 1000), param('ATC_ANG_RLL_P', 4.5), param('ATC_RAT_RLL_P', 0.09, 9, 0.135), param('MOT_SPIN_ARM', 0.1), param('PSC_POSZ_P', 1), param('ATC_RAT_PIT_P', 0.09, 9, 0.135), param('ATC_RAT_RLL_I', 0.09, 9, 0.135), param('ATC_RAT_PIT_I', 0.09, 9, 0.135), param('FENCE_TYPE', 7, 2), param('FENCE_ACTION', 1, 2), param('FENCE_ALT_MIN', -10), param('FENCE_MARGIN', 2), param('FENCE_TOTAL', 0, 2), param('FENCE_AUTOENABLE', 0, 2), param('FENCE_OPTIONS', 1, 4)])]
}
/** An OSD's first screen, and the files on an SD card, for CONFIG's pages. */
const osdParams = (): Param[] => [
  param('OSD_TYPE', 5, 2), param('OSD_CHAN', 12, 2), param('OSD_SW_METHOD', 1, 2), param('OSD_FONT', 0, 2), param('OSD_OPTIONS', 1, 6), param('OSD_UNITS', 2, 2), param('OSD_MSG_TIME', 10, 2), param('OSD_W_BATVOLT', 21.6), param('OSD_W_RSSI', 30, 2),
  ...[1, 2].flatMap((n) => [param(`OSD${n}_ENABLE`, n === 1 ? 1 : 0, 2), ...(n === 1 ? ([
    ['ALTITUDE', 23, 8], ['BAT_VOLT', 1, 1], ['CURRENT', 1, 2], ['BATUSED', 1, 3], ['FLTMODE', 12, 1], ['SATS', 23, 1], ['RSSI', 23, 2], ['ASPEED', 1, 8], ['HORIZON', 14, 8], ['HOME', 1, 14], ['HEADING', 13, 15], ['WAYPOINT', 22, 14], ['MESSAGE', 2, 13], ['GSPEED', -1, 0], ['WIND', -1, 0], ['THROTTLE', -1, 0],
  ] as const).flatMap(([k, x, y]) => [param(`OSD1_${k}_EN`, x < 0 ? 0 : 1, 2), param(`OSD1_${k}_X`, Math.max(0, x), 2), param(`OSD1_${k}_Y`, y, 2)]) : [])]),
]
type CardFile = { isDirectory: boolean; size: number; modified?: number }
const card = (): Map<string, CardFile> => new Map<string, CardFile>([
  ['/APM', { isDirectory: true, size: 0 }], ['/APM/LOGS', { isDirectory: true, size: 0 }], ['/APM/scripts', { isDirectory: true, size: 0 }],
  ...([[41, 48.2], [40, 112.6], [39, 9.4]] as const).map(([n, mb]) => [`/APM/LOGS/000000${n}.BIN`, { isDirectory: false, size: mb * 1e6, modified: Date.UTC(2026, 11, n - 25, 15, 58) }] as const),
  ['/APM/LOGS/LASTLOG.TXT', { isDirectory: false, size: 3 }],
])
async function everyParam(plane: boolean): Promise<Param[]> {
  const [{ default: url }, { unpackMetadata }] = await Promise.all([import('../../assets/param-metadata.json?url'), import('@tgcs/core/params/metadata.ts')])
  const files = unpackMetadata(await (await fetch(url)).json() as Parameters<typeof unpackMetadata>[0])
  return [...files.get(plane ? 'ArduPlane' : 'ArduCopter2') ?? []].map(([name, m]) => param(name, m.values?.all[0]?.value ?? (Number(m.range?.split(' ')[0]) || 0), m.bitmask ? 6 : m.values ? 2 : 9))
}
/** A point that many meters east and north of home. */
const at = (x: number, y: number) => ({ lat: sent(home.lat + y / 111_320), lng: sent(home.lng + x / (111_320 * Math.cos((home.lat * Math.PI) / 180))) })
/** as MAVLink has a coordinate */
const sent = (degrees: number) => Math.round(degrees * 1e7) / 1e7
const item = (command: number, x: number, y: number, alt: number, p1 = 0): MissionItem => ({ command, frame: 3, p1, p2: 0, p3: 0, p4: 0, ...at(x, y), alt })

function craft(linkId: string, sysid: number, plane: boolean, path: Craft['path'], armed: boolean, mode: string, battery: number): Craft {
  return {
    info: {
      key: vehicleKey(linkId, sysid, 1), linkId, sysid, compid: 1, type: plane ? 1 : 2, autopilot: 3, firmware: plane ? 'ArduPlane' : 'ArduCopter2',
      versionString: plane ? 'ArduPlane V4.6.0' : 'ArduCopter V4.6.0', serialString: 'CubeOrangePlus 003A0028 30355114', frameString: plane ? '' : 'QUAD/X', paramCount: 0, canNode: false, capabilities: 0xffff,
    },
    plane, path, armed, mode, battery, params: new Map([...params(plane), ...setupParams(plane), ...optionalParams(plane)].map((p) => [p.name, p])), messages: [], sent: {},
    mission: [item(16, 0, 0, home.alt), item(22, 0, 0, 50, 15), item(16, 180, 60, 80), item(16, 260, 220, 80), item(18, 120, 320, 80, 3), item(16, -80, 260, 80), item(16, -140, 120, 60), item(20, 0, 0, 0)],
  }
}

export function startFakeLink(port: Port, vehicles: 0 | 1 | 3): void {
  const links = new Map<string, LinkInfo>()
  const crafts = new Map<string, Craft>()
  const t0 = performance.now()
  const now = () => (performance.now() - t0) / 1000
  const addLink = (id: string, label: string, kind: string, list: Craft[]) => {
    const info: LinkInfo = {
      id, label, kind, state: 'open', readOnly: false, vehicles: list.map((c) => c.info.key), bytesIn: 0, bytesOut: 0, bytesInPerSecond: kind === 'serial' ? 18_860 : 31_815, bytesOutPerSecond: kind === 'serial' ? 612 : 1208, packetsIn: 1200, packetsLost: kind === 'serial' ? 0 : 24, badCrc: 0, longestGap: 1104, mavlink2: true, signing: false,
    }
    links.set(id, info)
    for (const c of list) {
      c.info.paramCount = c.params.size
      crafts.set(c.info.key, c)
      say(c, 6, `${c.info.versionString} (3fc7011a)`)
      say(c, 6, 'EKF3 IMU0 is using GPS')
      if (c.armed) say(c, 5, c.plane ? 'Throttle armed' : 'Arming motors')
      if (c.mode === 'Auto') say(c, 6, 'Mission: 3 WP')
      say(c, 4, 'Airspeed 2 disagrees with airspeed 1')
    }
    return info
  }
  function say(c: Craft, severity: number, text: string): void {
    const m = { vehicle: c.info.key, time: Date.now(), severity, text }
    c.messages.push(m)
    server.emit('message', m)
  }

  // a test has the first vehicle say something
  Object.assign(globalThis, { fakeSay: (severity: number, text: string) => { for (const c of [...crafts.values()].slice(0, 1)) say(c, severity, text) } })

  const watched = new Map<string, { vehicle: string; names: readonly string[] }>()
  const extras = flyExtras((e, d) => server.emit(e, d as never))

  const fastOf = (c: Craft): FastState => {
    const t = now()
    const { r, x, y, v, h } = c.path
    const flying = c.armed && v > 0
    const turn = flying ? (v / r) * t : 0
    const heading = flying ? ((turn * 180) / Math.PI + 90) % 360 : 90
    const bank = flying ? (Math.atan((v * v) / (9.81 * r)) * 180) / Math.PI + 1.5 * Math.sin(t * 1.3) : 0
    // clockwise round the middle, the heading along the circle
    const pos = at(x + r * Math.sin(turn), y + r * Math.cos(turn))
    const alt = flying ? h + 3 * Math.sin(t / 5) : 0
    return {
      key: c.info.key, time: Date.now(), roll: bank, pitch: flying ? (c.plane ? 3 : -5) + Math.sin(t) : 0, yaw: heading, ...pos, alt, altasl: alt + home.alt,
      airspeed: flying ? v + Math.sin(t / 3) : 0, groundspeed: flying ? v + 1.5 * Math.cos(turn) : 0, verticalspeed: flying ? 0.6 * Math.cos(t / 5) : 0, groundcourse: heading,
      nav_roll: bank, nav_pitch: 0, nav_bearing: heading, target_bearing: (heading + 12) % 360,
    }
  }
  const stateOf = (c: Craft): Record<string, unknown> => {
    const t = now()
    const { time: _t, key: _k, ...f } = fastOf(c)
    const volts = 19.8 + (c.battery / 100) * 5.4
    const current = c.armed ? (c.plane ? 14.2 : 22.5) + Math.sin(t / 2) : 0.8
    const flown = c.armed ? t : 0
    return {
      ...f, armed: c.armed, mode: c.mode, failsafe: false, landed: !c.armed, connected: true, prearmstatus: true,
      sensors_present: sensed(0x1021BC2F), sensors_enabled: sensed(0x1021AC2F), sensors_health: sensed(0x1021BC2F),
      satcount: 18, gpsstatus: 6, gpshdop: 0.62, gpsvdop: 0.91, satcount2: 16, gpsstatus2: 3, gpshdop2: 0.8,
      battery_voltage: round(volts, 2), current: round(current, 2), watts: round(volts * current, 0), battery_remaining: Math.round(c.battery), battery_usedmah: Math.round((100 - c.battery) * 52),
      battery_mahperkm: 310.24, linkqualitygcs: c.info.sysid === 1 ? 100 : 98, rxrssi: 98,
      mlrs_lq_up: 100, mlrs_rssi_up1: -62, mlrs_rssi_up2: -65, mlrs_snr_up1: 9, mlrs_lq_down: 99, mlrs_rssi_down1: -58, mlrs_snr_down1: 10, mlrs_mode: '100Hz', mlrs_band: 'FCC915',
      mlrs_rate_up: 100, mlrs_rate_down: 50, mlrs_power_tx: 20, mlrs_antenna_rx: 1, mlrs_antenna_tx: 1, mlrs_type: 5,
      wpno: c.mode === 'Auto' ? 5 : 0, wp_dist: 620 - ((t * 8) % 500), DistToHome: 180, distTraveled: Math.round(flown * c.path.v),
      timeInAir: Math.round(flown), timeInAirMinSec: Math.floor(flown / 60) + Math.floor(flown % 60) / 100, wind_dir: 48, wind_vel: 6.2, ekfstatus: 0.2, vibex: 8, vibey: 7, vibez: 12, ch3percent: c.armed ? 46 : 0,
      HomeLocation: home, ch1in: 1500, ch2in: 1498, ch3in: 1503, ch4in: 1500, ch8in: 1295, ...setupState(c.plane), ...extras.state(c.info.key),
      // a test has the first vehicle be in a state it is never in by itself
      ...(c === crafts.values().next().value && (globalThis as { fakeState?: object }).fakeState),
    }
  }
  const round = (n: number, places: number) => Number(n.toFixed(places))
  const publish = () => {
    for (const c of crafts.values()) {
      const state = stateOf(c)
      const changed = Object.fromEntries(Object.entries(state).filter(([k, v]) => c.sent[k] !== v))
      c.sent = state
      server.emit('state', { key: c.info.key, changed })
      if (c === crafts.values().next().value) extras.warn(c.info.key, state)
    }
  }
  const find = (key: string): Craft => {
    const c = crafts.get(key)
    if (!c) throw new Error(`No vehicle ${key}`)
    return c
  }
  const ok: CommandResult = { outcome: 'accepted', result: 0, text: 'ACCEPTED' }
  const steps = async (ctx: CallContext<{ percent: number; text: string }>, text: string, ms: number, count: number) => {
    // a tick every 50 ms at most: a browser holds short timers back, and 900 of 2 ms took 11 s, not 1.5
    const ticks = Math.max(1, Math.min(count, Math.round(ms / 50)))
    for (let t = 0; t <= ticks; t++) {
      ctx.signal.throwIfAborted()
      const i = Math.round((count * t) / ticks)
      ctx.progress({ percent: (100 * i) / count, text: `${text}: ${i} of ${count}` })
      if (t < ticks) await wait(ms / ticks)
    }
  }
  const none = { outcome: 'sent', text: 'Sent to the fake' } as const
  const unavailable = (name: string): never => {
    throw new Error(`The fake vehicle does not do ${name}`)
  }

  const files = card()
  // the fence and the rally points, which start empty; `&fence=1` has a polygon and a circle to stay out of, and a rally point
  const others = new Map<string, MissionItem[]>()
  const first: Record<number, MissionItem[]> = new URLSearchParams(globalThis.location?.search).has('fence') ? {
    1: [...([[60, 60], [160, 60], [160, 160], [60, 160]] as const).map(([x, y]) => item(5002, x, y, 0, 4)), item(5004, -120, 100, 0, 40)],
    2: [item(5100, 240, 160, 60)],
  } : {}
  const plan = (key: string, type: number): MissionItem[] => (type === 0 ? find(key).mission : others.get(`${key} ${type}`) ?? first[type] ?? [])
  const setPlan = (key: string, type: number, items: MissionItem[]) => (type === 0 ? void (find(key).mission = items) : void others.set(`${key} ${type}`, items))
  const planSteps = async (ctx: { signal: AbortSignal; progress(p: TransferProgress): void }, text: string, total: number, method: TransferMethod) => {
    for (let done = 0; done <= total && !ctx.signal.aborted; done++) {
      ctx.progress({ percent: (100 * done) / Math.max(1, total), text: `${text} ${done} of ${total}`, method, done, total })
      await wait(150)
    }
  }
  const handlers = {
    'ports.list': () => [
      { path: 'COM7', description: 'CubeOrange+ (COM7)', vendorId: '2dae', productId: '1058' },
      { path: 'COM11', description: 'SiK radio (COM11)', vendorId: '0403', productId: '6015' },
    ],
    'link.connect': async ({ transport, readOnly }, ctx) => {
      ctx.progress({ percent: -1, text: 'Waiting for heartbeats' })
      await wait(700)
      ctx.signal.throwIfAborted()
      if (transport.kind === 'tcp') throw new Error(`connect ECONNREFUSED ${transport.host}:${transport.port}`)
      await steps(ctx, 'Getting parameters', 1500, 900)
      const label = transport.kind === 'serial' ? transport.path : transport.kind === 'ws' ? transport.url : 'label' in transport ? transport.label : `${transport.kind.toUpperCase()} ${transport.port}`
      const id = `${transport.kind}:${label}`
      const c = craft(id, crafts.size + 1, false, { r: 160, x: 60, y: 180, v: 9, h: 80 }, false, 'Stabilize', 98)
      const info = addLink(id, label, transport.kind, [c])
      info.readOnly = readOnly
      server.emit('link', info)
      server.emit('vehicle', c.info)
      return c.info
    },
    'connect.configure': () => undefined,
    'connect.scan': async (_p, ctx) => {
      await steps(ctx, 'Listening on 2 ports', 2000, 10)
      return { path: 'COM7', baud: 115200 }
    },
    'connect.network': () => [],
    'radio.open': () => undefined,
    'radio.data': () => undefined,
    'radio.closed': () => undefined,
    'link.disconnect': ({ linkId }) => {
      links.delete(linkId)
      for (const c of [...crafts.values()]) {
        if (c.info.linkId !== linkId) continue
        crafts.delete(c.info.key)
        server.emit('vehicleRemoved', { key: c.info.key })
      }
      server.emit('linkRemoved', { id: linkId })
    },
    'link.list': () => [...links.values()],
    'vehicle.list': () => [...crafts.values()].map((c) => c.info),
    'vehicle.state': ({ vehicle }) => stateOf(find(vehicle)),
    'vehicle.messages': ({ vehicle }) => find(vehicle).messages,
    'vehicle.modes': ({ vehicle }) => [...(getModesList(find(vehicle).plane ? 'ArduPlane' : 'ArduCopter2') ?? [])],
    'vehicle.select': ({ vehicle }) => void find(vehicle),
    'vehicle.command': () => none,
    'vehicle.commandInt': () => none,
    'vehicle.arm': async ({ vehicle, arm }) => {
      const c = find(vehicle)
      await wait(200)
      c.armed = arm
      say(c, 5, arm ? 'Arming motors' : 'Disarming motors')
      if (!arm) extras.ended(c.info, fastOf(c))
      publish()
      return ok
    },
    'vehicle.setMode': async ({ vehicle, mode }) => {
      await wait(100)
      find(vehicle).mode = mode
      publish()
      return ok
    },
    'vehicle.setWPCurrent': () => ok,
    'vehicle.sendText': () => undefined,
    'vehicle.sendSystemTime': () => undefined,
    'vehicle.setAltOffset': () => undefined,
    'link.setProtocol': () => undefined,
    'state.customFields': () => ({}),
    'vehicle.guided': () => undefined,
    'vehicle.setAlt': () => ok,
    'vehicle.reboot': () => ok,
    'vehicle.getHome': () => home,
    // `?traffic=1`: an airliner that stands still a kilometer north of home
    'traffic.state': () => ({
      on: true, status: '', failed: false, planes: !new URLSearchParams(location.search).has('traffic') ? [] : [{
        ...home, lat: home.lat + 0.009, alt: home.alt + 250, id: '7C6B2D', callsign: 'VOZ123', heading: 90, trackKnown: true, speed: 0, verticalSpeed: 0, squawk: 1200,
        category: 'A3', type: 'B738', onGround: false, threat: 0, source: 'api', time: Date.now(), positionTime: Date.now(),
      }],
    }),
    'params.list': async ({ vehicle }) => {
      const c = find(vehicle)
      if (new URLSearchParams(location.search).get('params') === 'all') c.params = new Map([...await everyParam(c.plane), ...c.params.values()].map((p) => [p.name, p]))
      return [...c.params.values()]
    },
    'params.counts': ({ vehicle }) => ({ reported: find(vehicle).params.size, received: find(vehicle).params.size }),
    // it has the enables its list hides, and nothing else it doesn't list
    'params.writeByName': async ({ vehicle, values }, ctx) => {
      const c = find(vehicle)
      ctx.progress({ percent: -1, text: `Writing ${values.length} parameters the vehicle doesn't list, pass 1` })
      await wait(300)
      const has = values.filter((p) => p.name.endsWith('_ENABLE'))
      for (const p of has) c.params.set(p.name, param(p.name, p.value, 2, 0))
      server.emit('params', { key: vehicle, changed: has.flatMap((p) => c.params.get(p.name) ?? []) })
      return { written: has.map((p) => p.name), denied: [], missing: values.filter((p) => !has.includes(p)).map((p) => p.name), canceled: ctx.signal.aborted }
    },
    'params.refresh': async ({ vehicle }, ctx) => {
      const c = find(vehicle)
      await steps(ctx, 'Getting parameters', 1500, 900)
      server.emit('params', { key: vehicle, changed: 'all' })
      return [...c.params.values()]
    },
    'ftp.list': async ({ path }) => {
      await wait(150)
      const at = path === '/' ? '/' : `${path}/`
      if (path !== '/' && !files.get(path)?.isDirectory) return unavailable(`ftp.list of ${path}`)
      return [...files].filter(([p]) => p.startsWith(at) && !p.slice(at.length).includes('/')).map(([p, f]) => ({ name: p.slice(at.length), fullPath: p, ...f }))
    },
    'ftp.createDirectory': ({ path }) => void files.set(path, { isDirectory: true, size: 0 }),
    'ftp.rename': ({ from, to }) => {
      for (const [p, f] of [...files]) if (p === from || p.startsWith(`${from}/`)) { files.delete(p); files.set(to + p.slice(from.length), f) }
    },
    'ftp.remove': ({ path }) => { for (const p of [...files.keys()]) if (p === path || p.startsWith(`${path}/`)) files.delete(p) },
    'ftp.upload': async ({ path, data }, ctx) => {
      await steps(ctx, 'Uploading', 600, 10)
      files.set(path, { isDirectory: false, size: data.length, modified: Date.now() })
    },
    'ftp.crc': () => 0x1a2b3c4d,
    'params.read': ({ vehicle, name }) => find(vehicle).params.get(name) ?? unavailable(`params.read of ${name}`),
    'params.write': async ({ vehicle, values }, ctx) => {
      const c = find(vehicle)
      const done = []
      // a test names those that this vehicle is not to take
      const refused = (globalThis as { fakeRefuses?: string[] }).fakeRefuses ?? []
      for (const [i, { name, value }] of values.entries()) {
        await wait(60)
        const p = refused.includes(name) ? undefined : c.params.get(name)
        if (p) c.params.set(name, { ...p, value: Math.fround(value) })
        done.push(p ? { name, ok: true, value: Math.fround(value) } : { name, ok: false, error: 'No such parameter' })
        ctx.progress({ percent: (100 * (i + 1)) / values.length, text: name })
      }
      server.emit('params', { key: vehicle, changed: values.flatMap(({ name }) => c.params.get(name) ?? []) })
      return done
    },
    'mission.items': ({ vehicle, type }) => plan(vehicle, type).map((item, seq) => ({ seq, item })),
    'mission.read': async ({ vehicle, type }, ctx) => {
      const c = find(vehicle)
      await steps(ctx, 'Reading', 500, 8)
      return type === 0 ? c.mission : []
    },
    'mission.write': async ({ vehicle, type, items }, ctx) => {
      await steps(ctx, 'Writing', 500, Math.max(1, items.length))
      if (type === 0) find(vehicle).mission = items
      server.emit('mission', { key: vehicle, type })
    },
    'mission.clear': ({ vehicle, type }) => {
      if (type === 0) find(vehicle).mission = []
      server.emit('mission', { key: vehicle, type })
      return ok
    },
    'plan.read': async ({ vehicle, type }, ctx) => {
      await planSteps(ctx, 'Reading', plan(vehicle, type).length, 'Standard')
      return ctx.signal.aborted ? [] : plan(vehicle, type)
    },
    'plan.write': async ({ vehicle, type, items, method }, ctx) => {
      await planSteps(ctx, 'Writing', items.length, method)
      if (ctx.signal.aborted) return
      setPlan(vehicle, type, items)
      server.emit('mission', { key: vehicle, type })
    },
    'plan.take': ({ vehicle, type, items }) => {
      setPlan(vehicle, type, items)
      server.emit('mission', { key: vehicle, type })
    },
    'plan.places': () => undefined,
    'vehicle.sendMessage': () => undefined,
    'scripts.state': () => ({ run: null, output: '' }),
    'scripts.abort': () => false,
    'scripts.read': () => '',
    'scripts.save': () => undefined,
    'scripts.run': ({ path }) => {
      const run = { id: Date.now(), path, started: Date.now(), outcome: 'running' as const }
      server.emit('script', run)
      server.emit('scriptOutput', { id: run.id, text: 'hello world from python\n' })
      setTimeout(() => server.emit('script', { ...run, outcome: 'finished', ended: Date.now() }), 1000)
      return run
    },
    'inspector.rates': () => [
      { msgid: 0, name: 'HEARTBEAT', hz: 1, bps: 21, count: Math.round(now()) }, { msgid: 30, name: 'ATTITUDE', hz: 10, bps: 400, count: Math.round(10 * now()) },
      { msgid: 33, name: 'GLOBAL_POSITION_INT', hz: 4, bps: 160, count: Math.round(4 * now()) },
    ],
    'inspector.last': () => null,
    'swarm.run': async (p, { signal, progress }) => {
      const keys = p.kind === 'formation' ? p.followers.map((f) => f.vehicle) : p.kind === 'path' ? p.followers : [p.air, ...p.others]
      while (!signal.aborted) {
        progress({ text: 'Following the leader', crafts: keys.map((key, i) => ({ key, distance: 3 + i })) })
        await wait(500)
      }
      throw new Error('Canceled')
    },
    'swarm.change': () => undefined,
    'swarm.goTo': () => undefined,
    'inspector.watch': ({ vehicle, names, watcher }) => void watched.set(watcher, { vehicle, names }),
    'host.configure': () => undefined,
  } satisfies Partial<Handlers<typeof linkMethods>>
  const rest = Object.fromEntries(Object.keys(linkMethods).map((name) => [name, () => unavailable(name)])) as unknown as Handlers<typeof linkMethods>
  const server = serve<typeof linkMethods, LinkEvents>(port, linkMethods, recorded({ ...rest, ...setupHandlers((e, d) => server.emit(e, d)), ...optionalHandlers((e, d) => server.emit(e, d)), ...extras.handlers, ...outputsHandlers((e, d) => server.emit(e, d as never)), ...handlers }))

  // `&quads=1`: the third is a quad as well
  const quads = new URLSearchParams(globalThis.location?.search).has('quads')
  if (vehicles >= 1) addLink('serial:COM7', 'COM7', 'serial', [craft('serial:COM7', 1, vehicles === 3, { r: vehicles === 3 ? 700 : 160, x: 60, y: 180, v: vehicles === 3 ? 24 : 9, h: vehicles === 3 ? 120 : 80 }, true, 'Auto', 62)])
  if (vehicles === 3) addLink('udp:14550', 'UDP 14550', 'udp', [
    craft('udp:14550', 2, false, { r: 40, x: -300, y: 100, v: 0, h: 0 }, false, 'Loiter', 96),
    craft('udp:14550', 3, !quads, { r: 500, x: 900, y: 900, v: 21, h: 150 }, true, 'QLOITER', 71),
  ])

  setInterval(() => {
    for (const c of crafts.values()) server.emit('fast', fastOf(c))
    for (const { vehicle, names } of watched.values()) {
      const c = crafts.get(vehicle)
      if (!c || !names.includes('ATTITUDE')) continue
      const f = fastOf(c), rad = Math.PI / 180
      server.emit('watched', { key: vehicle, time: f.time, msgid: 30, name: 'ATTITUDE', data: { roll: f.roll * rad, pitch: f.pitch * rad, yaw: f.yaw * rad, rollspeed: 0.1 * Math.sin(now()), pitchspeed: 0, yawspeed: 0.05 } } as never)
    }
  }, 40)
  setInterval(publish, 200)
  setInterval(() => {
    for (const l of links.values()) {
      Object.assign(l, { bytesIn: l.bytesIn + l.bytesInPerSecond, bytesOut: l.bytesOut + l.bytesOutPerSecond, packetsIn: l.packetsIn + 120 })
      server.emit('link', l)
    }
    for (const c of crafts.values()) if (c.armed && c.battery > 5) c.battery -= 0.02
  }, 1000)
}

/** Main's part, for a page open in a plain browser. Settings last as long as the browser keeps them. */
export function startFakeDesktop(port: Port): void {
  const stored = () => JSON.parse(localStorage.getItem('tgcs:settings') ?? '{}') as Record<string, string>
  const desktop: Server<DesktopEvents> = serve<typeof desktopMethods, DesktopEvents>(port, desktopSchema, {
    'app.info': () => ({ version: '0.1.0', platform: 'linux', runtime: '', dataDir: '/home/pilot/Titan GCS', logDir: '/home/pilot/Titan GCS/logs', appLogDir: '' }),
    'settings.all': stored,
    'settings.set': ({ values }) => localStorage.setItem('tgcs:settings', JSON.stringify(Object.fromEntries(Object.entries({ ...stored(), ...values }).filter(([, v]) => v !== null)))),
    'profiles.list': () => ({ names: ['Default'], current: 'Default' }),
    'profiles.save': () => undefined,
    'profiles.load': () => undefined,
    'settings.reset': () => {
      localStorage.removeItem('tgcs:settings')
      location.reload()
    },
    'layout.custom': () => null,
    'themes.list': () => [],
    'log.recent': () => [],
    'file.open': () => null,
    'file.read': () => { throw new Error('There are no files here') },
    'file.openFiles': () => null,
    'file.save': () => null,
    'file.choosePath': () => null,
    'file.choosePaths': () => [],
    'window.popOut': ({ view, width, height }) => void window.open(`?${new URLSearchParams({ fake: '1', view }).toString()}`, view, `width=${width},height=${height}`),
    'window.fullScreen': () => false,
    'shell.openExternal': ({ url }) => void window.open(url, '_blank', 'noopener'),
    'shell.showItem': () => undefined,
    'shell.openDataFolder': () => undefined,
    'app.takeLaunches': () => [],
    'app.stayAwake': () => undefined,
    'import.offer': () => null,
    'import.look': ({ folder }) => ({ folder, settings: 212, profiles: [] }),
    'import.run': () => ({ settings: 212, profiles: [], files: 14, failed: 0 }),
    'import.decline': () => undefined,
    'update.check': () => { throw new Error('This build has no address to get updates from. New versions are installed by hand.') },
    'update.download': () => { throw new Error('Check for updates first') },
    'update.install': () => undefined,
    'bluetooth.choose': () => undefined,
    'webview.show': ({ tool }) => desktop.emit('webview', { tool, state: 'failed', error: 'There are no websites in a made-up app.' }),
    'webview.hide': () => undefined,
    'webview.reload': ({ tool }) => desktop.emit('webview', { tool, state: 'failed', error: 'There are no websites in a made-up app.' }),
    'webview.choose': () => undefined,
    'clipboard.write': ({ text }) => navigator.clipboard.writeText(text),
  })
}
