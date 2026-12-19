import type { FastState } from '@tpn/core/api/link.ts'
import type { Param } from '@tpn/core/params/param.ts'
import type { DisplayUnits } from '@tpn/core/util/units.ts'
import { emptyHud, type HudData } from '../../hud/data.ts'

export interface HudSettings {
  /** BATT_LOW_VOLT's and _MAH's stand-ins: TP speechbatteryvolt, speechbatterypercent */
  warnVolts: number
  warnPercent: number
  /** 0 shows the pack's voltage, else the cell's */
  cells: number
  items: { label: string; value: string }[]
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

/** as core's current-state.ts */
const METERS_PER_DEGREE = 111_319.5
/**
 * The vehicle's place from home in meters, on a flat earth as TP's DistToHome (HUD.Titan.cs FillTitanFrame). TP has no grid
 * until home is set; here it is from the nearest whole degrees until then, so that the grid is always there and still slides by.
 */
function onGround(home: { lat: number; lng: number } | undefined, lat: number, lng: number): { north: number; east: number } {
  if (lat === 0 && lng === 0) return { north: 0, east: 0 }
  const from = home && (home.lat !== 0 || home.lng !== 0) ? home : { lat: Math.round(lat), lng: Math.round(lng) }
  return { north: (lat - from.lat) * METERS_PER_DEGREE, east: (lng - from.lng) * METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180) }
}

/** The vehicle's state as the HUD shows it, as TP binds it (FlightData.Designer.cs hud1). */
export function hudData(state: Fields, fast: FastState | undefined, params: Params, u: DisplayUnits, s: HudSettings, connected: boolean, armedAt?: number): HudData {
  if (!connected) return { ...emptyHud, speedUnit: u.speed.name, altUnit: u.alt.name, distUnit: u.dist.name }
  const n = (k: string) => Number(state[k] ?? 0)
  const on = (k: string) => state[k] === true
  const f = (k: keyof FastState) => Number(fast?.[k] ?? state[k] ?? 0)
  const speed = u.speed.multiplier, feet = u.alt.name === 'ft'
  const batteries = [{ voltage: n('battery_voltage'), current: n('current'), remaining: n('battery_remaining'), cells: s.cells || undefined }]
  if (n('battery_voltage2') > 0) batteries.push({ voltage: n('battery_voltage2'), current: n('current2'), remaining: n('battery_remaining2'), cells: undefined })
  const minSpeed = params.get('AIRSPEED_MIN')?.value ?? params.get('ARSPD_FBW_MIN')?.value
  return {
    connected, armed: on('armed'), armedAt,
    roll: f('roll'), pitch: f('pitch'), heading: f('yaw'), groundcourse: f('groundcourse'), targetHeading: f('nav_bearing'),
    azToMav: n('AZToMAV'), distToHome: n('DistToHome') * u.dist.multiplier,
    airspeed: f('airspeed') * speed, groundspeed: f('groundspeed') * speed, targetSpeed: n('targetairspeed') * speed, accelAir: n('accel_air') * speed,
    lowAirspeed: on('lowairspeed'), lowGroundspeed: on('lowgroundspeed'), minSpeed: minSpeed ? minSpeed * speed : undefined,
    alt: f('alt') * u.alt.multiplier, targetAlt: n('targetalt') * u.alt.multiplier, homeAlt: n('HomeAlt'),
    ...onGround(state['HomeLocation'] as { lat: number; lng: number } | undefined, f('lat'), f('lng')), height: f('alt'),
    // feet a minute with feet, as pilots read it
    verticalSpeed: f('verticalspeed') * (feet ? u.alt.multiplier * 60 : 1), climb: f('verticalspeed'),
    speedUnit: u.speed.name, altUnit: u.alt.name, distUnit: u.dist.name,
    mode: String(state['mode'] ?? ''), wpno: n('wpno'), wpDist: n('wp_dist') * u.dist.multiplier, targetBearing: f('target_bearing'),
    windDir: n('wind_dir'), windSpeed: n('wind_vel') * speed, xtrackError: n('xtrack_error'), turnRate: n('turnrate'),
    aoa: n('AOA'), ssa: n('SSA'), critAoa: n('crit_AOA') || 25,
    batteries, batteryLevel: batteryLevel(n('battery_voltage'), n('battery_remaining'), params, s),
    gps: n('gpsstatus'), gps2: n('gpsstatus2'), ekf: n('ekfstatus'), vibe: [n('vibex'), n('vibey'), n('vibez')],
    load: n('load'), prearmOk: on('prearmstatus'), safety: on('safetyactive'), failsafe: on('failsafe'),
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
