/**
 * The values the dashboard can show: the state's numbers, yes/no values and flight mode, and the vehicle's own named values, each with
 * what it measures and the unit it comes in. TP Utilities/DashboardValues.cs.
 */
import { fieldInfo, stringCompareTo } from '../state/field-info.ts'
import { clockText, CLOCK, findUnit, fromBase, multiplierOf, NONE, numberText, unitsOf, type DashboardUnit, type PlannerUnits, type Quantity } from './units.ts'

export interface DashboardValue {
  /** the field it is, or "customfield:" and the name the vehicle gives one of its own */
  name: string
  label: string
  group: string
  quantity: Quantity
  /** its unit where it can't be changed: "V", "%", or none */
  symbol: string
  /** what the state's reading is multiplied by to be in its base unit, or in `symbol` */
  scale: number
  /** TP's CurrentState has it in the units the planner is set to; the state here is SI */
  inPlanner?: boolean
  /** the reading in the base unit, for one that isn't a multiple of it */
  convert?: (reading: number) => number
  /** in any unit; without them its unit's */
  decimals?: number
  /** its own unit where none is chosen, in place of the planner's */
  unit: string
  /** in km (or mi) where the planner has m (or ft) */
  longWay?: boolean
  /** what its numbers stand for, from 0 */
  names?: readonly string[]
  yesNo?: boolean
  text?: boolean
  /** what CurrentState labels it with, units and all, as old dashboards were labeled */
  ownText: string
}
export const CUSTOM = 'customfield:'
const OTHER = 'Other', VEHICLES = 'Vehicle’s Own'

/** the Status tab's groups in words, in the order they are listed; the rest after them, by name */
const groups: readonly (readonly [string, string])[] = [
  ['Position', 'Position'], ['Attitude', 'Attitude'], ['NAV', 'Navigation'], ['Battery', 'Battery'], ['Telem', 'Telemetry'], ['RadioLink', 'Radio Link'], ['Sensor', 'Sensors'], ['ESC', 'ESC'],
  ['Hardware', 'Hardware'], ['MCU', 'Hardware'], ['EKF', 'EKF'], ['Vibe', 'Vibration'], ['Terrain', 'Terrain'], ['RadioIn', 'RC Input'], ['RadioOut', 'Servo Output'],
  ['Software', 'Software'], ['Enviromental', 'Environment'], ['Flow', 'Optical Flow'], ['Transponder Status', 'Transponder'],
]
const order = [...new Set(groups.map(([, name]) => name))]
const groupRank = (g: string) => (order.includes(g) ? order.indexOf(g) : g === VEHICLES ? order.length : g === OTHER ? order.length + 2 : order.length + 1)
const gpsFix = ['No GPS', 'No Fix', '2D Fix', '3D Fix', 'DGPS', 'RTK Float', 'RTK Fixed', 'Static', 'PPP']

type Known = Omit<DashboardValue, 'group' | 'ownText'>
const base = { quantity: 'none', symbol: '', scale: 1, unit: '' } as const
const measured = (name: string, label: string, quantity: Quantity, more: Partial<Known> = {}): Known => ({ ...base, name, label, quantity, ...more })
const fixed = (name: string, label: string, symbol: string, decimals: number, scale = 1): Known => ({ ...base, name, label, symbol, decimals, scale })
const named = (name: string, label: string, names: readonly string[]): Known => ({ ...base, name, label, names, decimals: 0 })

const known: readonly Known[] = [
  // Position
  measured('alt', 'Altitude', 'altitude', { inPlanner: true }),
  measured('altasl', 'Altitude AMSL', 'altitude', { inPlanner: true }),
  measured('altasl2', 'GPS2 Altitude AMSL', 'altitude'),
  measured('altoffsethome', 'Home Altitude Offset', 'altitude'),
  measured('HomeAlt', 'Home Altitude AMSL', 'altitude'),
  measured('DistToHome', 'Distance to Home', 'distance', { inPlanner: true }),
  measured('DistFromMovingBase', 'Distance to Moving Base', 'distance', { inPlanner: true }),
  measured('distTraveled', 'Distance Traveled', 'distance', { inPlanner: true }),
  measured('horizondist', 'Horizon Distance', 'distance', { inPlanner: true }),
  measured('radius', 'Turn Radius', 'distance', { inPlanner: true }),
  measured('groundspeed', 'Ground Speed', 'speed', { inPlanner: true }),
  measured('groundspeed2', 'GPS2 Ground Speed', 'speed'),
  measured('verticalspeed', 'Vertical Speed', 'climb', { inPlanner: true }),
  measured('verticalspeed_fpm', 'Vertical Speed', 'climb', { scale: 1 / (3.2808399 * 60), unit: 'ft/min' }),
  measured('climbrate', 'Climb Rate', 'climb', { inPlanner: true }),
  measured('wind_vel', 'Wind Speed', 'speed', { inPlanner: true }),
  fixed('wind_dir', 'Wind Direction', '°', 0),
  fixed('groundcourse', 'Ground Course', '°', 0),
  fixed('groundcourse2', 'GPS2 Ground Course', '°', 0),
  fixed('gpsyaw', 'GPS Heading', '°', 0),
  fixed('gpsyaw2', 'GPS2 Heading', '°', 0),
  fixed('gpshdop', 'GPS HDOP', '', 2),
  fixed('gpshdop2', 'GPS2 HDOP', '', 2),
  fixed('gpsvdop', 'GPS VDOP', '', 2),
  fixed('gpsvdop2', 'GPS2 VDOP', '', 2),
  fixed('satcount', 'Satellites', '', 0),
  fixed('satcount2', 'GPS2 Satellites', '', 0),
  fixed('satcountB', 'Satellites Blended', '', 0),
  named('gpsstatus', 'GPS Fix', gpsFix),
  named('gpsstatus2', 'GPS2 Fix', gpsFix),
  measured('gpsh_acc', 'GPS Horizontal Accuracy', 'distance', { decimals: 2 }),
  measured('gpsh_acc2', 'GPS2 Horizontal Accuracy', 'distance', { decimals: 2 }),
  measured('gpsv_acc', 'GPS Vertical Accuracy', 'distance', { decimals: 2 }),
  measured('gpsv_acc2', 'GPS2 Vertical Accuracy', 'distance', { decimals: 2 }),
  measured('gpsvel_acc', 'GPS Speed Accuracy', 'speed', { decimals: 2 }),
  measured('gpsvel_acc2', 'GPS2 Speed Accuracy', 'speed', { decimals: 2 }),
  fixed('gpshdg_acc', 'GPS Heading Accuracy', '°', 1),
  fixed('gpshdg_acc2', 'GPS2 Heading Accuracy', '°', 1),
  fixed('lat', 'Latitude', '°', 7),
  fixed('lng', 'Longitude', '°', 7),
  fixed('lat2', 'GPS2 Latitude', '°', 7),
  fixed('lng2', 'GPS2 Longitude', '°', 7),
  fixed('AZToMAV', 'Bearing to Vehicle', '°', 0),
  fixed('ELToMAV', 'Elevation to Vehicle', '°', 1),
  measured('timeInAir', 'Time in Air', 'time'),
  measured('timeSinceArmInAir', 'Time in Air Since Arming', 'time'),
  // minutes, and seconds as hundredths
  measured('timeInAirMinSec', 'Time in Air', 'time', { convert: (a) => Math.trunc(a) * 60 + Math.round((a - Math.trunc(a)) * 100) }),
  fixed('turng', 'Turn G', 'g', 2),
  fixed('turnrate', 'Turn Rate', '°/s', 1),
  fixed('glide_ratio', 'Glide Ratio', '', 1),
  measured('posn', 'Position North', 'distance', { decimals: 1 }),
  measured('pose', 'Position East', 'distance', { decimals: 1 }),
  measured('posd', 'Position Down', 'distance', { decimals: 1 }),
  measured('vx', 'Velocity North', 'speed'),
  measured('vy', 'Velocity East', 'speed'),
  measured('vz', 'Velocity Down', 'speed'),
  measured('QNH', 'QNH', 'pressure'),
  // Attitude
  fixed('roll', 'Roll', '°', 0),
  fixed('pitch', 'Pitch', '°', 0),
  fixed('yaw', 'Heading', '°', 0),
  fixed('AOA', 'Angle of Attack', '°', 1),
  fixed('SSA', 'Sideslip Angle', '°', 1),
  fixed('crit_AOA', 'Critical Angle of Attack', '°', 1),
  // Navigation
  measured('wp_dist', 'Distance to WP', 'distance', { inPlanner: true }),
  fixed('wpno', 'Waypoint', '', 0),
  fixed('nav_bearing', 'Nav Bearing', '°', 0),
  fixed('target_bearing', 'Target Bearing', '°', 0),
  fixed('nav_roll', 'Roll Target', '°', 0),
  fixed('nav_pitch', 'Pitch Target', '°', 0),
  fixed('ber_error', 'Bearing Error', '°', 0),
  measured('alt_error', 'Altitude Error', 'altitude', { inPlanner: true }),
  measured('targetalt', 'Target Altitude', 'altitude', { inPlanner: true }),
  measured('aspd_error', 'Airspeed Error', 'speed', { inPlanner: true }),
  measured('targetairspeed', 'Target Airspeed', 'speed', { inPlanner: true }),
  measured('xtrack_error', 'Crosstrack Error', 'distance', { decimals: 1 }),
  measured('toh', 'Time over Home', 'time'),
  measured('tot', 'Time over Target', 'time'),
  { ...base, name: 'mode', label: 'Flight Mode', text: true },
  // Sensors
  measured('airspeed', 'Airspeed', 'speed', { inPlanner: true }),
  // in the planner's speed unit each second
  fixed('accel_air', 'Airspeed Acceleration', '', 2),
  fixed('asratio', 'Airspeed Ratio', '', 2),
  measured('sonarrange', 'Rangefinder', 'altitude', { inPlanner: true }),
  fixed('sonarvoltage', 'Rangefinder Voltage', 'V', 2),
  measured('hygrotemp1', 'Hygrometer Temperature', 'temperature', { scale: 0.01 }),
  measured('hygrotemp2', 'Hygrometer 2 Temperature', 'temperature', { scale: 0.01 }),
  fixed('hygrohumi1', 'Humidity', '%', 0, 0.01),
  fixed('hygrohumi2', 'Humidity 2', '%', 0, 0.01),
  measured('press_abs', 'Pressure', 'pressure'),
  measured('press_abs2', 'Pressure 2', 'pressure'),
  fixed('rpm1', 'RPM 1', 'rpm', 0),
  fixed('rpm2', 'RPM 2', 'rpm', 0),
  // Battery
  fixed('battery_voltage', 'Battery Voltage', 'V', 2),
  fixed('current', 'Battery Current', 'A', 1),
  fixed('watts', 'Power', 'W', 0),
  fixed('battery_remaining', 'Battery Remaining', '%', 0),
  measured('battery_usedmah', 'Battery Used', 'charge'),
  fixed('battery_usedwh', 'Energy Used', 'Wh', 1),
  fixed('battery_mahperkm', 'Efficiency', 'mAh/km', 0),
  fixed('battery_whperkm', 'Energy Efficiency', 'Wh/km', 1),
  measured('battery_kmleft', 'Range Left', 'distance', { scale: 1000, longWay: true }),
  // Hardware
  fixed('boardvoltage', 'Board Voltage', 'V', 2, 0.001),
  fixed('servovoltage', 'Servo Rail Voltage', 'V', 2, 0.001),
  fixed('hwvoltage', 'Hardware Voltage', 'V', 2),
  measured('mcutemp', 'MCU Temperature', 'temperature'),
  fixed('mcuvoltage', 'MCU Voltage', 'V', 2),
  fixed('mcuminvolt', 'MCU Lowest Voltage', 'V', 2),
  fixed('mcumaxvolt', 'MCU Highest Voltage', 'V', 2),
  // Telemetry
  fixed('rxrssi', 'RC RSSI', '%', 0),
  fixed('linkqualitygcs', 'Link Quality', '%', 0),
  fixed('rssi', 'Radio RSSI', '', 0),
  fixed('remrssi', 'Radio Remote RSSI', '', 0),
  fixed('noise', 'Radio Noise', '', 0),
  fixed('remnoise', 'Radio Remote Noise', '', 0),
  fixed('localsnrdb', 'Radio SNR', 'dB', 0),
  fixed('remotesnrdb', 'Radio Remote SNR', 'dB', 0),
  fixed('txbuffer', 'Radio TX Buffer', '%', 0),
  measured('DistRSSIRemain', 'Radio Range Left', 'distance', { longWay: true }),
  // Radio Link: what TitanLRS and mLRS radios report
  fixed('mlrs_lq_up', 'Uplink LQ', '%', 0),
  fixed('mlrs_lq_up_mav', 'Uplink MAVLink LQ', '%', 0),
  fixed('mlrs_rssi_up1', 'Uplink RSSI 1', 'dBm', 0),
  fixed('mlrs_rssi_up2', 'Uplink RSSI 2', 'dBm', 0),
  fixed('mlrs_snr_up1', 'Uplink SNR 1', 'dB', 0),
  fixed('mlrs_snr_up2', 'Uplink SNR 2', 'dB', 0),
  fixed('mlrs_lq_down', 'Downlink LQ', '%', 0),
  fixed('mlrs_rssi_down1', 'Downlink RSSI 1', 'dBm', 0),
  fixed('mlrs_rssi_down2', 'Downlink RSSI 2', 'dBm', 0),
  fixed('mlrs_snr_down1', 'Downlink SNR 1', 'dB', 0),
  fixed('mlrs_snr_down2', 'Downlink SNR 2', 'dB', 0),
  { ...base, name: 'mlrs_mode', label: 'Radio Mode', text: true },
  { ...base, name: 'mlrs_band', label: 'Radio Band', text: true },
  fixed('mlrs_rate_up', 'Uplink Packet Rate', 'Hz', 0),
  fixed('mlrs_rate_down', 'Downlink Packet Rate', 'Hz', 0),
  fixed('mlrs_power_tx', 'TX Power', 'dBm', 0),
  fixed('mlrs_power_rx', 'RX Power', 'dBm', 0),
  named('mlrs_antenna_rx', 'RX Antenna', ['', '1', '2']),
  named('mlrs_antenna_tx', 'TX Antenna', ['', '1', '2', '1 + 2']),
  fixed('mlrs_sensitivity_up', 'Uplink Sensitivity', 'dBm', 0),
  fixed('mlrs_sensitivity_down', 'Downlink Sensitivity', 'dBm', 0),
  fixed('mlrs_serial_up', 'Uplink Serial Rate', 'B/s', 0),
  fixed('mlrs_serial_down', 'Downlink Serial Rate', 'B/s', 0),
  fixed('mlrs_frequency1', 'Radio Frequency 1', 'MHz', 2, 1e-6),
  fixed('mlrs_frequency2', 'Radio Frequency 2', 'MHz', 2, 1e-6),
  named('mlrs_type', 'Radio Type', ['Unknown', 'HereLink', 'Dragon Link', 'RFD900', 'Crossfire', 'ExpressLRS', 'mLRS']),
  // EKF
  measured('ekfposhoracc', 'EKF Horizontal Accuracy', 'distance', { decimals: 2 }),
  measured('ekfposvertacc', 'EKF Vertical Accuracy', 'distance', { decimals: 2 }),
  fixed('ekfvelv', 'EKF Velocity Variance', '', 2),
  fixed('ekfposhor', 'EKF Horizontal Position Variance', '', 2),
  fixed('ekfposvert', 'EKF Vertical Position Variance', '', 2),
  fixed('ekfcompv', 'EKF Compass Variance', '', 2),
  fixed('ekfteralt', 'EKF Terrain Variance', '', 2),
  // Vibration
  fixed('vibex', 'Vibration X', 'm/s²', 1),
  fixed('vibey', 'Vibration Y', 'm/s²', 1),
  fixed('vibez', 'Vibration Z', 'm/s²', 1),
  // Terrain
  measured('ter_alt', 'Terrain Altitude', 'altitude', { inPlanner: true }),
  measured('ter_curalt', 'Height Above Terrain', 'altitude', { inPlanner: true }),
  // EFI
  fixed('efi_rpm', 'EFI RPM', 'rpm', 0),
  fixed('efi_load', 'EFI Load', '%', 0),
  measured('efi_headtemp', 'EFI Head Temperature', 'temperature'),
  measured('efi_exhasttemp', 'EFI Exhaust Temperature', 'temperature'),
  measured('efi_intaketemp', 'EFI Intake Temperature', 'temperature'),
  fixed('efi_fuelflow', 'EFI Fuel Flow', 'cm³/min', 1),
  fixed('efi_fuelconsumed', 'EFI Fuel Used', 'cm³', 0),
  measured('efi_baro', 'EFI Baro', 'pressure', { scale: 10, unit: 'kPa' }),
  measured('efi_fuelpressure', 'EFI Fuel Pressure', 'pressure', { scale: 10, unit: 'kPa' }),
  // Generator
  fixed('gen_voltage', 'Generator Voltage', 'V', 1),
  fixed('gen_current', 'Generator Current', 'A', 1),
  fixed('gen_speed', 'Generator Speed', 'rpm', 0),
  measured('gen_runtime', 'Generator Run Time', 'time'),
  measured('gen_maint_time', 'Generator Time to Service', 'time'),
  // Software
  named('landed_state', 'Landed State', ['Unknown', 'On Ground', 'In Air', 'Taking Off', 'Landing']),
  named('vtol_state', 'VTOL State', ['Unknown', 'To Fixed Wing', 'To Multicopter', 'Multicopter', 'Fixed Wing']),
  named('fenceb_status', 'Fence', ['Inside', 'Breached']),
  fixed('armed', 'Armed', '', 0),
  fixed('landed', 'Landed', '', 0),
  fixed('safetyactive', 'Safety Switch On', '', 0),
  fixed('terrainactive', 'Terrain Following', '', 0),
  fixed('load', 'CPU Load', '%', 1),
]
const knownBy = new Map(known.map((k, i) => [k.name, { ...k, rank: i }]))
/** What another lists better: the same in another unit, and parts of a number for the HUD. */
const unlisted = new Set(['timeInAirMinSec', 'verticalspeed_fpm', 'altd100', 'altd1000', 'targetaltd100'])

const battery = (n: string) => (n ? `Battery ${n} ` : 'Battery ')
/** Values numbered alike: their label, and how to make the rest of them. */
const series: readonly (readonly [RegExp, (name: string, n: string) => Known])[] = [
  [/^battery_voltage(\d)$/, (name, n) => fixed(name, `Battery ${n} Voltage`, 'V', 2)],
  [/^current(\d)$/, (name, n) => fixed(name, `Battery ${n} Current`, 'A', 1)],
  [/^battery_remaining(\d)$/, (name, n) => fixed(name, `Battery ${n} Remaining`, '%', 0)],
  [/^battery_usedmah(\d)$/, (name, n) => measured(name, `Battery ${n} Used`, 'charge')],
  [/^battery_remainmin(\d?)$/, (name, n) => measured(name, `${battery(n)}Time Left`, 'time', { scale: 60 })],
  [/^battery_temp(\d?)$/, (name, n) => measured(name, `${battery(n)}Temperature`, 'temperature')],
  [/^battery_cell(\d+)$/, (name, n) => fixed(name, `Cell ${n}`, 'V', 2)],
  [/^ch(\d+)in$/, (name, n) => fixed(name, `RC In ${n}`, 'µs', 0)],
  [/^ch(\d+)out$/, (name, n) => fixed(name, `Servo ${n}`, 'µs', 0)],
  [/^ch(\d+)percent$/, (name, n) => fixed(name, `RC ${n}`, '%', 0)],
  [/^esc(\d+)_volt$/, (name, n) => fixed(name, `ESC ${n} Voltage`, 'V', 2)],
  [/^esc(\d+)_curr$/, (name, n) => fixed(name, `ESC ${n} Current`, 'A', 1)],
  [/^esc(\d+)_rpm$/, (name, n) => fixed(name, `ESC ${n} RPM`, 'rpm', 0)],
  [/^esc(\d+)_temp$/, (name, n) => measured(name, `ESC ${n} Temperature`, 'temperature')],
  [/^rangefinder(\d+)$/, (name, n) => measured(name, `Rangefinder ${n}`, 'distance', { scale: 0.01, decimals: 2 })],
  [/^imu(\d)_temp$/, (name, n) => measured(name, `IMU ${n} Temperature`, 'temperature')],
  [/^vibeclip(\d)$/, (name, n) => fixed(name, `IMU ${Number(n) + 1} Clipping`, '', 0)],
  [/^errors_count(\d)$/, (name, n) => fixed(name, `Errors ${n}`, '', 0)],
  [/^customfield(\d+)$/, (name, n) => fixed(name, `Custom ${n}`, '', 2)],
]
/** The units the state's labels have, as written beside a value. */
const symbols: Readonly<Record<string, string>> = {
  Amps: 'A', mah: 'mAh', Volt: 'V', sec: 's', Deg: '°', dd: '°', cm3: 'cm³', 'cm3/min': 'cm³/min', C: '°C', ms: 'm/s', load: 'g',
}

function fromSeries(name: string): Known | undefined {
  for (const [pattern, make] of series) {
    const m = pattern.exec(name)
    if (m) return make(name, m[1]!)
  }
  return undefined
}
/** One known only by the state's label, whose units in the planner's are a word for them. */
function fromLabel(name: string): Known {
  const { text, unit, type } = fieldInfo[name]!, label = bare(text) || name
  if (unit === 'dist' || unit === 'alt' || unit === 'speed') return measured(name, label, unit === 'dist' ? 'distance' : unit === 'alt' ? 'altitude' : 'speed', { inPlanner: true })
  return fixed(name, label, symbols[unit] ?? unit, type === 'float' ? 2 : 0)
}
/** A label without the units in brackets at its end: "Altitude" for "Altitude (alt)". */
export function bare(text: string): string {
  const t = text.trim(), open = t.lastIndexOf('(')
  return t.endsWith(')') && open > 0 ? t.slice(0, open).trim() : t
}
const canShow = (name: string) => Object.hasOwn(fieldInfo, name) && (['mode', 'mlrs_mode', 'mlrs_band'].includes(name) || ['float', 'int', 'bool'].includes(fieldInfo[name]!.type))

const made = new Map<string, DashboardValue | undefined>()
/** The value by its name; undefined for one the state doesn't have, or that can't be shown. */
export function valueOf(name: string): DashboardValue | undefined {
  if (!made.has(name)) made.set(name, name.startsWith(CUSTOM) ? custom(name.slice(CUSTOM.length)) : make(name))
  return made.get(name)
}
function make(name: string): DashboardValue | undefined {
  if (!canShow(name)) return undefined
  const { text, unit, group, type } = fieldInfo[name]!, { rank: _, ...own } = knownBy.get(name) ?? { rank: 0, ...(fromSeries(name) ?? fromLabel(name)) }
  return { ...own, group: groups.find(([from]) => from === group)?.[1] ?? (group || OTHER), ownText: unit ? `${text} (${unit})` : text, ...(type === 'bool' && { yesNo: true }) }
}
/** A vehicle's own named value, by the name it gives it. */
function custom(name: string): DashboardValue | undefined {
  return name ? { ...fixed(CUSTOM + name, name.replace(/^MAV_/, ''), '', 2), group: VEHICLES, ownText: name } : undefined
}
/** The field a value is read from: a vehicle's own named value's, while it has named one; else its own. */
export function fieldOf(name: string, customNames: ReadonlyMap<string, string>): string | undefined {
  if (!name.startsWith(CUSTOM)) return name
  const own = name.slice(CUSTOM.length)
  for (const [field, n] of customNames) if (n === own) return field
  return undefined
}
/** Every value that can be shown, by its group in the order they are listed, then the known ones, then by label. */
export function allValues(customNames: ReadonlyMap<string, string>): DashboardValue[] {
  const names = [...Object.keys(fieldInfo).filter((n) => !n.startsWith('customfield') && !unlisted.has(n)), ...[...customNames.values()].map((n) => CUSTOM + n)]
  const rank = (v: DashboardValue) => knownBy.get(v.name)?.rank ?? known.length
  return names.flatMap((n) => valueOf(n) ?? []).sort((a, b) =>
    groupRank(a.group) - groupRank(b.group) || stringCompareTo(a.group, b.group) || rank(a) - rank(b) || stringCompareTo(a.label, b.label) || (a.name < b.name ? -1 : 1))
}

/** Whether it is a number that can be measured against levels, a bar and a trend. */
export const isMeasure = (v: DashboardValue): boolean => !v.text && !v.yesNo && !v.names
export const hasUnits = (v: DashboardValue): boolean => isMeasure(v) && unitsOf(v.quantity).length > 0
/** The unit it is shown in for the key chosen ("" for none); undefined where it has no choice of one. */
export const unitFor = (v: DashboardValue, key: string, planner: PlannerUnits): DashboardUnit | undefined => (hasUnits(v) ? findUnit(v.quantity, key || v.unit, planner, v.longWay) : undefined)
export const symbolIn = (v: DashboardValue, unit: DashboardUnit | undefined): string => (isMeasure(v) ? unit?.symbol ?? v.symbol : '')
export const decimalsIn = (v: DashboardValue, unit: DashboardUnit | undefined): number => v.decimals ?? unit?.decimals ?? 2

/** The state's reading in its base unit. A flag is 1 or 0; NaN for none, and for text. */
export function baseOf(v: DashboardValue, reading: unknown, planner: PlannerUnits): number {
  if (typeof reading === 'boolean') return reading ? 1 : 0
  if (typeof reading !== 'number') return NaN
  // TP shows it in the planner's speed unit each second, without saying so
  if (v.name === 'accel_air') return reading * planner.speed
  return v.convert ? v.convert(reading) : reading * v.scale
}
/** A number as TP's CurrentState gives it, in the base unit: what old dashboards kept their levels in. */
export function baseOfShown(v: DashboardValue, reading: number, planner: PlannerUnits): number {
  if (v.convert) return v.convert(reading)
  if (!v.inPlanner) return reading * v.scale
  return reading / (multiplierOf(planner, v.quantity) || 1)
}
/** A reading in its base unit, as it is shown in the unit. */
export function valueText(v: DashboardValue, value: number, unit: DashboardUnit | undefined, decimals: number): string {
  const name = v.names?.[Math.round(value)]
  if (name !== undefined) return name
  if (v.yesNo) return Number.isNaN(value) ? NONE : value !== 0 ? 'Yes' : 'No'
  if (unit?.key === CLOCK) return clockText(value)
  return numberText(unit ? fromBase(unit, value) : value, decimals)
}
