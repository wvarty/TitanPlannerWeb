/** The units a dashboard value can be shown in, and how it is written in one. TP Utilities/DashboardUnits.cs. */
import { formatFixed } from '../mission/dotnet.ts'
import type { DisplayUnits } from '../util/units.ts'

/** What a value measures. 'none': a unit of its own that can't be changed (V, %), or none; 'climb': speed up or down. */
export type Quantity = 'none' | 'distance' | 'altitude' | 'speed' | 'climb' | 'temperature' | 'time' | 'pressure' | 'charge'

export interface DashboardUnit {
  /** what the dashboard keeps it as */
  key: string
  symbol: string
  /** how many of it make one of the base unit (meters, m/s, °C, seconds, hPa, mAh) */
  perBase: number
  decimals: number
  /** what is added after, as for °F */
  offset: number
  /** its symbol, or a word for one that has none */
  name: string
}
const unit = (key: string, symbol: string, perBase: number, decimals: number, offset = 0, name = symbol): DashboardUnit => ({ key, symbol, perBase, decimals, offset, name })
export const fromBase = (u: DashboardUnit, value: number): number => value * u.perBase + u.offset
export const toBase = (u: DashboardUnit, value: number): number => (value - u.offset) / u.perBase

/** What CurrentState multiplies its values by for the units the planner is set to. */
export interface PlannerUnits { distance: number; altitude: number; speed: number }
export const plannerUnits = (u: DisplayUnits): PlannerUnits => ({ distance: u.dist.multiplier, altitude: u.alt.multiplier, speed: u.speed.multiplier })
export function multiplierOf(p: PlannerUnits, q: Quantity): number {
  return q === 'distance' ? p.distance : q === 'altitude' ? p.altitude : q === 'speed' || q === 'climb' ? p.speed : 1
}

/** time as a clock shows it */
export const CLOCK = 'clock'
/** what shows where there is no number */
export const NONE = '--'

const FEET = 3.2808399
const speeds = [
  unit('m/s', 'm/s', 1, 1), unit('km/h', 'km/h', 3.6, 1), unit('mph', 'mph', 3600 / 1609.344, 1), unit('kn', 'kn', 3600 / 1852, 1), unit('ft/s', 'ft/s', FEET, 1),
] as const
const units: Partial<Record<Quantity, readonly DashboardUnit[]>> = {
  distance: [unit('m', 'm', 1, 0), unit('km', 'km', 0.001, 2), unit('ft', 'ft', FEET, 0), unit('mi', 'mi', 1 / 1609.344, 2), unit('nmi', 'nmi', 1 / 1852, 2)],
  altitude: [unit('m', 'm', 1, 1), unit('ft', 'ft', FEET, 0)],
  speed: speeds,
  climb: [speeds[0], unit('ft/min', 'ft/min', FEET * 60, 0), speeds[4], speeds[1], speeds[2], speeds[3]],
  temperature: [unit('C', '°C', 1, 0), unit('F', '°F', 1.8, 0, 32)],
  time: [unit(CLOCK, '', 1, 0, 0, 'Clock'), unit('s', 's', 1, 0, 0, 'Seconds'), unit('min', 'min', 1 / 60, 1, 0, 'Minutes')],
  pressure: [unit('hPa', 'hPa', 1, 1), unit('kPa', 'kPa', 0.1, 2), unit('inHg', 'inHg', 1 / 33.8638866667, 2), unit('psi', 'psi', 1 / 68.9475729318, 2)],
  charge: [unit('mAh', 'mAh', 1, 0), unit('Ah', 'Ah', 0.001, 2)],
}
/** for distances of a long way, in place of the planner's */
const longer: Readonly<Record<string, string>> = { m: 'km', ft: 'mi' }

/** None for a value with a unit of its own. */
export const unitsOf = (q: Quantity): readonly DashboardUnit[] => units[q] ?? []
const followsPlanner = (q: Quantity) => q === 'distance' || q === 'altitude' || q === 'speed' || q === 'climb'

/** The unit where none is chosen: the planner's, its longer one for a long way, or the quantity's first. */
export function defaultUnit(q: Quantity, planner: PlannerUnits, longWay = false): DashboardUnit | undefined {
  const all = unitsOf(q)
  if (all.length === 0 || !followsPlanner(q)) return all[0]
  const multiplier = multiplierOf(planner, q)
  const own = all.find((u) => u.offset === 0 && Math.abs(u.perBase - multiplier) <= multiplier * 1e-4)
  if (!own) return unit('', '', multiplier, all[0]!.decimals)
  const long = longWay ? longer[own.key] : undefined
  return (long && all.find((u) => u.key === long)) || own
}
/** The quantity's unit by its key, or the default for none, or for one it doesn't have. */
export const findUnit = (q: Quantity, key: string, planner: PlannerUnits, longWay = false): DashboardUnit | undefined =>
  (key && unitsOf(q).find((u) => u.key === key)) || defaultUnit(q, planner, longWay)

/** Its thousands parted; "-0" is "0". */
export function numberText(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return NONE
  return formatFixed(value, Math.max(0, Math.min(10, decimals)), 0, true)
}
/** Seconds as a clock shows them, whole ones gone by: 4:05, or 1:04:05 from an hour on. */
export function clockText(seconds: number): string {
  if (!Number.isFinite(seconds)) return NONE
  const whole = Math.floor(Math.abs(seconds)), hours = Math.floor(whole / 3600), minutes = Math.floor(whole / 60) % 60
  const two = (n: number) => String(n).padStart(2, '0')
  const text = hours > 0 ? `${hours}:${two(minutes)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`
  return seconds < 0 && whole > 0 ? `-${text}` : text
}
