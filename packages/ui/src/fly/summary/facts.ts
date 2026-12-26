/** The facts of a flight's summary one by one, as TP's FlightInfo.SummaryText has them in lines. */
import type { FlightEnded } from '@tgcs/core/api/fly-extras.ts'
import { duration, isAircraft, summaryTitle } from '@tgcs/core/state/flight-info.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'

export interface Fact { label: string; value: string; low?: boolean }
/** under this much battery at the end is worth a color */
const LOW_BATTERY = 20

export const titleOf = (e: FlightEnded): string => summaryTitle(e.kind) + (e.several ? ` (Vehicle ${e.sysid})` : '')
export function factsOf(e: FlightEnded, units: DisplayUnits, locale?: string): Fact[] {
  const s = e.summary, facts: Fact[] = []
  const num = (v: number, places: number) => v.toLocaleString(locale, { minimumFractionDigits: places, maximumFractionDigits: places })
  const length = (m: number) => {
    const v = m * units.dist.multiplier, feet = units.dist.name === 'ft', long = feet ? 5280 : 1000
    return v >= long ? `${num(v / long, 2)} ${feet ? 'mi' : 'km'}` : `${num(v, 0)} ${units.dist.name}`
  }
  const speed = (v: number) => `${num(v * units.speed.multiplier, 1)} ${units.speed.name}`
  const add = (name: string, label: string, text: (v: number) => string, low = false) => {
    const v = s[name]
    if (typeof v === 'number') facts.push({ label, value: text(v), ...(low && { low }) })
  }
  add('armed_time_s', 'Armed', duration)
  if (isAircraft(e.kind)) add('time_in_air_s', 'In the air', duration)
  else add('time_moving_s', 'Under way', duration)
  add('distance_m', 'Distance', length)
  add('max_distance_from_home_m', 'Farthest from home', length)
  add('max_altitude_m', 'Highest above home', (v) => `${num(v * units.alt.multiplier, 0)} ${units.alt.name}`)
  add('max_depth_m', 'Deepest', (v) => `${num(v * units.alt.multiplier, 1)} ${units.alt.name}`)
  add('max_ground_speed_mps', 'Top ground speed', speed)
  add('avg_ground_speed_mps', 'Mean ground speed', speed)
  add('battery_used_mah', 'Battery used', (v) => `${num(v, 0)} mAh`)
  add('battery_used_pct', 'Battery used', (v) => `${num(v, 0)}%`)
  add('energy_used_wh', 'Energy used', (v) => `${num(v, 1)} Wh`)
  const end = s['battery_end_v']
  if (typeof end === 'number') add('battery_start_v', 'Battery, start to end', (v) => `${num(v, 2)} to ${num(end, 2)} V`)
  add('battery_min_v', 'Lowest voltage', (v) => `${num(v, 2)} V`)
  add('battery_end_pct', 'Battery at the end', (v) => `${num(v, 0)}%`, Number(s['battery_end_pct']) < LOW_BATTERY)
  if (s['mah_per_km'] !== undefined) add('mah_per_km', 'Efficiency', (v) => `${num(v, 0)} mAh/km`)
  else add('wh_per_km', 'Efficiency', (v) => `${num(v, 1)} Wh/km`)
  return facts
}
/** Each mode's color on the bar: the autopilot's own way, a return or landing, the pilot's, and what is between. */
export function modeColor(mode: string): string {
  if (/rtl|land|smart|return/i.test(mode)) return '--yl'
  if (/auto|guided|circle|mission|takeoff/i.test(mode)) return '--gn'
  return /^(manual|stabilize|acro|training|sport|flip)$/i.test(mode) ? '--t3' : '--cy'
}
/** "14:48" */
export const clock = (seconds: number): string => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`
/** The time in each mode, in the order they were first flown. */
export function modeTotals(modes: FlightEnded['modes']): FlightEnded['modes'] {
  const total = new Map<string, number>()
  for (const m of modes) total.set(m.mode, (total.get(m.mode) ?? 0) + m.seconds)
  return [...total].map(([mode, seconds]) => ({ mode, seconds }))
}
