/** What a tuning page shows of the vehicle's parameters, and the changes that wait for Write Params. TP TuningLayout.cs. */
import { MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'
import type { Choice } from '../params/choices.ts'
import type { ParamMeta } from '../params/metadata.ts'
import type { Param } from '../params/param.ts'
import { namesOf, type TuningCard, type TuningPage, type TuningRow } from './pages.ts'

type Params = ReadonlyMap<string, Param>
/** In the parameter's own unit, by name. */
export type Changes = ReadonlyMap<string, number>

// ---- what is shown ----

/** A row with the parameter the vehicle has for it. */
export interface ShownRow {
  row: TuningRow
  /** which of the row's names it is */
  at: number
  param: Param
  /** the parameter is the number shown times this */
  scale: number
}
export interface ShownCard { card: TuningCard; rows: ShownRow[] }

export function shownRow(row: TuningRow, params: Params): ShownRow | undefined {
  for (const [at, n] of row.names.entries()) {
    const [name, scale] = typeof n === 'string' ? [n, 1] as const : n
    const param = params.get(name)
    if (param) return { row, at, param, scale }
  }
  return undefined
}
/** The cards with any parameter the vehicle has, and the rows of those. TP ShowPresent. */
export const shownCards = (page: TuningPage, params: Params): ShownCard[] =>
  page.cards.map((card) => ({ card, rows: card.rows.flatMap((r) => shownRow(r, params) ?? []) })).filter((c) => c.rows.length > 0)

export type RowKind = { kind: 'number' } | { kind: 'tick'; on: number; off: number } | { kind: 'options' | 'bits'; all: readonly Choice[] }
/**
 * A list where the parameter is one of its documented options, ticks where it is a set of bits. A number with a few names
 * in its range, such as an INT8 that may be 0 to 100 with "0:Disabled", stays a number. TP TuningLayout Describe.
 */
export function kindOf({ row, param, at }: ShownRow, meta: ParamMeta | undefined): RowKind {
  const tick = row.tick?.[at]
  if (tick) return { kind: 'tick', on: tick[0], off: tick[1] }
  const bits = meta?.bitmask?.all, options = meta?.values?.all
  const whole = param.type !== MAV_PARAM_TYPE.REAL32
  if (bits?.length && (whole || row.choice)) return { kind: 'bits', all: bits }
  if (options?.length && (row.choice || (whole && options.length > (meta?.range ? meta.range.max - meta.range.min : 0)))) return { kind: 'options', all: options }
  return { kind: 'number' }
}

const trim = (x: number): number => Number(x.toPrecision(7))
/** Decimals a number has as it is written. */
export const decimalsOf = (x: number): number => {
  const [digits = '', e] = `${trim(Math.abs(x))}`.split('e')
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(e ?? 0))
}
export interface Limits { min?: number; max?: number; step: number; decimals: number }
/**
 * Range and step of the number shown. A documented range is the parameter's, so it is divided by the scale too; TP leaves it.
 * The page's step is finer than the documentation's for a gain, and gives way to a documented one of 1 or more.
 */
export function limitsOf({ row, scale }: ShownRow, meta: ParamMeta | undefined): Limits {
  const range = meta?.range && meta.range.min !== meta.range.max ? { min: trim(meta.range.min / scale), max: trim(meta.range.max / scale) }
    : row.min !== undefined && row.max !== undefined ? { min: row.min, max: row.max } : undefined
  const documented = meta?.increment ? trim(meta.increment / scale) : undefined
  const step = documented !== undefined && (documented >= 1 || row.step === undefined) ? documented
    : row.step ?? (range ? 10 ** Math.floor(Math.log10((range.max - range.min) / 100)) : 0.01)
  return { ...range, step, decimals: decimalsOf(step) }
}
const SHORT: Readonly<Record<string, string>> = { deg: '\u00b0', gravities: 'g', cdeg: 'cd', PWM: '\u00b5s' }
/** The unit beside a number. A gain's says nothing to whoever tunes it. */
export function unitOf({ row, scale }: ShownRow, meta: ParamMeta | undefined): string {
  const units = scale === 1 ? meta?.units || row.unit || '' : row.unit ?? ''
  return units.includes('rad') || units === 'd%' ? '' : SHORT[units] ?? units.replace(/^deg\//, '\u00b0/')
}

// ---- changes ----

const same = (a: number | undefined, b: number | undefined): boolean => a !== undefined && b !== undefined && Math.fround(a) === Math.fround(b)
/** What a parameter is to be: the change that waits, or the vehicle's. */
export const valueOf = (name: string, changes: Changes, params: Params): number | undefined => changes.get(name) ?? params.get(name)?.value

const LOCKED = /^(RATE_|STB_|ACRO_|ATC_|Q_A_)/
/** The parameter of the other axis, for one that the pitch and roll lock holds together. TP ConfigArducopter.cs. */
export function lockedTo(name: string): string | undefined {
  if (!LOCKED.test(name)) return undefined
  return name.includes('_RLL_') ? name.replace('_RLL_', '_PIT_') : name.includes('_PIT_') ? name.replace('_PIT_', '_RLL_') : undefined
}
/** Whether the lock starts on: not where the axes differ, nor for a helicopter. */
export function startsLocked(page: TuningPage, params: Params): boolean {
  if (!page.lock) return false
  if (params.has('H_SWASH_TYPE') || params.has('H_SW_TYPE')) return false
  for (const { card, rows } of shownCards(page, params))
    if (card.axis === 'roll')
      for (const { param } of rows) {
        const other = lockedTo(param.name)
        if (other !== undefined && params.has(other) && !same(param.value, params.get(other)!.value)) return false
      }
  return true
}
/** With one changed, and the other axis's with it while they are locked. Back at the vehicle's value it is no change. */
export function withChange(changes: Changes, params: Params, name: string, value: number, locked = false): Changes {
  const next = new Map(changes)
  const other = locked ? lockedTo(name) : undefined
  for (const n of other !== undefined && params.has(other) ? [name, other] : [name])
    if (same(params.get(n)?.value, value)) next.delete(n)
    else next.set(n, value)
  return next
}
/** Without those the vehicle has by now. */
export function stillChanged(changes: Changes, params: Params): Changes {
  const left = [...changes].filter(([n, v]) => params.has(n) && !same(params.get(n)!.value, v))
  return left.length === changes.size ? changes : new Map(left)
}
/**
 * The amounts that are to be more than twice what they are, which TP asks about one by one. By size: TP compares the
 * numbers, which asks of any change below zero, -25 to -24, and of none from 1 to -50.
 */
export const doubled = (changes: Changes, params: Params, isAmount: (name: string) => boolean): string[] =>
  [...changes].filter(([n, v]) => isAmount(n) && Math.abs(Math.fround(v)) > Math.abs(Math.fround(params.get(n)?.value ?? 0)) * 2).map(([n]) => n)

/** What is missing of the group a written enable brings: the vehicle only lists it now. TP ReadBehind. */
export function broughtBy(enable: string, value: number, page: TuningPage, params: Params): string[] {
  if (!enable.endsWith('_ENABLE') || value === 0) return []
  const group = enable.slice(0, -'ENABLE'.length)
  return namesOf(page).filter((n) => n.startsWith(group) && !params.has(n))
}

const count = (n: number, of: string): string => `${n} ${of}${n === 1 ? '' : 's'}`
export interface PageState { reading?: boolean; writing?: number; failed?: number; missing?: number; changes: number; written?: boolean }
/** The line beside the buttons. TP ShowState. */
export function stateLine({ reading, writing = 0, failed = 0, missing = 0, changes, written }: PageState): { text: string; tone: 'plain' | 'changed' | 'wrong' } {
  if (reading) return { text: 'Reading from the vehicle\u2026', tone: 'plain' }
  if (writing > 0) return { text: `Writing ${count(writing, 'parameter')}\u2026`, tone: 'plain' }
  if (failed > 0) return { text: `${count(failed, 'parameter')} not written. Try again.`, tone: 'wrong' }
  if (missing > 0) return { text: `${count(missing, 'parameter')} did not come from the vehicle. Try again.`, tone: 'wrong' }
  if (changes > 0) return { text: `${count(changes, 'change')} to write`, tone: 'changed' }
  return { text: written ? 'Written to the vehicle' : '', tone: 'plain' }
}
