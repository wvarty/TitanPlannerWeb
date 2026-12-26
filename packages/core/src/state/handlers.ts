/**
 * What each message does to the state. TP CurrentState.cs Parent_OnPacketReceived; HOME_POSITION is from
 * MAVLinkInterface.cs, which sets the home there. TP's switch also names some eighty messages that do nothing.
 */
import type { MavFrame } from '../mavlink/frame.ts'
import {
  EKF_STATUS_FLAGS, ESTIMATOR_STATUS_FLAGS, FENCE_BREACH, GPS_FIX_TYPE, HL_FAILURE_FLAG, MAV_FRAME, MAV_MODE_FLAG,
  MAV_POWER_STATUS, MAV_SENSOR_ORIENTATION, MAV_STATE, MAV_TYPE, MLRS_RADIO_LINK_STATS_FLAGS, PID_TUNING_AXIS,
} from '../mavlink/generated/enums.ts'
import type { MavMessageName, MavMessages } from '../mavlink/payload.ts'
import type { CurrentState } from './current-state.ts'
import type { StateFields } from './fields.ts'
import type { Internals } from './internals.ts'
import { getModesList } from './modes.ts'
import type { SensorName } from './sensors.ts'
import type { StateStrings } from './strings.ts'

type Handler<N extends MavMessageName> = (cs: CurrentState, m: MavMessages[N], x: Internals, frame: MavFrame) => void

const rad2deg = 180 / Math.PI
const INT32_MAX = 2147483647
const U16_MAX = 65535
const I16_MAX = 32767

/** The vehicle's own packets, its radio's whoever sent them, and its other components' named values. */
export function isForVehicle(cs: CurrentState, frame: MavFrame): boolean {
  const { sysid, compid } = cs.vehicle
  if (frame.sysid === sysid && frame.compid === compid) return true
  if (frame.is('RADIO') || frame.is('RADIO_STATUS')) return true
  // a radio's own report: TitanLRS sends it as a component of the vehicle, mLRS under a number of its own and names the vehicle
  if (frame.is('MLRS_RADIO_LINK_STATS')) return frame.sysid === sysid || frame.as('MLRS_RADIO_LINK_STATS').target_system === sysid
  if (frame.is('MLRS_RADIO_LINK_INFORMATION')) return frame.sysid === sysid || frame.as('MLRS_RADIO_LINK_INFORMATION').target_system === sysid
  return frame.sysid === sysid && frame.is('NAMED_VALUE_FLOAT') && cs.options.propagateNamedFloats
}

export function dispatch(cs: CurrentState, frame: MavFrame, x: Internals): void {
  const handler = frame.def && (handlers[frame.def.name] as Handler<MavMessageName> | undefined)
  handler?.(cs, frame.data as MavMessages[MavMessageName], x, frame)
}

function findMode(cs: CurrentState, x: Internals, customMode: number): void {
  const found = getModesList(cs.firmware, cs.options.modeValues)?.find((m) => m.id === customMode)
  if (!found) return
  cs.mode = found.name
  x.mode = customMode
}

// ---- families of numbered fields

/** Sets fields whose names are worked out; the names are the caller's to get right. */
const setAll = (cs: CurrentState, values: Record<string, number>): void => void Object.assign(cs, values)

type EscTelemetry = MavMessages['ESC_TELEMETRY_1_TO_4']
const escTelemetry = (first: number) => (cs: CurrentState, m: EscTelemetry): void => {
  for (let i = 0; i < 4; i++) {
    const esc = `esc${first + i}`
    setAll(cs, {
      [`${esc}_volt`]: m.voltage[i]! / 100, [`${esc}_curr`]: m.current[i]! / 100,
      [`${esc}_rpm`]: m.rpm[i]!, [`${esc}_temp`]: m.temperature[i]!,
    })
  }
}

function rcIn(cs: CurrentState, m: MavMessages['RC_CHANNELS'] | MavMessages['RC_CHANNELS_RAW'], count: number): void {
  const raw = m as unknown as Record<string, number>
  for (let i = 1; i <= count; i++) setAll(cs, { [`ch${i}in`]: raw[`chan${i}_raw`]! })
}

type ScaledImu = Pick<MavMessages['HIGHRES_IMU'], 'xacc' | 'yacc' | 'zacc' | 'xgyro' | 'ygyro' | 'zgyro' | 'xmag' | 'ymag' | 'zmag'>
type ImuSuffix = '' | '2' | '3'
const acc = (cs: CurrentState, n: ImuSuffix, m: ScaledImu): void => setAll(cs, { [`ax${n}`]: m.xacc, [`ay${n}`]: m.yacc, [`az${n}`]: m.zacc })
const gyro = (cs: CurrentState, n: ImuSuffix, m: ScaledImu): void => setAll(cs, { [`gx${n}`]: m.xgyro, [`gy${n}`]: m.ygyro, [`gz${n}`]: m.zgyro })
const mag = (cs: CurrentState, n: ImuSuffix, m: ScaledImu): void => setAll(cs, { [`mx${n}`]: m.xmag, [`my${n}`]: m.ymag, [`mz${n}`]: m.zmag })
function imu(cs: CurrentState, n: ImuSuffix, m: ScaledImu & { temperature: number }): void {
  acc(cs, n, m)
  gyro(cs, n, m)
  mag(cs, n, m)
  setAll(cs, { [`imu${n || 1}_temp`]: m.temperature / 100 })
}

// ---- EKF

/** ESTIMATOR_STATUS as the equivalent EKF_STATUS_REPORT. The innovation test ratios have the same meaning in both. */
function ekfFromEstimator(m: MavMessages['ESTIMATOR_STATUS']): MavMessages['EKF_STATUS_REPORT'] {
  // flag bits 1 to 512 have the same meaning in both messages
  let flags = m.flags & 0x3ff
  if (m.flags & ESTIMATOR_STATUS_FLAGS.ESTIMATOR_GPS_GLITCH) flags |= EKF_STATUS_FLAGS.EKF_GPS_GLITCHING
  // ESTIMATOR_UNINITIALIZED, proposed in mavlink/mavlink#2663 and not yet in the definitions
  if (m.flags & 4096) flags |= EKF_STATUS_FLAGS.EKF_UNINITIALIZED
  // a ratio is NaN when its measurement is not being fused
  const ratio = (v: number): number => (Number.isFinite(v) ? v : 0)
  return {
    velocity_variance: ratio(m.vel_ratio), pos_horiz_variance: ratio(m.pos_horiz_ratio), pos_vert_variance: ratio(m.pos_vert_ratio),
    compass_variance: ratio(m.mag_ratio), terrain_alt_variance: ratio(m.hagl_ratio), flags, airspeed_variance: ratio(m.tas_ratio),
  }
}

/** A variance: typically 0 to 1; over 0.5 is amber, 1 and over a rejected measurement, red. */
function ekf(cs: CurrentState, m: MavMessages['EKF_STATUS_REPORT'], accelError: boolean): void {
  const s = cs.options.strings
  cs.ekfvelv = m.velocity_variance
  cs.ekfcompv = m.compass_variance
  cs.ekfposhor = m.pos_horiz_variance
  cs.ekfposvert = m.pos_vert_variance
  cs.ekfteralt = m.terrain_alt_variance
  cs.ekfflags = m.flags
  cs.ekfstatus = Math.max(cs.ekfvelv, cs.ekfcompv, cs.ekfposhor, cs.ekfposvert, cs.ekfteralt)
  if (cs.ekfvelv >= 1) cs.messageHigh = `${s.ERROR} ${s.velocity_variance}`
  if (cs.ekfcompv >= 1) cs.messageHigh = `${s.ERROR} ${s.compass_variance}`
  if (cs.ekfposhor >= 1) cs.messageHigh = `${s.ERROR} ${s.pos_horiz_variance}`
  if (cs.ekfposvert >= 1) cs.messageHigh = `${s.ERROR} ${s.pos_vert_variance}`
  if (cs.ekfteralt >= 1) cs.messageHigh = `${s.ERROR} ${s.terrain_alt_variance}`

  if (!(m.flags & EKF_STATUS_FLAGS.EKF_ATTITUDE)) cs.ekfstatus = 1
  // there is GPS and no horizontal velocity
  if (!(m.flags & EKF_STATUS_FLAGS.EKF_VELOCITY_HORIZ) && cs.gpsstatus > 0) cs.ekfstatus = 1
  if (m.flags & EKF_STATUS_FLAGS.EKF_UNINITIALIZED) cs.ekfstatus = 1
  if (accelError) {
    cs.ekfstatus = 1
    cs.messageHigh = `${s.ERROR} ${s.ekf_accel_error}`
  }
}

// ---- SYS_STATUS

/** The sensors that are there and on but not healthy, the first one found being the one told of. */
const BAD_SENSORS: readonly (readonly [SensorName, keyof StateStrings])[] = [
  ['gps', 'BadGPSHealth'],
  ['gyro', 'BadGyroHealth'],
  ['accelerometer', 'BadAccelHealth'],
  ['compass', 'BadCompassHealth'],
  ['barometer', 'BadBaroHealth'],
  ['LASER_POSITION', 'BadLiDARHealth'],
  ['optical_flow', 'BadOptFlowHealth'],
  ['VISION_POSITION', 'Bad_Vision_Position'],
  ['terrain', 'BadorNoTerrainData'],
  ['geofence', 'GeofenceBreach'],
  ['ahrs', 'BadAHRS'],
  ['rc_receiver', 'NORCReceiver'],
  ['battery', 'Bad_Battery'],
  ['proximity', 'Bad_Proximity'],
  ['satcom', 'Bad_SatCom'],
  ['differential_pressure', 'BadAirspeed'],
]

// ---- BATTERY_STATUS

const cell = (mv: number): number => (mv === U16_MAX ? 0 : mv / 1000)

function battery(cs: CurrentState, m: MavMessages['BATTERY_STATUS'], x: Internals): void {
  if (m.id > 8) return
  const cells = [...m.voltages, ...m.voltages_ext]
  // the cells' sum, as the 65.5 V of SYS_STATUS is not enough. A monitor without cells has its voltage in the first
  const voltage = cells.reduce((sum, mv) => sum + cell(mv), 0)
  const n = m.id === 0 ? '' : String(m.id + 1)
  if (m.id === 0) {
    if (m.voltages[0] !== U16_MAX) cells.forEach((mv, i) => setAll(cs, { [`battery_cell${i + 1}`]: cell(mv) }))
    cs.battery_usedwh = m.energy_consumed / 36 // hJ to Wh
  }
  // past the setters of the first two, which are for SYS_STATUS and BATTERY2
  const current = m.current_battery / 100
  if (m.id === 0) x.current = current
  else if (m.id === 1) x.current2 = current
  else setAll(cs, { [`current${n}`]: current })
  setAll(cs, {
    [`battery_usedmah${n}`]: m.current_consumed, [`battery_remaining${n}`]: m.battery_remaining,
    [`battery_voltage${n}`]: voltage, [`battery_remainmin${n}`]: m.time_remaining / 60,
  })
  if (m.temperature !== I16_MAX) setAll(cs, { [`battery_temp${n}`]: m.temperature / 100 })
}

// ---- radio

function radio(cs: CurrentState, m: MavMessages['RADIO_STATUS']): void {
  cs.rssi = m.rssi
  cs.remrssi = m.remrssi
  cs.txbuffer = m.txbuf
  cs.rxerrors = m.rxerrors
  cs.noise = m.noise
  cs.remnoise = m.remnoise
  cs.fixedp = m.fixed
}

const U8_MAX = 255
const I8_MAX = 127
/** NaN in place of the number a message has for "unknown". */
const unless = (unknown: number, v: number): number => (v === unknown ? NaN : v)

/**
 * tools/mavgen/message_definitions/storm32.xml MLRS_RADIO_LINK_STATS. "Rx" is the vehicle's end, so what it receives is the uplink.
 * Without RSSI_DBM the RSSI is in units of the radio's own, from 0 to 254, and is not shown as dBm.
 */
function radioLinkStats(cs: CurrentState, m: MavMessages['MLRS_RADIO_LINK_STATS']): void {
  const has = (flag: number) => (m.flags & flag) !== 0
  // 0 is no reception
  const dbm = (v: number) => (!has(MLRS_RADIO_LINK_STATS_FLAGS.RSSI_DBM) || v === 0 || v === U8_MAX ? NaN : -v)
  cs.mlrs_lq_up = unless(U8_MAX, m.rx_LQ_rc)
  cs.mlrs_lq_up_mav = unless(U8_MAX, m.rx_LQ_ser)
  cs.mlrs_rssi_up1 = dbm(m.rx_rssi1)
  cs.mlrs_rssi_up2 = dbm(m.rx_rssi2)
  cs.mlrs_snr_up1 = unless(I8_MAX, m.rx_snr1)
  cs.mlrs_snr_up2 = unless(I8_MAX, m.rx_snr2)
  cs.mlrs_lq_down = unless(U8_MAX, m.tx_LQ_ser)
  cs.mlrs_rssi_down1 = dbm(m.tx_rssi1)
  cs.mlrs_rssi_down2 = dbm(m.tx_rssi2)
  cs.mlrs_snr_down1 = unless(I8_MAX, m.tx_snr1)
  cs.mlrs_snr_down2 = unless(I8_MAX, m.tx_snr2)
  cs.mlrs_antenna_rx = has(MLRS_RADIO_LINK_STATS_FLAGS.RX_RECEIVE_ANTENNA2) ? 2 : 1
  // 3 for both; with neither the first is assumed
  cs.mlrs_antenna_tx = (has(MLRS_RADIO_LINK_STATS_FLAGS.TX_TRANSMIT_ANTENNA1) ? 1 : 0) + (has(MLRS_RADIO_LINK_STATS_FLAGS.TX_TRANSMIT_ANTENNA2) ? 2 : 0) || 1
  cs.mlrs_frequency1 = unless(0, m.frequency1)
  cs.mlrs_frequency2 = unless(0, m.frequency2)
}
/** The same file's MLRS_RADIO_LINK_INFORMATION: "tx" is from the ground, but for a sensitivity, which is of the end that receives. */
function radioLinkInformation(cs: CurrentState, m: MavMessages['MLRS_RADIO_LINK_INFORMATION']): void {
  cs.mlrs_type = m.type
  cs.mlrs_mode = m.mode_str
  cs.mlrs_band = m.band_str
  cs.mlrs_power_tx = unless(I8_MAX, m.tx_power)
  cs.mlrs_power_rx = unless(I8_MAX, m.rx_power)
  cs.mlrs_rate_up = unless(0, m.tx_frame_rate)
  cs.mlrs_rate_down = unless(0, m.rx_frame_rate)
  cs.mlrs_serial_up = unless(0, m.tx_ser_data_rate)
  cs.mlrs_serial_down = unless(0, m.rx_ser_data_rate)
  cs.mlrs_sensitivity_up = -unless(0, m.rx_receive_sensitivity)
  cs.mlrs_sensitivity_down = -unless(0, m.tx_receive_sensitivity)
}

const PID_SRATE: Readonly<Record<number, keyof StateFields>> = {
  [PID_TUNING_AXIS.PID_TUNING_ROLL]: 'pidSRateRoll',
  [PID_TUNING_AXIS.PID_TUNING_PITCH]: 'pidSRatePitch',
  [PID_TUNING_AXIS.PID_TUNING_YAW]: 'pidSRateYaw',
  [PID_TUNING_AXIS.PID_TUNING_ACCZ]: 'pidSRateAccZ',
  [PID_TUNING_AXIS.PID_TUNING_STEER]: 'pidSRateSteer',
  [PID_TUNING_AXIS.PID_TUNING_LANDING]: 'pidSRateLanding',
}

const byteHex = (bytes: readonly number[]): string => bytes.map((b) => b.toString(16).padStart(2, '0')).join('')

const handlers: { readonly [N in MavMessageName]?: Handler<N> } = {
  // hil mavlink 0.9
  RC_CHANNELS_SCALED(cs, m) {
    cs.hilch1 = m.chan1_scaled
    cs.hilch2 = m.chan2_scaled
    cs.hilch3 = m.chan3_scaled
    cs.hilch4 = m.chan4_scaled
    cs.hilch5 = m.chan5_scaled
    cs.hilch6 = m.chan6_scaled
    cs.hilch7 = m.chan7_scaled
    cs.hilch8 = m.chan8_scaled
  },
  HIL_CONTROLS(cs, m) {
    cs.hilch1 = Math.trunc(m.roll_ailerons * 10000)
    cs.hilch2 = Math.trunc(m.pitch_elevator * 10000)
    cs.hilch3 = Math.trunc(m.throttle * 10000)
    cs.hilch4 = Math.trunc(m.yaw_rudder * 10000)
  },
  LOCAL_POSITION_NED(cs, m) {
    cs.posn = m.x
    cs.pose = m.y
    cs.posd = m.z
  },
  POSITION_TARGET_GLOBAL_INT(cs, m) {
    const at = { lat: m.lat_int / 1e7, lng: m.lon_int / 1e7, tag: String(m.type_mask) }
    if (m.coordinate_frame === MAV_FRAME.GLOBAL_INT) cs.TargetLocation = { ...at, alt: m.alt }
    if (m.coordinate_frame === MAV_FRAME.GLOBAL_RELATIVE_ALT) cs.TargetLocation = { ...at, alt: m.alt + cs.HomeAlt }
  },
  HOME_POSITION(cs, m) {
    cs.HomeLocation = { lat: m.latitude / 1e7, lng: m.longitude / 1e7, alt: m.altitude / 1000 }
  },
  AUTOPILOT_VERSION(cs, m) {
    // 3,4,0,FIRMWARE_VERSION_TYPE_DEV is 0x03040000
    const v = m.flight_sw_version
    cs.version = { major: v >>> 24, minor: (v >>> 16) & 0xff, build: (v >>> 8) & 0xff, revision: v & 0xff }
    cs.uid = m.uid
    cs.uid2 = byteHex(m.uid2)
    cs.capabilities = Number(BigInt.asUintN(32, m.capabilities))
  },
  FENCE_STATUS(cs, m) {
    cs.fenceb_type = m.breach_type
    cs.fenceb_status = m.breach_status
    cs.fenceb_count = m.breach_count
    if (m.breach_status !== 0)
      cs.messageHigh = `Fence Breach ${Object.entries(FENCE_BREACH).find(([, t]) => t === m.breach_type)?.[0] ?? m.breach_type}`
  },
  GENERATOR_STATUS(cs, m) {
    cs.gen_status = Number(m.status)
    cs.gen_speed = m.generator_speed
    cs.gen_current = m.load_current
    cs.gen_voltage = m.bus_voltage
    cs.gen_runtime = m.runtime
    cs.gen_maint_time = m.time_until_maintenance
  },
  HIGH_LATENCY(cs, m, x) {
    cs.landed = m.landed_state === 1
    if (m.base_mode & MAV_MODE_FLAG.CUSTOM_MODE_ENABLED) findMode(cs, x, m.custom_mode)
    cs.roll = m.roll / 100
    cs.pitch = m.pitch / 100
    cs.yaw = m.heading / 100
    cs.ch3percent = m.throttle
    cs.lat = m.latitude / 1e7
    cs.lng = m.longitude / 1e7
    cs.altasl = m.altitude_amsl
    cs.alt = cs.altasl - cs.HomeAlt
    cs.alt_error = m.altitude_sp - cs.alt
    cs.airspeed = m.airspeed
    cs.targetairspeed = m.airspeed_sp
    cs.groundspeed = m.groundspeed
    cs.climbrate = m.climb_rate
    cs.satcount = m.gps_nsat
    cs.gpsstatus = m.gps_fix_type
    cs.battery_remaining = m.battery_remaining
    cs.press_temp = m.temperature
    cs.airspeed1_temp = m.temperature_air
    cs.failsafe = m.failsafe > 0
    cs.wpno = m.wp_num
    cs.wp_dist = m.wp_distance
  },
  HIGH_LATENCY2(cs, m, x) {
    findMode(cs, x, m.custom_mode)
    cs.lat = m.latitude / 1e7
    cs.lng = m.longitude / 1e7
    cs.altasl = m.altitude
    cs.alt = cs.altasl - cs.HomeAlt
    cs.alt_error = m.target_altitude - cs.alt
    cs.targetalt = m.target_altitude
    cs.wp_dist = m.target_distance * 10
    cs.wpno = m.wp_num
    // TP compares the masked bit with 1, so it tells of a GPS failure and no other
    if (m.failure_flags & HL_FAILURE_FLAG.GPS) cs.messageHigh = `${cs.options.strings.ERROR} GPS `
    cs.yaw = m.heading * 2
    cs.target_bearing = m.target_heading * 2
    cs.ch3percent = m.throttle
    cs.airspeed = m.airspeed / 5
    cs.targetairspeed = m.airspeed_sp / 5
    cs.groundspeed = m.groundspeed / 5
    cs.wind_vel = m.windspeed / 5
    cs.wind_dir = m.wind_heading * 2
    // TP takes the decimeters of eph, epv and the decimeters per second of climb_rate so
    cs.gpshdop = m.eph
    cs.gpsvdop = m.epv
    cs.airspeed1_temp = m.temperature_air
    cs.climbrate = m.climb_rate * 10
    cs.battery_remaining = m.battery
  },
  OPTICAL_FLOW(cs, m) {
    cs.opt_m_x = m.flow_comp_m_x
    cs.opt_m_y = m.flow_comp_m_y
    cs.opt_x = m.flow_x
    cs.opt_y = m.flow_y
    cs.opt_qua = m.quality
  },
  MOUNT_STATUS(cs, m) {
    cs.campointa = m.pointing_a / 100
    cs.campointb = m.pointing_b / 100
    cs.campointc = m.pointing_c / 100
  },
  GIMBAL_DEVICE_ATTITUDE_STATUS(cs, m) {
    const [q1, q2, q3, q4] = m.q as [number, number, number, number]
    cs.campointa = Math.asin(2 * (q1 * q3 - q4 * q2)) * rad2deg
    cs.campointb = Math.atan2(2 * (q1 * q2 + q3 * q4), 1 - 2 * (q2 * q2 + q3 * q3)) * rad2deg
    cs.campointc = Math.atan2(2 * (q1 * q4 + q2 * q3), 1 - 2 * (q3 * q3 + q4 * q4)) * rad2deg
    if (cs.campointc < 0) cs.campointc += 360
  },
  VIBRATION(cs, m) {
    cs.vibeclip0 = m.clipping_0
    cs.vibeclip1 = m.clipping_1
    cs.vibeclip2 = m.clipping_2
    cs.vibex = m.vibration_x
    cs.vibey = m.vibration_y
    cs.vibez = m.vibration_z
  },
  AIRSPEED_AUTOCAL(cs, m) {
    cs.asratio = m.ratio
  },
  SYSTEM_TIME(cs, m) {
    const ms = Number(m.time_unix_usec / 1000n)
    // the year 10000 and after is no DateTime
    if (ms < 253402300800000) cs.gpstime = ms
  },
  HWSTATUS(cs, m) {
    cs.hwvoltage = m.Vcc / 1000
    cs.i2cerrors = m.I2Cerr
  },
  EKF_STATUS_REPORT(cs, m, x, frame) {
    x.lastekfstatusreport = frame.time
    ekf(cs, m, false)
  },
  ESTIMATOR_STATUS(cs, m, x, frame) {
    cs.ekfposhoracc = m.pos_horiz_accuracy
    cs.ekfposvertacc = m.pos_vert_accuracy
    // ArduPilot sends EKF_STATUS_REPORT and may also send this (PX4 only this); both carry the same test ratios. In a
    // log without timestamps every packet has the same time, so there any EKF_STATUS_REPORT counts as recent
    const since = x.lastekfstatusreport === undefined ? -1 : frame.time - x.lastekfstatusreport
    if (since >= 0 && since < 5000) return
    ekf(cs, ekfFromEstimator(m), (m.flags & ESTIMATOR_STATUS_FLAGS.ESTIMATOR_ACCEL_ERROR) !== 0)
  },
  RANGEFINDER(cs, m, x) {
    cs.sonarrange = m.distance
    cs.sonarvoltage = m.voltage
    // preferred over DISTANCE_SENSOR from here on
    x.rangefinderAltIndex = -1
  },
  DISTANCE_SENSOR(cs, m, x) {
    if (m.id <= 9) setAll(cs, { [`rangefinder${m.id + 1}`]: m.current_distance })
    // the first downward facing rangefinder is the one for the altitude
    const down = m.orientation === MAV_SENSOR_ORIENTATION.MAV_SENSOR_ROTATION_PITCH_270
    if (down && m.id < x.rangefinderAltIndex) x.rangefinderAltIndex = m.id
    if (m.id !== x.rangefinderAltIndex) return
    if (down) cs.sonarrange = m.current_distance / 100
    else x.rangefinderAltIndex = Infinity // it no longer faces down
  },
  EFI_STATUS(cs, m) {
    if (m.ecu_index !== 0) return
    cs.efi_baro = m.barometric_pressure
    cs.efi_headtemp = m.cylinder_head_temperature
    cs.efi_load = m.engine_load
    cs.efi_health = m.health
    cs.efi_exhasttemp = m.exhaust_gas_temperature
    cs.efi_intaketemp = m.intake_manifold_temperature
    cs.efi_rpm = m.rpm
    cs.efi_fuelflow = m.fuel_flow
    cs.efi_fuelconsumed = m.fuel_consumed
    // exactly zero is not supported
    cs.efi_fuelpressure = m.fuel_pressure === 0 ? -1 : m.fuel_pressure
  },
  POWER_STATUS(cs, m) {
    cs.boardvoltage = m.Vcc
    cs.servovoltage = m.Vservo
    cs.voltageflag = m.flags
    if (m.flags === MAV_POWER_STATUS.PERIPH_OVERCURRENT) cs.messageHigh = 'PERIPH_OVERCURRENT'
    else if (m.flags === MAV_POWER_STATUS.PERIPH_HIPOWER_OVERCURRENT) cs.messageHigh = 'PERIPH_HIPOWER_OVERCURRENT'
  },
  WIND(cs, m, x) {
    x.gotwind = true
    cs.wind_dir = (m.direction + 360) % 360
    cs.wind_vel = m.speed
  },
  HEARTBEAT(cs, m, x) {
    if (m.type === MAV_TYPE.GCS) return
    const armed = (m.base_mode & MAV_MODE_FLAG.SAFETY_ARMED) !== 0
    const wasArmed = cs.armed
    if (!wasArmed && armed) cs.timeSinceArmInAir = 0
    const firstHeartbeat = !x.heartbeatSeen
    x.heartbeatSeen = true
    cs.armed = armed
    if (armed && cs.sensors_enabled.seen && !cs.sensors_enabled.motor_control) cs.messageHigh = '(SAFETY)'
    cs.landed = m.system_status === MAV_STATE.STANDBY
    cs.failsafe = m.system_status === MAV_STATE.CRITICAL

    const oldMode = cs.mode
    if (m.base_mode & MAV_MODE_FLAG.CUSTOM_MODE_ENABLED && x.mode !== m.custom_mode) {
      findMode(cs, x, m.custom_mode)
      x.mode = m.custom_mode
    }
    if (oldMode !== cs.mode) cs.say(cs.options.speechmodeenabled, cs.options.speechmode)

    // a flight starts as the vehicle arms (or is first heard armed), with its mode
    if (armed && !wasArmed) cs.startFlight(firstHeartbeat)
    else if (!armed && wasArmed) cs.endFlight('disarmed')
  },
  // the flight's alerts, from the first part of each text. CurrentState.handle puts the parts together
  STATUSTEXT(_cs, m, x) {
    if (m.chunk_seq === 0) x.flight?.addMessage(m.severity, m.text)
  },
  SYS_STATUS(cs, m) {
    cs.load = m.load / 10
    cs.battery_remaining = m.battery_remaining
    cs.current = m.current_battery / 100
    cs.packetdropremote = m.drop_rate_comm
    cs.errors_count1 = m.errors_count1
    cs.errors_count2 = m.errors_count2
    cs.errors_count3 = m.errors_count3
    cs.errors_count4 = m.errors_count4
    const { sensors_enabled: enabled, sensors_health: health, sensors_present: present } = cs
    enabled.Value = m.onboard_control_sensors_enabled
    health.Value = m.onboard_control_sensors_health
    present.Value = m.onboard_control_sensors_present
    cs.terrainactive = health.terrain && enabled.terrain && present.terrain
    cs.safetyactive = !enabled.motor_control

    if (m.errors_count1 > 0 || m.errors_count2 > 0)
      cs.messageHigh = `InternalError 0x${((m.errors_count1 + (m.errors_count2 << 16)) >>> 0).toString(16).toUpperCase()}`
    const bad = (name: SensorName): boolean => !health[name] && enabled[name] && present[name]
    if (bad('prearm')) {
      cs.messageHigh = cs.messages.findLast((a) => a.message.toLowerCase().includes('prearm'))?.message
      return
    }
    const found = BAD_SENSORS.find(([name]) => bad(name))
    if (found && !(found[0] === 'rc_receiver' && cs.options.norcreceiver)) cs.messageHigh = cs.options.strings[found[1]]
  },
  EXTENDED_SYS_STATE(cs, m) {
    cs.vtol_state = m.vtol_state
    cs.landed_state = m.landed_state
  },
  BATTERY2(cs, m) {
    cs.current2 = m.current_battery / 100
  },
  BATTERY_STATUS: battery,
  SCALED_PRESSURE(cs, m) {
    cs.press_abs = m.press_abs
    cs.press_temp = m.temperature
    cs.airspeed1_temp = m.temperature_press_diff
  },
  SCALED_PRESSURE2(cs, m) {
    cs.press_abs2 = m.press_abs
    cs.press_temp2 = m.temperature
    cs.airspeed2_temp = m.temperature_press_diff
  },
  TERRAIN_REPORT(cs, m) {
    cs.ter_curalt = m.current_height
    cs.ter_alt = m.terrain_height
    cs.ter_load = m.loaded
    cs.ter_pend = m.pending
    cs.ter_space = m.spacing
  },
  ATTITUDE(cs, m) {
    cs.roll = m.roll * rad2deg
    cs.pitch = m.pitch * rad2deg
    cs.yaw = m.yaw * rad2deg
  },
  GLOBAL_POSITION_INT(cs, m, x) {
    cs.alt = m.relative_alt / 1000
    // the AHRS's dead reckoning may send 0 for the position
    x.useLocation = !(m.lat === 0 || m.lon === 0 || m.lat === INT32_MAX || m.lon === INT32_MAX)
    if (!x.useLocation) return
    cs.lat = m.lat / 1e7
    cs.lng = m.lon / 1e7
    cs.altasl = m.alt / 1000
    cs.vx = m.vx * 0.01
    cs.vy = m.vy * 0.01
    cs.vz = m.vz * 0.01
  },
  GPS_RAW_INT(cs, m, x, frame) {
    if (!x.useLocation) {
      if (m.lat !== INT32_MAX) cs.lat = m.lat * 1e-7
      if (m.lon !== INT32_MAX) cs.lng = m.lon * 1e-7
      cs.altasl = m.alt / 1000
    }
    cs.gpsstatus = m.fix_type
    if (m.eph !== U16_MAX) cs.gpshdop = m.eph / 100
    if (m.epv !== U16_MAX) cs.gpsvdop = m.epv / 100
    if (m.satellites_visible !== 255) cs.satcount = m.satellites_visible
    // without a fix vel is 0 while VFR_HUD keeps the EKF's speed, so the ground speed would flicker
    const fix = m.fix_type >= GPS_FIX_TYPE._2D_FIX
    if (fix && m.vel !== U16_MAX) cs.groundspeed = m.vel / 100
    if (fix && cs.groundspeed > 0.5 && m.cog !== U16_MAX) cs.groundcourse = m.cog / 100
    // extension fields, which MAVLink 1 hasn't
    cs.gpsh_acc = frame.v2 ? m.h_acc / 1000 : -1
    cs.gpsv_acc = frame.v2 ? m.v_acc / 1000 : -1
    cs.gpsvel_acc = frame.v2 ? m.vel_acc / 1000 : -1
    cs.gpshdg_acc = frame.v2 ? m.hdg_acc / 1e5 : -1
    cs.gpsyaw = frame.v2 ? m.yaw / 100 : -1
  },
  GPS2_RAW(cs, m, _x, frame) {
    cs.lat2 = m.lat * 1e-7
    cs.lng2 = m.lon * 1e-7
    cs.altasl2 = m.alt / 1000
    cs.gpsstatus2 = m.fix_type
    cs.gpshdop2 = m.eph / 100
    cs.gpsvdop2 = m.epv / 100
    cs.satcount2 = m.satellites_visible
    cs.groundspeed2 = m.vel / 100
    cs.groundcourse2 = m.cog / 100
    cs.gpsh_acc2 = frame.v2 ? m.h_acc / 1000 : -1
    cs.gpsv_acc2 = frame.v2 ? m.v_acc / 1000 : -1
    cs.gpsvel_acc2 = frame.v2 ? m.vel_acc / 1000 : -1
    cs.gpshdg_acc2 = frame.v2 ? m.hdg_acc / 1e5 : -1
    cs.gpsyaw2 = frame.v2 ? m.yaw / 100 : -1
  },
  GPS_STATUS(cs, m) {
    cs.satcount = m.satellites_visible
  },
  RADIO: radio,
  RADIO_STATUS: radio,
  MISSION_CURRENT(cs, m) {
    const old = cs.wpno
    cs.wpno = m.seq
    if (cs.mode.toLowerCase() === 'auto' && m.seq !== 0) cs.lastautowp = m.seq
    if (old !== m.seq) cs.say(cs.options.speechwaypointenabled, cs.options.speechwaypoint)
  },
  NAV_CONTROLLER_OUTPUT(cs, m) {
    cs.nav_roll = m.nav_roll
    cs.nav_pitch = m.nav_pitch
    cs.nav_bearing = m.nav_bearing
    cs.target_bearing = m.target_bearing
    cs.wp_dist = m.wp_dist
    cs.alt_error = m.alt_error
    cs.aspd_error = m.aspd_error / 100
    cs.xtrack_error = m.xtrack_error
  },
  MLRS_RADIO_LINK_STATS: radioLinkStats,
  MLRS_RADIO_LINK_INFORMATION: radioLinkInformation,
  RPM(cs, m) {
    cs.rpm1 = m.rpm1
    cs.rpm2 = m.rpm2
  },
  RC_CHANNELS_RAW(cs, m) {
    rcIn(cs, m, 8)
    cs.rxrssi = Math.trunc((m.rssi / 255) * 100)
  },
  RC_CHANNELS(cs, m) {
    rcIn(cs, m, 16)
    // 254 is the best, 255 unknown
    cs.rxrssi = m.rssi === 255 ? 0 : Math.trunc((m.rssi / 254) * 100)
  },
  ESC_TELEMETRY_1_TO_4: escTelemetry(1),
  ESC_TELEMETRY_5_TO_8: escTelemetry(5),
  ESC_TELEMETRY_9_TO_12: escTelemetry(9),
  ESC_TELEMETRY_13_TO_16: escTelemetry(13),
  SERVO_OUTPUT_RAW(cs, m) {
    if (m.port > 1) return
    const raw = m as unknown as Record<string, number>
    for (let i = 1; i <= 16; i++) setAll(cs, { [`ch${m.port * 16 + i}out`]: raw[`servo${i}_raw`]! })
  },
  RAW_IMU(cs, m, x) {
    imu(cs, '', m)
    // how much faster than the clock a simulation runs
    const seconds = Number(m.time_usec) * 1e-6
    const now = cs.vehicle.now()
    const wall = (now - x.lastimutime) / 1000
    const elapsed = seconds - x.imutime
    if (elapsed > 0 && elapsed < 10 && wall > 0) {
      cs.speedup = cs.speedup * 0.95 + (elapsed / wall) * 0.05
      x.imutime = seconds
      x.lastimutime = now
    }
  },
  SCALED_IMU(cs, m) {
    imu(cs, '', m)
  },
  SCALED_IMU2(cs, m) {
    imu(cs, '2', m)
  },
  SCALED_IMU3(cs, m) {
    imu(cs, '3', m)
  },
  HIGHRES_IMU(cs, m) {
    if (m.id > 2) return
    const n = (['', '2', '3'] as const)[m.id]!
    const updated = m.fields_updated
    if (updated & 0x01) acc(cs, n, m)
    if (updated & 0x08) gyro(cs, n, m)
    if (updated & 0x40) mag(cs, n, m)
    if (updated & 0x200) cs.press_abs = m.abs_pressure
    if (updated & 0x1000) cs.press_temp = Math.trunc(m.temperature)
    if (updated & 0x800) cs.altasl = m.pressure_alt
  },
  PID_TUNING(cs, m) {
    cs.pidff = m.FF
    cs.pidP = m.P
    cs.pidI = m.I
    cs.pidD = m.D
    cs.pidaxis = m.axis
    cs.piddesired = m.desired
    cs.pidachieved = m.achieved
    cs.pidSRate = m.SRate
    cs.pidPDmod = m.PDmod
    // one axis at a time, but the slew rates of several can be reported
    const field = PID_SRATE[m.axis]
    if (field) setAll(cs, { [field]: m.SRate })
  },
  HYGROMETER_SENSOR(cs, m) {
    if (m.id > 1) return
    setAll(cs, { [`hygrotemp${m.id + 1}`]: m.temperature, [`hygrohumi${m.id + 1}`]: m.humidity })
  },
  VFR_HUD(cs, m, x) {
    cs.groundspeed = m.groundspeed
    cs.airspeed = m.airspeed
    const { sensors_enabled: enabled, sensors_health: health, sensors_present: present } = cs
    const reversed = present.revthrottle && enabled.revthrottle && health.revthrottle
    cs.ch3percent = reversed && m.throttle > 0 ? -m.throttle : m.throttle
    // from the EKF, so it is better than one worked out from the altitude
    cs.climbrate = m.climb
    x.gotVFR = true

    const now = cs.vehicle.now()
    if (cs.timeSinceArmInAir > 0 && now - x.lastAirspeedMinCheck > 5000) {
      const { params } = cs.vehicle
      x.cachedAirspeedMin = params.value('AIRSPEED_MIN') ?? params.value('ARSPD_FBW_MIN') ?? x.cachedAirspeedMin
      x.lastAirspeedMinCheck = now
    }
    cs.lowairspeed = cs.armed && cs.timeSinceArmInAir > 0 && x.cachedAirspeedMin > 0
      && enabled.differential_pressure && health.differential_pressure && m.airspeed < x.cachedAirspeedMin
  },
  MEMINFO(cs, m) {
    cs.freemem = m.freemem32 > 0 ? m.freemem32 : m.freemem
    cs.brklevel = m.brkval
  },
  AOA_SSA(cs, m) {
    cs.AOA = m.AOA
    cs.SSA = m.SSA
  },
  NAMED_VALUE_FLOAT(cs, m) {
    const field = cs.shared.customField(`MAV_${m.name.toUpperCase()}`)
    if (field !== undefined) setAll(cs, { [field]: m.value })
  },
  UAVIONIX_ADSB_OUT_STATUS(cs, m) {
    cs.xpdr_es1090_tx_enabled = (m.state & 128) !== 0
    cs.xpdr_mode_S_enabled = (m.state & 64) !== 0
    cs.xpdr_mode_C_enabled = (m.state & 32) !== 0
    cs.xpdr_mode_A_enabled = (m.state & 16) !== 0
    cs.xpdr_ident_active = (m.state & 8) !== 0
    cs.xpdr_x_bit_status = (m.state & 4) !== 0
    cs.xpdr_interrogated_since_last = (m.state & 2) !== 0
    // the bit is ON_GROUND; TP shows it as Airborne
    cs.xpdr_airborne_status = (m.state & 1) === 0
    cs.xpdr_mode_A_squawk_code = m.squawk
    cs.xpdr_nic = m.NIC_NACp & 0x0f
    cs.xpdr_nacp = (m.NIC_NACp >> 4) & 0x0f
    cs.xpdr_board_temperature = m.boardTemp
    cs.xpdr_maint_req = (m.fault & 128) !== 0
    cs.xpdr_adsb_tx_sys_fail = (m.fault & 64) !== 0
    cs.xpdr_gps_unavail = (m.fault & 32) !== 0
    cs.xpdr_gps_no_fix = (m.fault & 16) !== 0
    cs.xpdr_status_unavail = (m.fault & 8) !== 0
    cs.xpdr_flight_id = m.flight_id
    cs.xpdr_status_pending = true
  },
  MCU_STATUS(cs, m) {
    if (m.id !== 0) return
    cs.mcutemp = m.MCU_temperature / 100
    cs.mcuvoltage = m.MCU_voltage / 1000
    cs.mcuminvolt = m.MCU_voltage_min / 1000
    cs.mcumaxvolt = m.MCU_voltage_max / 1000
  },
  AHRS2(cs, m) {
    cs.ahrs2_roll = m.roll * rad2deg
    cs.ahrs2_pitch = m.pitch * rad2deg
    cs.ahrs2_yaw = m.yaw * rad2deg
    cs.ahrs2_alt = m.altitude
    cs.ahrs2_lat = m.lat / 1e7
    cs.ahrs2_lng = m.lng / 1e7
  },
  AIRSPEED(cs, m) {
    if (m.id !== 0) return
    cs.airspeed = m.airspeed
    cs.airspeed1_temp = m.temperature / 100
  },
}
