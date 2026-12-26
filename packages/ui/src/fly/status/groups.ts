import { nameAndUnit } from '@tgcs/core/state/field-info.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'
import { names } from './values.ts'

// The first that fits. TP has them all in one list, by the alphabet; under a heading the order stays TP's
const groups: readonly (readonly [string, RegExp])[] = [
  ['Flight', /^(mode|armed|landed|landed_state|vtol_state|failsafe|prearmstatus|safetyactive|connected|alt|altasl|airspeed|groundspeed|climbrate|verticalspeed|verticalspeed_fpm|timeInAir.*|timeSinceArmInAir|distTraveled|DistToHome|glide_ratio|lowairspeed|lowgroundspeed)$/],
  ['Attitude', /^(roll|pitch|yaw|AOA|SSA|crit_AOA|turnrate|turng|radius|ahrs2_.*)$/],
  ['Navigation', /^(wpno|wp_dist|nav_.*|target.*|TargetLocation|xtrack_error|alt_error|ber_error|aspd_error|toh|tot)$/],
  ['Position', /^((lat|lng)2?|Location|Home.*|PlannedHomeLocation|altoffsethome|altasl2|altd\d+|pos[ned]|v[xyz]|vlen|horizondist|Base|DistFromMovingBase|TrackerLocation|AZToMAV|ELToMAV)$/],
  ['Battery', /^(battery_.*|current\d?|watts)$/],
  ['GPS', /^(gps.*|satcount.*|groundcourse2?|groundspeed2)$/],
  ['EKF and Vibration', /^(ekf.*|vibe.*)$/],
  ['Wind and Air', /^(wind_.*|press_.*|airspeed\d_temp|asratio|accel_air|QNH|KIndex|hygro.*)$/],
  ['Fence', /^(fenceb_.*|GeoFenceDist)$/],
  ['Rangefinder, Terrain and Flow', /^(rangefinder.*|sonar.*|ter_.*|terrainactive|opt_.*)$/],
  ['Radio and Link', /^(mlrs_.*|rssi|remrssi|noise|remnoise|localsnrdb|remotesnrdb|rxerrors|rxrssi|fixedp|txbuffer|DistRSSIRemain|linkqualitygcs|packetdropremote|rate.*)$/],
  ['ESCs and RPM', /^(esc\d.*|rpm\d)$/],
  ['Servo Outputs', /^ch\d+out$/],
  ['RC Inputs', /^ch\d+(in|percent)$/],
  ['Accelerometers, Gyros and Compasses', /^([agm][xyz]\d?|accelsq\d?|gyrosq\d?|magfield\d?|imu\d_temp)$/],
  ['Autopilot', /^(boardvoltage|hwvoltage|servovoltage|voltageflag|mcu.*|freemem|load|brklevel|i2cerrors|errors_count\d|version|uid2?|capabilities|vehicleClass)$/],
  ['Camera and Gimbal', /^(campoint.|gimbal.*|GimbalPoint|timesincelastshot)$/],
  ['Engine and Generator', /^(efi_.*|gen_.*)$/],
  ['PID Tuning', /^pid/],
  ['Transponder', /^xpdr_/],
  ['Custom Fields', /^customfield/],
  ['Other', /^/],
]
const groupOf = new Map(names.map((n) => [n, groups.findIndex(([, fits]) => fits.test(n))]))

export interface Group { title: string; names: readonly string[] }
export const grouped = (found: readonly string[]): Group[] =>
  groups.map(([title], i) => ({ title, names: found.filter((n) => groupOf.get(n) === i) })).filter((g) => g.names.length > 0)

/** What the page is made of, from the top: each group's heading, then its values, `cols` beside each other. */
export type Line = { title: string; count: number } | { title: string; names: readonly string[] }
export const lines = (found: readonly string[], cols: number): Line[] => grouped(found).flatMap(({ title, names: all }) => [
  { title, count: all.length },
  ...Array.from({ length: Math.ceil(all.length / cols) }, (_, i) => ({ title, names: all.slice(i * cols, (i + 1) * cols) })),
])

// TP writes them in the description, each its own way
const short: Record<string, string> = { dd: '', 'min.sec': '', Amps: 'A', Volt: 'V', Deg: '°', mah: 'mAh', 'mah/km': 'mAh/km', sec: 's', load: 'g', ms: 'm/s', C: '°C', 'm/s/s': 'm/s²' }
/** The unit beside a value: what its description has in brackets. */
export function unitOf(name: string, units: DisplayUnits): string {
  const unit = /\(([^()]+)\)$/.exec(nameAndUnit(name, units))?.[1] ?? ''
  return short[unit] ?? unit
}
