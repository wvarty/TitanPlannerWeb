/** The compasses and their order. TP ConfigHWCompass2.cs. */
import { addressOf, busOf, typeOf } from './device-id.ts'
import type { ParamValues, Write } from './types.ts'

/** How many the vehicle uses. */
export const USED = 3
export const orderName = (place: number): string => `COMPASS_PRIO${place + 1}_ID`
export interface Compass {
  id: number
  name: string
  connection: string
  /** in the order, but not found by the vehicle */
  missing: boolean
  external?: boolean | undefined
  calibrated?: boolean | undefined
  orient?: string | undefined
}
/** What the vehicle has of the compass it started in a place with: the older name, where the first has no number, or the newer one. */
export function placeName(p: ParamValues, place: number, what: string, axis = ''): string | undefined {
  const older = what === 'EXTERN' && place === 0 ? 'COMPASS_EXTERNAL' : `COMPASS_${what}${place === 0 ? '' : place + 1}${axis}`
  return [older, `COMPASS${place + 1}_${what}${axis}`].find((n) => p.has(n))
}
export const placeNames = (p: ParamValues, what: string, axis = ''): string[] => [0, 1, 2].flatMap((i) => placeName(p, i, what, axis) ?? [])
export const useName = (p: ParamValues, place: number): string | undefined => [`COMPASS_USE${place === 0 ? '' : place + 1}`, `COMPASS${place + 1}_USE`].find((n) => p.has(n))

function describe(p: ParamValues, id: number, missing: boolean): Compass {
  const place = [0, 1, 2].find((i) => p.get(placeName(p, i, 'DEV_ID') ?? '')?.value === id)
  const of = (what: string, axis = '') => p.get((place !== undefined && placeName(p, place, what, axis)) || '')?.value
  const type = typeOf('COMPASS_DEV_ID', id), extern = of('EXTERN'), offsets = ['_X', '_Y', '_Z'].map((a) => of('OFS', a))
  return {
    id, missing, name: type === 'DroneCAN sensor 1' ? 'DroneCAN compass' : type.replace('DroneCAN sensor', 'DroneCAN compass'), connection: [busOf(id), addressOf(id)].filter(Boolean).join(', '),
    external: extern === undefined ? undefined : extern > 0, calibrated: offsets.includes(undefined) ? undefined : offsets.some((o) => o !== 0),
    orient: place === undefined ? undefined : placeName(p, place, 'ORIENT'),
  }
}
/** Those of the order first, then the others that were found. */
export function compassesOf(p: ParamValues, names: Iterable<string>): Compass[] {
  const found = [...names].filter((n) => /^COMPASS\d*_DEV_ID\d*$/.test(n)).sort().map((n) => p.get(n)!.value).filter((id) => id !== 0)
  const order = [0, 1, 2].map((i) => p.get(orderName(i))?.value ?? 0).filter((id) => id !== 0)
  return [...order.map((id) => describe(p, id, !found.includes(id))), ...new Set(found.filter((id) => !order.includes(id)))].map((c) => (typeof c === 'number' ? describe(p, c, false) : c))
}
export function moved(ids: readonly number[], place: number, by: number): number[] {
  const next = [...ids]
  next.splice(place + by, 0, ...next.splice(place, 1))
  return next
}
/** A place without a compass is cleared. */
export const orderWrites = (p: ParamValues, ids: readonly number[]): Write[] => [0, 1, 2].filter((i) => p.has(orderName(i))).map((i) => ({ name: orderName(i), value: ids[i] ?? 0 }))
export const stateOf = (c: Compass, place: number): string => c.missing ? 'Missing' : place >= USED ? 'Not used' : c.calibrated === false ? 'Not calibrated' : c.calibrated ? 'Calibrated' : ''
