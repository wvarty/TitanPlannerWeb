import type { FastState } from '@tgcs/core/api/link.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'
import { emptyHud, type HudData } from '../../hud/data.ts'

export interface HudSettings {
  /** BATT_LOW_VOLT's and _MAH's stand-ins: TP speechbatteryvolt, speechbatterypercent */
  warnVolts: number
  warnPercent: number
  /** 0 shows the pack's voltage, else the cell's */
  cells: number
  items: HudData['items']
  /** an ArduPlane, which circles what it goes to */
  plane?: boolean
}
type Fields = Readonly<Record<string, unknown>>
type Params = ReadonlyMap<string, Param>

/** TP FlightData.cs mainloop: the vehicle's own low and critical limits, or the planner's where it has none. */
export function batteryLevel(volts: number, percent: number, params: Params, s: Pick<HudSettings, 'warnVolts' | 'warnPercent'>): HudData['batteryLevel'] {
  const p = (n: string) => params.get(n)?.value ?? 0
  const share = (mah: string) => (p(mah) > 0 && params.has('BATT_CAPACITY') ? (p(mah) / p('BATT_CAPACITY')) * 100 : 0)
  const warnV = p('BATT_LOW_VOLT') || s.warnVolts, warnP = share('BATT_LOW_MAH') || s.warnPercent
  const critV = p('BATT_CRT_VOLT') || warnV, critP = share('BATT_CRT_MAH') || warnP
  if (volts <= critV || percent < critP) return 'critical'
  return volts <= warnV || percent < warnP ? 'low' : 'ok'
}

/**
 * How near its target the vehicle counts as there, in meters: the waypoint radius, and for a plane no less than the radius it
 * circles at. TP FlightData.cs WaypointRadius, which does not know Plane 4.7's LOITER_RADIUS.
 */
export function waypointRadius(params: Params, plane: boolean, mode: string): number {
  const p = (n: string) => Math.abs(params.get(n)?.value ?? 0)
  const radius = params.has('WP_RADIUS_M') ? p('WP_RADIUS_M') : params.has('WPNAV_RADIUS') ? p('WPNAV_RADIUS') / 100 : p('WP_RADIUS')
  const loiter = p('LOITER_RADIUS') || p('WP_LOITER_RAD')
  return plane ? Math.max(radius, (mode.toUpperCase() === 'RTL' && p('RTL_RADIUS')) || loiter) : radius || loiter
}

/** as core's current-state.ts */
const METERS_PER_DEGREE = 111_319.5
/**
 * The vehicle's place from home in meters, on a flat earth as TP's DistToHome; nowhere until home is set. HUD.Titan.cs FillTitanFrame.
 * `around`: the same, and from the nearest whole degrees until home is set, so that Snipes' grid is always there and still slides by.
 */
function onGround(home: { lat: number; lng: number } | undefined, lat: number, lng: number): Pick<HudData, 'north' | 'east' | 'around'> {
  const set = home !== undefined && (home.lat !== 0 || home.lng !== 0)
  const away = (from: { lat: number; lng: number }) => ({ north: (lat - from.lat) * METERS_PER_DEGREE, east: (lng - from.lng) * METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180) })
  if (lat === 0 && lng === 0) return { north: NaN, east: NaN, around: { north: 0, east: 0 } }
  const around = away(set ? home : { lat: Math.round(lat), lng: Math.round(lng) })
  return set ? { ...around, around } : { north: NaN, east: NaN, around }
}

/** The vehicle's state as the HUD shows it, as TP binds it (FlightData.Designer.cs hud1). */
export function hudData(state: Fields, fast: FastState | undefined, params: Params, u: DisplayUnits, s: HudSettings, connected: boolean, armedAt?: number): HudData {
  if (!connected) return { ...emptyHud, speedUnit: u.speed.name, altUnit: u.alt.name, distUnit: u.dist.name }
  const n = (k: string) => Number(state[k] ?? 0)
  const on = (k: string) => state[k] === true
  const f = (k: keyof FastState) => Number(fast?.[k] ?? state[k] ?? 0)
  const speed = u.speed.multiplier, mode = String(state['mode'] ?? ''), feet = u.alt.name === 'ft'
  const minSpeed = params.get('AIRSPEED_MIN')?.value ?? params.get('ARSPD_FBW_MIN')?.value
  const batteries = [{ voltage: n('battery_voltage'), current: n('current'), remaining: n('battery_remaining'), cells: s.cells || undefined }]
  if (n('battery_voltage2') > 0) batteries.push({ voltage: n('battery_voltage2'), current: n('current2'), remaining: n('battery_remaining2'), cells: undefined })
  return {
    connected, armed: on('armed'), armedAt,
    roll: f('roll'), pitch: f('pitch'), heading: f('yaw'), groundcourse: f('groundcourse'), targetHeading: f('nav_bearing'),
    azToMav: n('AZToMAV'), distToHome: n('DistToHome') * u.dist.multiplier,
    airspeed: f('airspeed') * speed, groundspeed: f('groundspeed') * speed, targetSpeed: n('targetairspeed') * speed, accelAir: n('accel_air') * speed,
    lowAirspeed: on('lowairspeed'), lowGroundspeed: on('lowgroundspeed'), minSpeed: minSpeed ? minSpeed * speed : undefined,
    alt: f('alt') * u.alt.multiplier, targetAlt: n('targetalt') * u.alt.multiplier, homeAlt: n('HomeAlt'),
    ...onGround(state['HomeLocation'] as { lat: number; lng: number } | undefined, f('lat'), f('lng')), height: f('alt'),
    // feet a minute with feet, as pilots read it
    climb: f('verticalspeed'), verticalSpeed: f('verticalspeed') * (feet ? u.alt.multiplier * 60 : 1), speedPerMeter: speed,
    speedUnit: u.speed.name, altUnit: u.alt.name, distUnit: u.dist.name,
    mode, wpno: n('wpno'), wpDist: n('wp_dist') * u.dist.multiplier, targetBearing: f('target_bearing'),
    wpRadius: waypointRadius(params, s.plane === true, mode), atTarget: false,
    windDir: n('wind_dir'), windSpeed: n('wind_vel') * speed, xtrackError: n('xtrack_error'), turnRate: n('turnrate'),
    aoa: n('AOA'), ssa: n('SSA'), critAoa: n('crit_AOA') || 25,
    // the accelerometer has what holds the vehicle up, the other way from what is felt as down: to the left and up of it at rest
    // with the right wing low, where the ball is at the right. Nothing without a reading
    slip: n('az') === 0 ? 0 : (Math.atan2(-n('ay'), -n('az')) * 180) / Math.PI,
    batteries, batteryLevel: batteryLevel(n('battery_voltage'), n('battery_remaining'), params, s),
    gps: n('gpsstatus'), gps2: n('gpsstatus2'), satellites: n('satcount'), ekf: n('ekfstatus'), vibe: [n('vibex'), n('vibey'), n('vibez')],
    load: n('load'), linkQuality: n('linkqualitygcs'), prearmOk: on('prearmstatus'), safety: on('safetyactive'), failsafe: on('failsafe'),
    message: String(state['messageHigh'] ?? ''), severity: n('messageHighSeverity'), items: s.items,
  }
}

/** A HUD user item's value, as TP's HUD writes it. */
export function itemText(name: string, value: unknown, multiplier = 1): string {
  if (typeof value === 'string') return value
  const v = Number(value ?? 0) * multiplier
  if (name.includes('lat') || name.includes('lng')) return String(Number(v.toFixed(7)))
  if (name === 'battery_usedmah') return v.toFixed(0)
  if (name === 'timeInAir') return [v / 3600, (v / 60) % 60, v % 60].map((x) => String(Math.trunc(x)).padStart(2, '0')).join(':')
  return String(Number(v.toFixed(2)))
}
