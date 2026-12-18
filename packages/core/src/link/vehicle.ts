import { RecentLoss } from './recent-loss.ts'
import type { StatusMessage, VehicleInfo } from '../api/link.ts'
import { vehicleKey } from '../api/link.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import { Signer } from '../mavlink/frame.ts'
import { MAV_AUTOPILOT, MAV_PROTOCOL_CAPABILITY, MAV_TYPE } from '../mavlink/generated/enums.ts'
import type { MissionItem, MissionType } from '../mission/item.ts'
import { ParamList } from '../params/param.ts'
import type { Firmware, VehicleContext } from '../state/context.ts'
import { CurrentState } from '../state/current-state.ts'
import type { Link } from './link.ts'

interface RateEntry { hz: number; last: number; count: number; bytes: number }

/** One component of one system on one link. TP MAVState.cs. */
export class Vehicle implements VehicleContext {
  readonly link: Link
  readonly sysid: number
  readonly compid: number
  readonly key: string
  aptype = 0
  apname = 0
  /** HEARTBEAT custom_mode, which TitanLRS components set to their marker. TP MAVState.apcustommode */
  apcustommode = 0
  firmware: Firmware = 'ArduCopter2'
  versionString = ''
  softwareVersions = ''
  serialString = ''
  frameString = ''
  mavlinkv2 = false
  highLatency = false
  canNode = false
  readonly params = new ParamList()
  readonly paramTypes = new Map<string, number>()
  readonly mission = new Map<number, MissionItem>()
  readonly fence = new Map<number, MissionItem>()
  readonly rally = new Map<number, MissionItem>()
  #guided: MissionItem | undefined
  /** the last 1000 status texts */
  readonly messages: StatusMessage[] = []
  /** ms since 1970 */
  lastValidPacket = 0
  /** every packet received from it, since it was first heard */
  packetsReceived = 0
  readonly #recent = new RecentLoss()
  /** packets lost, from the sequence numbers, over the last two seconds (RecentLoss) */
  get packetsLost(): number { return this.#recent.counts(this.now()).lost }
  /** packets received over the last two seconds */
  get packetsNotLost(): number { return this.#recent.counts(this.now()).received }
  /** starts the counts over, as a connect does */
  resetLoss(): void { this.#recent.reset() }
  syncLost = 0
  signing = false
  signingKey: Uint8Array | undefined
  signer: Signer | undefined
  timeOffsetNs = 0
  /** when the streams were last asked for */
  streamsAsked = -Infinity
  paramPoll = 0
  /** seen a heartbeat, so listed */
  visible = false
  readonly rates = new Map<number, RateEntry>()
  readonly lastFrames = new Map<number, MavFrame>()
  readonly state: CurrentState
  #seq = 0
  #seqMask = 0n

  constructor(link: Link, sysid: number, compid: number, seq: number) {
    this.link = link
    this.sysid = sysid
    this.compid = compid
    this.key = vehicleKey(link.id, sysid, compid)
    this.#seq = seq
    this.state = new CurrentState(this)
  }

  now(): number { return this.link.now() }
  /** where it was last sent in Guided mode */
  get guided(): MissionItem | undefined { return this.#guided }
  set guided(item: MissionItem | undefined) {
    this.#guided = item
    if (this.visible) this.link.vehicleChanged(this)
  }
  /**
   * A TitanLRS TX or receiver, by the TLRS of its heartbeat: part of the link. It is listed with its link, not among the
   * aircraft, and is not chosen by itself while an aircraft is there; a person can still choose it, for its parameters.
   * spec/docs/11-decisions-needed.md, F-29.
   */
  get radio(): 'TX' | 'RX' | undefined {
    return this.firmware !== 'TitanLRS' ? undefined : this.compid === TITANLRS_TX_COMPID ? 'TX' : 'RX'
  }
  get playback(): boolean { return this.link.playback }
  get connected(): boolean { return this.link.isOpen }
  get capabilities(): number { return Number(this.state.capabilities) }
  hasCapability(c: number | bigint): boolean { return (BigInt(this.capabilities) & BigInt(c)) !== 0n }
  /** TP MAVState.MissionInt */
  get missionInt(): boolean {
    return this.hasCapability(MAV_PROTOCOL_CAPABILITY.MISSION_INT) || this.apname === MAV_AUTOPILOT.ARDUPILOTMEGA
  }
  /** Integer parameters travel as their bits rather than as a float's value. */
  get byteParams(): boolean {
    return !(this.hasCapability(MAV_PROTOCOL_CAPABILITY.PARAM_FLOAT) || this.apname === MAV_AUTOPILOT.ARDUPILOTMEGA)
  }
  items(type: MissionType): Map<number, MissionItem> {
    return type === 1 ? this.fence : type === 2 ? this.rally : this.mission
  }
  setSigningKey(key: Uint8Array | undefined): void {
    this.signingKey = key
    this.signer = key && new Signer(key, this.link.signLinkId)
    this.signing = key !== undefined
    if (key) this.mavlinkv2 = true
  }

  get info(): VehicleInfo {
    return {
      key: this.key, linkId: this.link.id, sysid: this.sysid, compid: this.compid, type: this.aptype, autopilot: this.apname,
      firmware: this.firmware, versionString: this.versionString, serialString: this.serialString, frameString: this.frameString,
      paramCount: this.params.size, canNode: this.canNode, capabilities: this.capabilities, guided: this.#guided,
      ...(this.radio && { radio: this.radio }),
    }
  }

  /**
   * Counts lost packets from the sequence number, as TP readPacketAsync, but over the last two seconds rather than TP's
   * counts that fade by 0.8 every 5 s (RecentLoss). Returns how many this one shows were lost.
   */
  countPacket(frame: MavFrame, wall: number): number {
    const now = this.now()
    const delta = (frame.seq - this.#seq) & 0xff
    const behind = 0x100 - delta
    const lateBit = behind <= 64 ? 1n << BigInt(behind - 1) : 0n
    let lost = 0
    if (delta === 0) {
      // the first packet, or a repeat
    } else if (lateBit !== 0n && (this.#seqMask & lateBit) === 0n && wall - this.lastValidPacket < 1000) {
      // a packet that arrived out of order was not lost after all
      this.#seqMask |= lateBit
      this.#recent.found(now)
    } else {
      lost = delta - 1
      if (lost) {
        this.syncLost++
        this.#recent.lost(now, lost)
      }
      this.#seqMask = delta < 64 ? BigInt.asUintN(64, this.#seqMask << BigInt(delta)) : 0n
      if (delta <= 64) this.#seqMask |= 1n << BigInt(delta - 1)
      this.#seq = frame.seq
    }
    this.#recent.received(now)
    this.packetsReceived++

    const r = this.rates.get(frame.msgid)
    if (!r) this.rates.set(frame.msgid, { hz: 0, last: wall, count: 1, bytes: frame.bytes.length })
    else {
      const hz = 1000 / (wall - r.last)
      r.hz = Number.isFinite(hz) ? (hz + r.hz) / 2 : r.hz
      r.last = wall
      r.count++
      r.bytes += frame.bytes.length
    }
    this.lastFrames.set(frame.msgid, frame)
    return lost
  }

  /** TP MAVLinkInterface.setAPType */
  updateFirmware(): void {
    const t = this.aptype
    if (this.apname === MAV_AUTOPILOT.ARDUPILOTMEGA) {
      const hit = VERSION_PREFIXES.find(([p]) => this.versionString.startsWith(p))
      if (hit) this.firmware = hit[1]
      else if (t === MAV_TYPE.FIXED_WING || t === MAV_TYPE.FLAPPING_WING || (t >= MAV_TYPE.VTOL_TAILSITTER_DUOROTOR && t <= MAV_TYPE.VTOL_RESERVED5)) this.firmware = 'ArduPlane'
      else if (COPTER_TYPES.has(t)) this.firmware = 'ArduCopter2'
      else if (t === MAV_TYPE.GROUND_ROVER || t === MAV_TYPE.SURFACE_BOAT) this.firmware = 'ArduRover'
      else if (t === MAV_TYPE.SUBMARINE) this.firmware = 'ArduSub'
      else if (t === MAV_TYPE.ANTENNA_TRACKER) this.firmware = 'ArduTracker'
      else this.firmware = 'Other'
    } else if (this.apname === MAV_AUTOPILOT.UDB) {
      if (t === MAV_TYPE.FIXED_WING) this.firmware = 'ArduPlane'
    } else if (this.apname === MAV_AUTOPILOT.GENERIC) {
      if (t === MAV_TYPE.FIXED_WING) this.firmware = 'Ateryx'
    } else if (this.apname === MAV_AUTOPILOT.PX4) this.firmware = 'PX4'
    // a TitanLRS TX or receiver: not an autopilot, with "TLRS" as its custom_mode (TP fork, MAVLinkInterface.setAPType)
    else if (this.apname === MAV_AUTOPILOT.INVALID && this.apcustommode === TITANLRS_HEARTBEAT_MARKER) this.firmware = 'TitanLRS'
    else if (t === MAV_TYPE.GIMBAL) this.firmware = 'Gimbal'
  }
}

/** HEARTBEAT custom_mode of TitanLRS components, ASCII "TLRS". TP fork MAVLinkInterface.TitanLRSHeartbeatMarker */
export const TITANLRS_HEARTBEAT_MARKER = 0x544c5253
/** TitanLRS's TX is the UART bridge component; its receiver the telemetry radio (TitanLRS tx_mavlink.h, rx_mavlink.h) */
export const TITANLRS_TX_COMPID = 241

const VERSION_PREFIXES: readonly (readonly [string, Firmware])[] = [
  ['ArduPlane V', 'ArduPlane'], ['ArduCopter V', 'ArduCopter2'], ['Blimp V', 'ArduCopter2'],
  ['ArduRover V', 'ArduRover'], ['ArduSub V', 'ArduSub'], ['AntennaTracker V', 'ArduTracker'],
]
const COPTER_TYPES: ReadonlySet<number> = new Set([
  MAV_TYPE.QUADROTOR, MAV_TYPE.TRICOPTER, MAV_TYPE.HEXAROTOR, MAV_TYPE.OCTOROTOR, MAV_TYPE.HELICOPTER, MAV_TYPE.DODECAROTOR, MAV_TYPE.COAXIAL,
])
