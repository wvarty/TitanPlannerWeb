/** The gimbals of one vehicle through its gimbal manager. TP GimbalManagerProtocol.cs; mavlink.io/en/services/gimbal_v2.html */
import { GIMBAL_DEVICE_FLAGS as DEV, GIMBAL_MANAGER_CAP_FLAGS as CAP, GIMBAL_MANAGER_FLAGS as FLAG, MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'
import type { Command } from './camera.ts'
import { eulerOf, fromEuler, multiply, RAD, wrap180, type Quat } from './rotation.ts'

/** a gimbal's command, or what the gimbal has told it can't do */
export type GimbalCommand = Command | { missing: string }
export interface GimbalInfo { found: boolean; canRetract: boolean; canNeutral: boolean; canPoint: boolean; canPointLocation: boolean; canLock: boolean; canFollow: boolean; pitch: number | null; yaw: number | null }
export interface RoiTarget { lat: number; lng: number; alt: number; frame: number }

/** Everything by gimbal device id; 0 is the first (lowest) one. */
export class GimbalManager {
  readonly information = new Map<number, MavMessages['GIMBAL_MANAGER_INFORMATION']>()
  readonly status = new Map<number, MavMessages['GIMBAL_MANAGER_STATUS']>()
  readonly attitude = new Map<number, MavMessages['GIMBAL_DEVICE_ATTITUDE_STATUS']>()

  handle(f: MavFrame): boolean {
    const put = <T extends { gimbal_device_id: number }>(map: Map<number, T>, d: T) => {
      map.set(d.gimbal_device_id, d)
      if (d.gimbal_device_id <= (map.get(0)?.gimbal_device_id ?? Infinity)) map.set(0, d)
      return true
    }
    if (f.is('GIMBAL_MANAGER_INFORMATION')) return put(this.information, f.data)
    if (f.is('GIMBAL_MANAGER_STATUS')) put(this.status, f.data)
    else if (f.is('GIMBAL_DEVICE_ATTITUDE_STATUS')) put(this.attitude, f.data)
    return false
  }
  can(cap: number, id = 0): boolean { return ((this.information.get(id)?.cap_flags ?? 0) & cap) !== 0 }
  #flag(flag: number, id: number): boolean { return ((this.status.get(id)?.flags ?? 0) & flag) !== 0 }
  /** older gimbals tell neither frame: the yaw is the vehicle's unless it is locked */
  yawInVehicleFrame(id = 0): boolean {
    const [earth, vehicle] = [this.#flag(DEV.YAW_IN_EARTH_FRAME, id), this.#flag(DEV.YAW_IN_VEHICLE_FRAME, id)]
    return earth || vehicle ? vehicle : !this.#flag(DEV.YAW_LOCK, id)
  }
  /** Its attitude over the earth. `vehicleYaw` in degrees. */
  attitudeOf(vehicleYaw: number, id = 0): Quat | undefined {
    const q = this.attitude.get(id)?.q as unknown as Quat | undefined
    return q && (this.yawInVehicleFrame(id) ? multiply(fromEuler(0, 0, vehicleYaw * RAD), q) : q)
  }
  info(vehicleYaw: number): GimbalInfo {
    const q = this.attitudeOf(vehicleYaw)
    const e = q && eulerOf(q)
    return {
      found: this.information.size > 0, canRetract: this.can(CAP.HAS_RETRACT), canNeutral: this.can(CAP.HAS_NEUTRAL), canPoint: this.can(CAP.CAN_POINT_LOCATION_LOCAL),
      canPointLocation: this.can(CAP.CAN_POINT_LOCATION_GLOBAL), canLock: this.can(CAP.HAS_YAW_LOCK), canFollow: this.can(CAP.HAS_YAW_FOLLOW),
      pitch: e ? e.pitch / RAD : null, yaw: e ? ((e.yaw / RAD) + 360) % 360 : null,
    }
  }

  // ---- what is sent. NaN leaves an angle or a rate alone

  #pitchYaw(pitch: number, yaw: number, pitchRate: number, yawRate: number, flags: number, id: number): Command {
    return { command: MAV_CMD.DO_GIMBAL_MANAGER_PITCHYAW, params: [pitch, yaw, pitchRate, yawRate, flags, 0, id] }
  }
  /** what it lacks of these, said in words */
  #need(id: number, ...caps: (readonly [needed: boolean, cap: number, what: string])[]): { missing: string } | undefined {
    if (this.information.size === 0) return { missing: 'The vehicle has not reported a gimbal' }
    const lacks = caps.find(([needed, cap]) => needed && !this.can(cap, id))
    return lacks && { missing: `The gimbal can't ${lacks[2]}` }
  }
  #axes(pitch: number, yaw: number, lock: boolean) {
    return [
      [pitch !== 0, CAP.HAS_PITCH_AXIS, 'tilt'], [yaw !== 0, CAP.HAS_YAW_AXIS, 'pan'],
      [yaw !== 0 && lock, CAP.HAS_YAW_LOCK, 'lock its yaw'], [yaw !== 0 && !lock, CAP.HAS_YAW_FOLLOW, "follow the vehicle's yaw"],
    ] as const
  }
  retract(id = 0): GimbalCommand { return this.#need(id, [true, CAP.HAS_RETRACT, 'retract']) ?? this.#pitchYaw(NaN, NaN, NaN, NaN, FLAG.RETRACT, id) }
  neutral(id = 0): GimbalCommand { return this.#need(id, [true, CAP.HAS_NEUTRAL, 'go to neutral']) ?? this.#pitchYaw(NaN, NaN, NaN, NaN, FLAG.NEUTRAL, id) }
  angles(pitch: number, yaw: number, lock: boolean, id = 0): GimbalCommand {
    return this.#need(id, [true, CAP.CAN_POINT_LOCATION_LOCAL, 'be pointed'], ...this.#axes(pitch, yaw, lock)) ??
      this.#pitchYaw(wrap180(pitch), wrap180(yaw), NaN, NaN, lock ? FLAG.YAW_LOCK : 0, id)
  }
  /** degrees a second */
  rates(pitch: number, yaw: number, lock: boolean, id = 0): GimbalCommand {
    return this.#need(id, ...this.#axes(pitch, yaw, lock)) ?? this.#pitchYaw(NaN, NaN, pitch, yaw, lock ? FLAG.YAW_LOCK : 0, id)
  }
  /** points it along an attitude over the earth */
  attitudeTo(q: Quat, lock: boolean, vehicleYaw: number, id = 0): GimbalCommand {
    const { pitch, yaw } = eulerOf(q)
    return this.angles(pitch / RAD, yaw / RAD - (lock ? 0 : vehicleYaw), lock, id)
  }
  /** MAV_CMD_DO_SET_ROI_LOCATION, as a COMMAND_INT */
  roi(to: RoiTarget, id = 0): { missing: string } | { command: number; frame: number; params: number[]; x: number; y: number; z: number } {
    return this.#need(id, [true, CAP.CAN_POINT_LOCATION_GLOBAL, 'point at a place']) ??
      { command: MAV_CMD.DO_SET_ROI_LOCATION, frame: to.frame, params: [id, 0, 0, 0], x: Math.trunc(to.lat * 1e7), y: Math.trunc(to.lng * 1e7), z: to.alt }
  }
  static roiNone(id = 0): Command { return { command: MAV_CMD.DO_SET_ROI_NONE, params: [id] } }
  roiSysid(sysid: number, id = 0): GimbalCommand {
    // carried in a float: above this not every id can be told from the next
    if (sysid > 0x1000000) return { missing: "The system id is too large for the gimbal's command" }
    return this.#need(id, [true, CAP.CAN_POINT_LOCATION_GLOBAL, 'follow a vehicle']) ?? { command: MAV_CMD.DO_SET_ROI_SYSID, params: [sysid, id] }
  }
}
/** what Home and a point of interest are sent in */
export const ROI_FRAME = MAV_FRAME.GLOBAL
