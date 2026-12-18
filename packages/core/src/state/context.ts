import type { MissionItem } from '../mission/item.ts'
import type { ParamList } from '../params/param.ts'

/** TP's Firmwares enum, by name. */
export type Firmware = 'ArduPlane' | 'ArduCopter2' | 'ArduRover' | 'ArduSub' | 'Ateryx' | 'ArduTracker' | 'Gimbal' | 'PX4' | 'Other' | 'TitanLRS'

/** What CurrentState may ask of the vehicle it belongs to. */
export interface VehicleContext {
  readonly sysid: number
  readonly compid: number
  /** MAV_TYPE, MAV_AUTOPILOT */
  readonly aptype: number
  readonly apname: number
  readonly firmware: Firmware
  readonly params: ParamList
  readonly fence: ReadonlyMap<number, MissionItem>
  /** ms since 1970; the log's clock during playback */
  readonly lastValidPacket: number
  readonly packetsLost: number
  readonly packetsNotLost: number
  readonly playback: boolean
  readonly connected: boolean
  now(): number
}
