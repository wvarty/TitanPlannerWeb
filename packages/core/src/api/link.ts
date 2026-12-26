/** The link host: connections, vehicles, commands, parameters, missions, playback. */
import { linkToolsMethods, type LinkToolsEvents } from './link-tools.ts'
import { z } from 'zod'
import { shareMethods, type ShareEvents } from './share.ts'
import type { MissionItem } from '../mission/item.ts'
import type { Param } from '../params/param.ts'
import { cameraMethods, type CameraEvents } from './camera.ts'
import { method } from '../rpc/index.ts'
import { paramsMethods } from './params.ts'
import { vehicleLogsMethods } from './logs.ts'
import { planMethods } from './plan.ts'
import { connectMethods, type ConnectEvents } from './connect.ts'
import { debugMethods } from './debug.ts'
import { speechMethods, type SpeechEvents } from './speech.ts'
import { calibrationMethods, type CalibrationEvents } from './calibration.ts'
import { dronecanMethods, type DroneCanEvents } from './dronecan.ts'
import { rtkMethods, type RtkEvents } from './rtk.ts'
import { sikMethods } from './sik.ts'
import { terminalMethods } from './terminal.ts'
import { modulesMethods } from './modules.ts'
import { pluginLinkMethods } from './plugins.ts'
import { scriptsMethods, type ScriptsEvents } from './scripts.ts'
import { osdMethods } from './osd.ts'
import { ftpMethods } from './ftp.ts'
import { joystickMethods, type JoystickEvents } from './joystick.ts'
import { compassmotMethods } from './compassmot.ts'
import { px4flowMethods } from './px4flow.ts'
import { cubeidMethods } from './cubeid.ts'
import { flyExtrasMethods, type FlyExtrasEvents } from './fly-extras.ts'
import { trafficMethods, type TrafficEvents } from './traffic.ts'
import { outputsMethods, type OutputsEvents } from './outputs.ts'
import { signingMethods } from './signing.ts'
import { trackerMethods, type TrackerEvents } from './tracker.ts'
import { dowdingMethods, type DowdingEvents } from './dowding.ts'
import { remoteIdMethods, type RemoteIdEvents } from './remoteid.ts'
import { swarmMethods } from './swarm.ts'
import { passthroughMethods } from './passthrough.ts'
import { map3dMethods, type Map3DEvents } from './map3d.ts'
import { aisMethods, type AisEvents } from './ais.ts'

/** `${linkId}/${sysid}/${compid}` */
export type VehicleKey = string
export const vehicleKey = (link: string, sysid: number, compid: number): VehicleKey => `${link}/${sysid}/${compid}`

const port = z.number().int().min(1).max(65535)
/** How to make each kind of link. TP's Connection panel types. */
export const transportSpec = z.discriminatedUnion('kind', [
  /** `reset`: TP's "reset on connect", a pulse on DTR */
  z.object({ kind: z.literal('serial'), path: z.string(), baud: z.number().int().positive(), reset: z.boolean().optional() }),
  z.object({ kind: z.literal('tcp'), host: z.string(), port }),
  z.object({ kind: z.literal('udp'), port }),
  z.object({ kind: z.literal('udpcl'), host: z.string(), port }),
  z.object({ kind: z.literal('ws'), url: z.string() }),
  /** waits for one to connect to this computer */
  z.object({ kind: z.literal('tcplisten'), port }),
  /** A radio a window has open, by the id it gave `radio.open`. */
  z.object({ kind: z.enum(['ble', 'winusb', 'native']), id: z.string(), label: z.string() }),
])
export type TransportSpec = z.infer<typeof transportSpec>

export interface SerialPortInfo {
  path: string
  /** "Titan Dynamics (COM5)": TP shows the friendly name */
  description: string
  vendorId?: string | undefined
  productId?: string | undefined
  serialNumber?: string | undefined
  /** which of a board's two or more ports this is, where the system says */
  interface?: number | undefined
}

export interface VehicleInfo {
  key: VehicleKey
  linkId: string
  sysid: number
  compid: number
  /** MAV_TYPE, MAV_AUTOPILOT */
  type: number
  autopilot: number
  firmware: string
  versionString: string
  serialString: string
  frameString: string
  paramCount: number
  canNode: boolean
  /** MAV_PROTOCOL_CAPABILITY bits; 0 until the vehicle has told */
  capabilities: number
  /** where it was last sent in Guided mode; its alt is 0 until one is chosen */
  guided?: MissionItem | undefined
  /** a TitanLRS TX or receiver: part of the link, listed with it (Vehicle.radio) */
  radio?: 'TX' | 'RX'
}
export interface FtpFile {
  name: string
  fullPath: string
  isDirectory: boolean
  size: number
  /** ms since 1970, where the vehicle has it */
  modified?: number | undefined
}
/** A message someone asked to watch. Numbers as on the wire; bytes as arrays, int64 as bigint. */
export interface WatchedMessage { key: VehicleKey; name: string; time: number; data: Record<string, unknown> }
export type LinkState = 'connecting' | 'open' | 'closed' | 'playback'
export interface LinkInfo {
  id: string
  label: string
  kind: string
  state: LinkState
  /** why it closed, when it was not asked to */
  error?: string | undefined
  readOnly: boolean
  vehicles: VehicleKey[]
  bytesIn: number
  bytesOut: number
  bytesInPerSecond: number
  bytesOutPerSecond: number
  packetsIn: number
  packetsOut?: number | undefined
  packetsLost: number
  /** %, of the packets its vehicles sent over the last two seconds, those that came; undefined before one is heard */
  quality?: number | undefined
  badCrc: number
  /** ms, the longest time between two packets since it opened */
  longestGap: number
  /** what is sent: to every one of its vehicles */
  mavlink2: boolean
  signing: boolean
  tlog?: string | undefined
}

export type CommandOutcome = 'accepted' | 'rejected' | 'timeout' | 'sent'
export interface CommandResult {
  outcome: CommandOutcome
  /** MAV_RESULT when the vehicle answered */
  result?: number | undefined
  /** its name: "TEMPORARILY_REJECTED" */
  text: string
}

export interface PlaybackInfo {
  linkId: string
  file: string
  /** ms since 1970 */
  start: number
  end: number
  now: number
  speed: number
  playing: boolean
}
export interface StatusMessage {
  vehicle: VehicleKey
  time: number
  severity: number
  text: string
}
export interface MessageRate {
  msgid: number
  name: string
  hz: number
  bps: number
  count: number
}
/** Latest wins, at display rate. Angles in degrees, SI otherwise. */
export interface FastState {
  key: VehicleKey
  time: number
  roll: number
  pitch: number
  yaw: number
  lat: number
  lng: number
  alt: number
  altasl: number
  airspeed: number
  groundspeed: number
  verticalspeed: number
  groundcourse: number
  nav_roll: number
  nav_pitch: number
  nav_bearing: number
  target_bearing: number
}

const vehicle = z.string()
const missionType = z.union([z.literal(0), z.literal(1), z.literal(2)])
const num = z.number()
export const missionItem: z.ZodType<MissionItem> = z.object({
  command: num, frame: num, p1: num, p2: num, p3: num, p4: num, lat: num, lng: num, alt: num,
})
export interface Progress {
  /** 0..100, or -1 when unknown */
  percent: number
  text: string
}

/** Of a connect: the link it is making, once there is one. */
export interface ConnectProgress extends Progress { linkId?: string }

/** What LinkHost itself answers. A feature's methods are in a file of their own beside this one. */
export const baseMethods = {
  'ports.list': method(z.object({})).returns<SerialPortInfo[]>(),
  /** Resolves when two heartbeats have been seen and the parameters loaded, as TP's connect does. */
  'link.connect': method(z.object({
    transport: transportSpec, getParams: z.boolean().default(true), readOnly: z.boolean().default(false),
  })).returns<VehicleInfo, ConnectProgress>(),
  'link.disconnect': method(z.object({ linkId: z.string() })).returns<void>(),
  'link.list': method(z.object({})).returns<LinkInfo[]>(),
  'vehicle.list': method(z.object({})).returns<VehicleInfo[]>(),
  /** Every state field, SI. Diffs follow as `state` events. */
  'vehicle.state': method(z.object({ vehicle })).returns<Record<string, unknown>>(),
  'vehicle.messages': method(z.object({ vehicle })).returns<StatusMessage[]>(),
  'vehicle.modes': method(z.object({ vehicle })).returns<{ id: number; name: string }[]>(),
  /** which vehicle is selected: TP requests streams for, and speaks for, that one */
  'vehicle.select': method(z.object({ vehicle })).returns<void>(),
  'vehicle.command': method(z.object({
    vehicle, command: z.number().int(), params: z.array(num).max(7).default([]), requireAck: z.boolean().default(true),
  })).returns<CommandResult>(),
  /** x and y as on the wire: whole 1e-7 degrees for a position */
  'vehicle.commandInt': method(z.object({
    vehicle, command: z.number().int(), frame: z.number().int(), params: z.array(num).max(4), x: num, y: num, z: num,
  })).returns<CommandResult>(),
  'vehicle.arm': method(z.object({ vehicle, arm: z.boolean(), force: z.boolean().default(false) })).returns<CommandResult>(),
  'vehicle.setMode': method(z.object({ vehicle, mode: z.string() })).returns<CommandResult>(),
  'vehicle.setWPCurrent': method(z.object({ vehicle, seq: z.number().int() })).returns<CommandResult>(),
  'vehicle.guided': method(z.object({ vehicle, lat: num, lng: num, alt: num, frame: z.number().int() })).returns<void>(),
  'vehicle.setAlt': method(z.object({ vehicle, alt: num })).returns<CommandResult>(),
  'vehicle.reboot': method(z.object({ vehicle, bootloader: z.boolean().default(false) })).returns<CommandResult>(),
  /** SET_GPS_GLOBAL_ORIGIN; alt in meters above sea level */
  'vehicle.setOrigin': method(z.object({ vehicle, lat: num, lng: num, alt: num })).returns<void>(),
  /** Trigger Camera NOW */
  'vehicle.triggerCamera': method(z.object({ vehicle })).returns<CommandResult>(),
  'vehicle.getHome': method(z.object({ vehicle })).returns<{ lat: number; lng: number; alt: number }>(),
  /** MAVFTP. Data goes as base64-free bytes: the port copies them. */
  'ftp.list': method(z.object({ vehicle, path: z.string() })).returns<FtpFile[], Progress>(),
  'ftp.read': method(z.object({ vehicle, path: z.string() })).returns<Uint8Array, Progress>(),
  'ftp.write': method(z.object({ vehicle, path: z.string(), data: z.instanceof(Uint8Array) })).returns<void, Progress>(),
  'ftp.remove': method(z.object({ vehicle, path: z.string(), directory: z.boolean() })).returns<void, Progress>(),
  'ftp.rename': method(z.object({ vehicle, from: z.string(), to: z.string() })).returns<void>(),
  'ftp.createDirectory': method(z.object({ vehicle, path: z.string() })).returns<void>(),
  'params.list': method(z.object({ vehicle })).returns<Param[]>(),
  'params.refresh': method(z.object({ vehicle })).returns<Param[], Progress>(),
  'params.read': method(z.object({ vehicle, name: z.string() })).returns<Param>(),
  /** Writes in order, reporting each. A failure does not stop the rest. */
  'params.write': method(z.object({ vehicle, values: z.array(z.object({ name: z.string(), value: num })) }))
    .returns<{ name: string; ok: boolean; value?: number; error?: string }[], Progress>(),
  /** What is known of it without asking the vehicle: the item at each sequence number, home at 0 of a mission. */
  'mission.items': method(z.object({ vehicle, type: missionType.default(0) })).returns<{ seq: number; item: MissionItem }[]>(),
  'mission.read': method(z.object({ vehicle, type: missionType.default(0) })).returns<MissionItem[], Progress>(),
  'mission.write': method(z.object({ vehicle, type: missionType.default(0), items: z.array(missionItem) })).returns<void, Progress>(),
  'mission.clear': method(z.object({ vehicle, type: missionType })).returns<CommandResult>(),
  'inspector.rates': method(z.object({ vehicle })).returns<MessageRate[]>(),
  /** From now on these messages arrive as `watched` events, at most `hz` of each a second. Each window replaces its own list; an empty one stops it. */
  'inspector.watch': method(z.object({ vehicle, names: z.array(z.string()), hz: num.min(0.1).max(50).default(10), watcher: z.string() })).returns<void>(),
  'inspector.last': method(z.object({ vehicle, msgid: z.number().int() })).returns<Record<string, unknown> | null>(),
  'playback.open': method(z.object({ file: z.string() })).returns<PlaybackInfo>(),
  'playback.set': method(z.object({
    linkId: z.string(), playing: z.boolean().optional(), speed: z.number().min(0.1).max(100).optional(), seek: num.optional(),
  })).returns<PlaybackInfo>(),
  'host.configure': method(z.object({
    gcsSysid: z.number().int().min(1).max(0xffffffff).optional(), logDir: z.string().optional(),
    /** hz by stream; -1 leaves a stream alone */
    rates: z.object({ attitude: num, position: num, status: num, rc: num, sensors: num }).partial().optional(),
    connectTimeout: num.optional(), useMavFtpParams: z.boolean().optional(), autoParamCommit: z.boolean().optional(), severity: num.optional(), noRcReceiver: z.boolean().optional(),
  })).returns<void>(),
} as const
/** One line for each feature: `...rtkMethods,` */
export const linkMethods = {
  ...baseMethods,
  ...connectMethods,
  ...paramsMethods,
  ...vehicleLogsMethods,
  ...planMethods,
  ...speechMethods,
  ...debugMethods,
  ...calibrationMethods,
  ...rtkMethods,
  ...sikMethods,
  ...terminalMethods,
  ...modulesMethods,
  ...scriptsMethods,
  ...pluginLinkMethods,
  ...dronecanMethods,
  ...osdMethods,
  ...ftpMethods,
  ...joystickMethods,
  ...compassmotMethods, ...px4flowMethods,
  ...cubeidMethods,
  ...flyExtrasMethods,
  ...trafficMethods,
  ...outputsMethods,
  ...signingMethods,
  ...trackerMethods,
  ...dowdingMethods,
  ...remoteIdMethods,
  ...linkToolsMethods,
  ...map3dMethods,
  ...aisMethods,
  ...swarmMethods,
  ...cameraMethods,
  ...passthroughMethods,
  ...shareMethods,
} as const

/** A feature's events: `extends RtkEvents` */
export interface LinkEvents extends CameraEvents, ConnectEvents, SpeechEvents, CalibrationEvents, RtkEvents, ScriptsEvents, DroneCanEvents, JoystickEvents, FlyExtrasEvents, LinkToolsEvents, TrafficEvents, OutputsEvents, TrackerEvents, DowdingEvents, RemoteIdEvents, Map3DEvents, AisEvents, ShareEvents {
  link: LinkInfo
  linkRemoved: { id: string }
  vehicle: VehicleInfo
  vehicleRemoved: { key: VehicleKey }
  fast: FastState
  /** changed fields only */
  state: { key: VehicleKey; changed: Record<string, unknown> }
  message: StatusMessage
  params: { key: VehicleKey; changed: Param[] | 'all' }
  /** the whole list came, and in how many ms */
  paramsLoaded: { key: VehicleKey; count: number; ms: number; by: 'mavftp' | 'messages' }
  mission: { key: VehicleKey; type: number }
  playback: PlaybackInfo
  watched: WatchedMessage
}
