import { fieldInfo } from '@tpn/core/state/field-info.ts'
import { DISTANCE_UNITS, SPEED_UNITS, unitMultiplier, unitName, type DisplayUnits } from '@tpn/core/util/units.ts'

/** A unit one tile can be switched to. `multiplier` and `offset` take the value as the state has it. */
export interface TileUnit {
  name: string
  multiplier: number
  offset?: number
  /** a format that would say too much or too little in this unit, and what stands in for it */
  swap?: readonly [from: string, to: string]
}
const MILE = 1609.344, NAUTICAL = 1852
const far = { swap: ['0', '0.00'] } as const
const meters: TileUnit[] = Object.values(DISTANCE_UNITS).map((u) => ({ ...u }))
const distances: TileUnit[] = [...meters, { name: 'km', multiplier: 1 / 1000, ...far }, { name: 'mi', multiplier: 1 / MILE, ...far }, { name: 'nm', multiplier: 1 / NAUTICAL, ...far }]
const speeds: TileUnit[] = Object.values(SPEED_UNITS).map((u) => ({ ...u }))
const families: Readonly<Record<string, readonly TileUnit[]>> = {
  dist: distances,
  alt: meters,
  speed: speeds,
  m: meters,
  // TP's spelling of m/s for the velocities
  ms: [{ name: 'ms', multiplier: 1 }, ...speeds.filter((u) => u.name !== 'm/s')],
  cm: [{ name: 'cm', multiplier: 1 }, { name: 'm', multiplier: 0.01, ...far }, { name: 'in', multiplier: 1 / 2.54 }, { name: 'ft', multiplier: 1 / 30.48, ...far }],
  km: [{ name: 'km', multiplier: 1 }, { name: 'mi', multiplier: 1000 / MILE }, { name: 'nm', multiplier: 1000 / NAUTICAL }],
  'mah/km': [{ name: 'mah/km', multiplier: 1 }, { name: 'mah/mi', multiplier: MILE / 1000 }],
  'Wh/km': [{ name: 'Wh/km', multiplier: 1 }, { name: 'Wh/mi', multiplier: MILE / 1000 }],
  C: [{ name: 'C', multiplier: 1 }, { name: 'F', multiplier: 1.8, offset: 32 }],
}
const climbs: readonly TileUnit[] = [...speeds, { name: 'fpm', multiplier: DISTANCE_UNITS.Feet.multiplier * 60, swap: ['0.00', '0'] }]

const unitOf = (field: string): string => (Object.hasOwn(fieldInfo, field) ? fieldInfo[field]!.unit : '')
/** The units a field can be shown in; none for one that has no other. */
export function unitChoices(field: string): readonly TileUnit[] {
  const unit = unitOf(field)
  if (unit === 'speed' && (field === 'verticalspeed' || field === 'climbrate')) return climbs
  return families[unit] ?? []
}
/** The tile's own unit, or the one the settings give the field. */
export function tileUnit(field: string, own: string, u: DisplayUnits): TileUnit {
  const chosen = own && unitChoices(field).find((c) => c.name === own)
  return chosen || { name: unitName(u, unitOf(field)), multiplier: unitMultiplier(u, unitOf(field)) }
}
