import { MAV_SYS_STATUS_SENSOR as S } from '../mavlink/generated/enums.ts'

/** SYS_STATUS's sensor bits by TP's names. TP CurrentState.cs Mavlink_Sensors. */
const BITS = {
  gyro: S._3D_GYRO,
  accelerometer: S._3D_ACCEL,
  compass: S._3D_MAG,
  barometer: S.ABSOLUTE_PRESSURE,
  differential_pressure: S.DIFFERENTIAL_PRESSURE,
  gps: S.GPS,
  optical_flow: S.OPTICAL_FLOW,
  VISION_POSITION: S.VISION_POSITION,
  LASER_POSITION: S.LASER_POSITION,
  GROUND_TRUTH: S.EXTERNAL_GROUND_TRUTH,
  rate_control: S.ANGULAR_RATE_CONTROL,
  attitude_stabilization: S.ATTITUDE_STABILIZATION,
  yaw_position: S.YAW_POSITION,
  altitude_control: S.Z_ALTITUDE_CONTROL,
  xy_position_control: S.XY_POSITION_CONTROL,
  motor_control: S.MOTOR_OUTPUTS,
  rc_receiver: S.RC_RECEIVER,
  gyro2: S._3D_GYRO2,
  accel2: S._3D_ACCEL2,
  mag2: S._3D_MAG2,
  geofence: S.MAV_SYS_STATUS_GEOFENCE,
  ahrs: S.MAV_SYS_STATUS_AHRS,
  terrain: S.MAV_SYS_STATUS_TERRAIN,
  revthrottle: S.MAV_SYS_STATUS_REVERSE_MOTOR,
  logging: S.MAV_SYS_STATUS_LOGGING,
  battery: S.BATTERY,
  proximity: S.PROXIMITY,
  satcom: S.SATCOM,
  prearm: S.MAV_SYS_STATUS_PREARM_CHECK,
} as const
export type SensorName = keyof typeof BITS
export const SENSOR_NAMES = Object.keys(BITS) as SensorName[]
export type SensorValues = Record<SensorName, boolean> & { Value: number; seen: boolean }

export class MavlinkSensors {
  /** a SYS_STATUS has set it */
  seen = false
  #value = 0
  #plain: SensorValues | undefined

  get Value(): number {
    return this.#value
  }
  set Value(v: number) {
    this.seen = true
    if (v !== this.#value || !this.#plain?.seen) this.#plain = undefined
    this.#value = v
  }
  /** A structured-clone safe copy, the same object until the value changes. */
  plain(): SensorValues {
    return (this.#plain ??= {
      ...(Object.fromEntries(SENSOR_NAMES.map((n) => [n, this.#has(BITS[n])])) as Record<SensorName, boolean>),
      Value: this.#value,
      seen: this.seen,
    })
  }
  toString(): string {
    return this.#value.toString(2)
  }
  #has(bit: number): boolean {
    return (this.#value & bit) !== 0
  }

  get gyro(): boolean { return this.#has(BITS.gyro) }
  get accelerometer(): boolean { return this.#has(BITS.accelerometer) }
  get compass(): boolean { return this.#has(BITS.compass) }
  get barometer(): boolean { return this.#has(BITS.barometer) }
  get differential_pressure(): boolean { return this.#has(BITS.differential_pressure) }
  get gps(): boolean { return this.#has(BITS.gps) }
  get optical_flow(): boolean { return this.#has(BITS.optical_flow) }
  get VISION_POSITION(): boolean { return this.#has(BITS.VISION_POSITION) }
  get LASER_POSITION(): boolean { return this.#has(BITS.LASER_POSITION) }
  get GROUND_TRUTH(): boolean { return this.#has(BITS.GROUND_TRUTH) }
  get rate_control(): boolean { return this.#has(BITS.rate_control) }
  get attitude_stabilization(): boolean { return this.#has(BITS.attitude_stabilization) }
  get yaw_position(): boolean { return this.#has(BITS.yaw_position) }
  get altitude_control(): boolean { return this.#has(BITS.altitude_control) }
  get xy_position_control(): boolean { return this.#has(BITS.xy_position_control) }
  get motor_control(): boolean { return this.#has(BITS.motor_control) }
  get rc_receiver(): boolean { return this.#has(BITS.rc_receiver) }
  get gyro2(): boolean { return this.#has(BITS.gyro2) }
  get accel2(): boolean { return this.#has(BITS.accel2) }
  get mag2(): boolean { return this.#has(BITS.mag2) }
  get geofence(): boolean { return this.#has(BITS.geofence) }
  get ahrs(): boolean { return this.#has(BITS.ahrs) }
  get terrain(): boolean { return this.#has(BITS.terrain) }
  get revthrottle(): boolean { return this.#has(BITS.revthrottle) }
  get logging(): boolean { return this.#has(BITS.logging) }
  get battery(): boolean { return this.#has(BITS.battery) }
  get proximity(): boolean { return this.#has(BITS.proximity) }
  get satcom(): boolean { return this.#has(BITS.satcom) }
  get prearm(): boolean { return this.#has(BITS.prearm) }
}
