/** What a flight's statistics and summary say about a vehicle. TP ExtLibs/ArduPilot/FlightInfo.cs. */
import { FIRMWARE_VERSION_TYPE, MAV_AUTOPILOT, MAV_TYPE as T } from '../mavlink/generated/enums.ts'
import { sha256 } from '../mavlink/sha256.ts'
import type { DisplayUnits } from '../util/units.ts'
import type { Version } from './fields.ts'

/** None is anything that doesn't fly or drive: a ground station, gimbal, camera, antenna tracker or companion computer. */
export type VehicleKind = 'None' | 'Copter' | 'Helicopter' | 'Plane' | 'VTOL' | 'Blimp' | 'Rover' | 'Boat' | 'Sub'

const KINDS = new Map<number, VehicleKind>([
  ...[T.QUADROTOR, T.HEXAROTOR, T.OCTOROTOR, T.TRICOPTER, T.COAXIAL, T.DECAROTOR, T.DODECAROTOR, T.GENERIC_MULTIROTOR]
    .map((t) => [t, 'Copter'] as const),
  [T.HELICOPTER, 'Helicopter'],
  [T.FIXED_WING, 'Plane'],
  ...[T.VTOL_TAILSITTER_DUOROTOR, T.VTOL_TAILSITTER_QUADROTOR, T.VTOL_TILTROTOR, T.VTOL_FIXEDROTOR, T.VTOL_TAILSITTER,
    T.VTOL_TILTWING, T.VTOL_RESERVED5, T.VTOL_GYRODYNE].map((t) => [t, 'VTOL'] as const),
  [T.AIRSHIP, 'Blimp'],
  [T.FREE_BALLOON, 'Blimp'],
  [T.GROUND_ROVER, 'Rover'],
  [T.GROUND_QUADRUPED, 'Rover'],
  [T.SURFACE_BOAT, 'Boat'],
  [T.SUBMARINE, 'Sub'],
])
/** By MAV_TYPE. */
export const classify = (type: number): VehicleKind => KINDS.get(type) ?? 'None'

export const isAircraft = (vehicle: VehicleKind): boolean =>
  vehicle === 'Copter' || vehicle === 'Helicopter' || vehicle === 'Plane' || vehicle === 'VTOL' || vehicle === 'Blimp'

const KEEP = new Set(['VTOL', 'GCS', 'ADSB', 'OSD', 'IMU', 'GPS', 'PX4'])
/** A MAVLink enum value's name as words: "Quadrotor", "Fixed Wing", "VTOL Tiltrotor", "Ground Rover". */
export const words = (name: string): string =>
  name.split('_').filter(Boolean).map((p) => (KEEP.has(p) ? p : p.slice(0, 1).toUpperCase() + p.slice(1).toLowerCase())).join(' ')

/** By MAV_AUTOPILOT. */
export function autopilotName(autopilot: number): string {
  if (autopilot === MAV_AUTOPILOT.ARDUPILOTMEGA) return 'ArduPilot'
  if (autopilot === MAV_AUTOPILOT.PX4) return 'PX4'
  return words(Object.entries(MAV_AUTOPILOT).find(([, v]) => v === autopilot)?.[0] ?? String(autopilot))
}

/** ArduPilot's firmware by the kind of vehicle (a helicopter runs ArduCopter, a VTOL ArduPlane, a boat ArduRover), else the autopilot's name. */
export function firmwareName(autopilot: number, vehicle: VehicleKind): string {
  if (autopilot !== MAV_AUTOPILOT.ARDUPILOTMEGA) return autopilotName(autopilot)
  switch (vehicle) {
    case 'Copter':
    case 'Helicopter': return 'ArduCopter'
    case 'Plane':
    case 'VTOL': return 'ArduPlane'
    case 'Rover':
    case 'Boat': return 'ArduRover'
    case 'Sub': return 'ArduSub'
    case 'Blimp': return 'Blimp'
    default: return 'ArduPilot'
  }
}

/** "4.5.7" from AUTOPILOT_VERSION, else from the vehicle's banner ("ArduCopter V4.5.7 (2a3dc4b7)"), else null. */
export function firmwareVersion(version: Version | null, banner: string | null): string | null {
  if (version && (version.major > 0 || version.minor > 0)) return `${version.major}.${version.minor}.${Math.max(0, version.build)}`
  return /\bV(\d+\.\d+(?:\.\d+)?)/.exec(banner ?? '')?.[1] ?? null
}

/** The release type AUTOPILOT_VERSION gave, kept as the version's last part. */
export function firmwareRelease(version: Version | null): string | null {
  if (!version || (version.major === 0 && version.minor === 0) || version.revision < 0) return null
  switch (version.revision) {
    case FIRMWARE_VERSION_TYPE.OFFICIAL: return 'official'
    case FIRMWARE_VERSION_TYPE.RC: return 'rc'
    case FIRMWARE_VERSION_TYPE.BETA: return 'beta'
    case FIRMWARE_VERSION_TYPE.ALPHA: return 'alpha'
    case FIRMWARE_VERSION_TYPE.DEV: return 'dev'
    default: return null
  }
}

/**
 * The board's name from the line ArduPilot sends with its serial number ("CubeOrange 003F0036 3133510D 36383430"),
 * without the number; null for any other line, or one whose first word could be part of it.
 */
export function boardName(serialLine: string | null): string | null {
  const name = /^\s*([A-Za-z][\w\-.]{0,39})\s+[0-9A-Fa-f]{4,}(?:\s+[0-9A-Fa-f]{4,})*\s*$/.exec(serialLine ?? '')?.[1]
  return name === undefined || /^[0-9A-Fa-f]+$/.test(name) ? null : name
}

/** "QUAD/X" from ArduPilot's "Frame: QUAD/X", else null. */
export const frameName = (frameLine: string | null): string | null =>
  /^\s*Frame:\s*(\S.*?)\s*$/i.exec(frameLine ?? '')?.[1]?.slice(0, 40) ?? null

/**
 * The same short id for the same autopilot every time, from its unique id (AUTOPILOT_VERSION's uid2, else uid)
 * through SHA-256, so it counts vehicles without giving their serial numbers. Null without one, as in SITL.
 */
export function vehicleId(uid: bigint, uid2: string | null): string | null {
  let source: string
  if (uid2 && /[^0]/.test(uid2)) source = uid2.toLowerCase()
  else if (uid !== 0n) source = uid.toString(16).padStart(16, '0')
  else return null
  const hash = sha256(new TextEncoder().encode(`TitanPlanner vehicle ${source}`))
  return Array.from(hash.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
}

const FIXES = ['No GPS', 'No Fix', '2D', '3D', 'DGPS', 'RTK Float', 'RTK Fixed', 'Static', 'PPP']
export const gpsFixName = (fix: number): string | null => FIXES[fix] ?? null

/**
 * The alert a status text tells of, by its words and not its numbers. Null for a text that tells of none.
 */
export function alert(text: string | null): string | null {
  if (!text) return null
  const t = text.toLowerCase()
  const has = (s: string) => t.includes(s)
  if (has('crash') && !has('crash dump')) return 'crash'
  if (has('thrust loss')) return 'thrust_loss'
  if (has('yaw imbalance')) return 'yaw_imbalance'
  if (has('parachute') && has('release')) return 'parachute'
  if (has('radio failsafe') || has('rc failsafe') || (has('failsafe') && (has('radio') || has('throttle')))) return 'radio_failsafe'
  if (has('failsafe') && has('gcs')) return 'gcs_failsafe'
  if (has('ekf failsafe') || has('ekf variance')) return 'ekf_failsafe'
  if (has('battery failsafe') || (t.startsWith('battery') && (has(' low') || has('critical')))) return 'battery_failsafe'
  if (has('fence') && has('breach')) return 'fence_breach'
  if (has('terrain') && has('failsafe')) return 'terrain_failsafe'
  if (has('gps glitch')) return 'gps_glitch'
  if (has('vibration compensation')) return 'vibration_compensation'
  if (has('lane switch')) return 'ekf_lane_switch'
  if (has('internal error')) return 'internal_error'
  return has('failsafe') ? 'failsafe' : null
}
export const isMissionComplete = (text: string | null): boolean => text !== null && text.toLowerCase().includes('mission complete')

/** "battery failsafe", "GPS glitch": an alert's name for the user. */
export const alertName = (name: string | null): string =>
  (name ?? '').split('_').map((w) => (w === 'gps' || w === 'ekf' || w === 'gcs' ? w.toUpperCase() : w)).join(' ')

export const summaryTitle = (vehicle: VehicleKind): string =>
  isAircraft(vehicle) ? 'Flight Summary' : vehicle === 'Sub' ? 'Dive Summary' : 'Drive Summary'

/** .NET's Math.Round: a half goes to the even neighbor. */
export function round(value: number, digits = 0): number {
  const scale = 10 ** digits
  const v = value * scale
  const r = Math.round(v)
  return (Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r) / scale + 0 // no -0
}

/** A time to the second: "45 sec", "2 min 20 sec", "2 min", "1 hr 2 min 3 sec"; "0 sec" for none. */
export function duration(seconds: number): string {
  const total = round(Math.max(0, seconds))
  const parts: string[] = []
  if (total >= 3600) parts.push(`${Math.floor(total / 3600)} hr`)
  if (total % 3600 >= 60) parts.push(`${Math.floor((total % 3600) / 60)} min`)
  if (total % 60 > 0 || parts.length === 0) parts.push(`${total % 60} sec`)
  return parts.join(' ')
}

/**
 * A flight's summary (FlightRecord.summary) as lines for the user, in the display's units. What wasn't measured is
 * left out. Numbers are written for `locale`, the system's by default.
 */
export function summaryText(summary: Readonly<Record<string, unknown>>, vehicle: VehicleKind, units: DisplayUnits, locale?: string): string {
  const lines: string[] = []
  const aircraft = isAircraft(vehicle)
  const get = (name: string): number | undefined => {
    const v = summary[name]
    return typeof v === 'number' ? v : undefined
  }
  const number = (v: number, digits: number): string =>
    v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })
  const unit = (v: number, digits: number, name: string): string => `${number(v, digits)} ${name}`.trim()
  // in the display's unit, as km or miles from one of them
  const length = (meters: number): string => {
    const v = meters * units.dist.multiplier
    if (units.dist.name === 'm' && v >= 1000) return `${number(v / 1000, 2)} km`
    if (units.dist.name === 'ft' && v >= 5280) return `${number(v / 5280, 2)} mi`
    return unit(v, 0, units.dist.name)
  }
  const line = (name: string, make: (v: number) => string): void => {
    const v = get(name)
    if (v !== undefined) lines.push(make(v))
  }

  line('armed_time_s', (v) => `Time armed: ${duration(v)}`)
  if (aircraft) line('time_in_air_s', (v) => `Time in the air: ${duration(v)}`)
  else line('time_moving_s', (v) => `Time under way: ${duration(v)}`)
  line('distance_m', (v) => `Distance: ${length(v)}`)
  line('max_distance_from_home_m', (v) => `Farthest from home: ${length(v)}`)
  line('max_altitude_m', (v) => `Highest: ${unit(v * units.alt.multiplier, 0, units.alt.name)} above home`)
  line('max_depth_m', (v) => `Deepest: ${unit(v * units.alt.multiplier, 1, units.alt.name)}`)
  line('max_ground_speed_mps', (v) => {
    const average = get('avg_ground_speed_mps')
    return `Top speed: ${unit(v * units.speed.multiplier, 1, units.speed.name)}`
      + (average === undefined ? '' : `, average ${unit(average * units.speed.multiplier, 1, units.speed.name)}`)
  })
  const used: string[] = []
  const mah = get('battery_used_mah')
  if (mah !== undefined) used.push(`${number(mah, 0)} mAh`)
  const percent = get('battery_used_pct')
  if (percent !== undefined) used.push(`${number(percent, 0)}%`)
  const wh = get('energy_used_wh')
  if (wh !== undefined) used.push(`${number(wh, 1)} Wh`)
  if (used.length > 0) lines.push(`Battery used: ${used.join(', ')}`)
  const end = get('battery_end_v')
  if (end !== undefined)
    line('battery_start_v', (v) => {
      const lowest = get('battery_min_v')
      return `Battery: ${number(v, 2)} V to ${number(end, 2)} V${lowest === undefined ? '' : `, lowest ${number(lowest, 2)} V`}`
    })
  if (get('mah_per_km') !== undefined) line('mah_per_km', (v) => `Efficiency: ${number(v, 0)} mAh/km`)
  else line('wh_per_km', (v) => `Efficiency: ${number(v, 1)} Wh/km`)
  const list = (name: string): string[] => (Array.isArray(summary[name]) ? (summary[name] as string[]) : [])
  const modes = list('flight_modes')
  if (modes.length > 0) lines.push(`Modes: ${modes.join(', ')}`)
  const alerts = list('alerts').map(alertName)
  if (alerts.length === 0 && summary.failsafe === true) alerts.push('failsafe')
  if (alerts.length > 0) lines.push(`Alerts: ${alerts.join(', ')}`)
  if (summary.mission_complete === true) lines.push('Mission completed')
  return lines.join('\n')
}

/** The kind of link, from this app's transport kinds or TP's comms class names. */
export function linkTypeName(kind: string | null): string | null {
  switch (kind) {
    case null:
    case '': return null
    case 'SerialPort':
    case 'WinSerialPort':
    case 'MonoSerialPort':
    case 'AndroidSerial':
    case 'Serial':
    case 'serial': return 'Serial'
    case 'TcpSerial':
    case 'tcp': return 'TCP'
    case 'UdpSerial':
    case 'udp': return 'UDP'
    case 'UdpSerialConnect':
    case 'udpcl': return 'UDP Client'
    case 'WebSocket':
    case 'ws': return 'WebSocket'
    case 'BTSerial': return 'Bluetooth'
    case 'BTSerialBLE':
    case 'CommsBLE': return 'Bluetooth LE'
    case 'CommsWinUSB': return 'USB'
    case 'CommsSerialPipe': return 'Pipe'
    case 'CommsInjection': return 'Injection'
    default: return kind
  }
}
