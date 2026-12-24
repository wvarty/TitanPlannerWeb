/** What a parameter's numbers stand for, by its documentation. TP Utilities/ParamChoices.cs. */
import { MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'

export interface Choice {
  readonly value: number
  readonly name: string
}
/** Options, of which a parameter's value is one, or bits, of which it has some set: `value` is the bit's number then. */
export interface ParamChoices {
  readonly all: readonly Choice[]
  readonly areBits: boolean
}
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
/** Those listed as the documentation has them, "0:Disabled,1:Enabled"; undefined for none. */
export function parseChoices(listed: string | undefined, areBits: boolean): ParamChoices | undefined {
  const all = (listed ?? '').split(',').flatMap((one) => {
    const colon = one.indexOf(':')
    const number = (colon < 0 ? one : one.slice(0, colon)).trim()
    return NUMBER.test(number) ? [{ value: Number(number), name: one.slice(colon + 1).trim() }] : []
  })
  return all.length > 0 ? { all, areBits } : undefined
}
/** The number a choice is shown by: an option's value, or what a bit adds to it (1, 2, 4), so that those ticked add up to the value. TP ParamChoices.NumberText. */
export const numberText = (c: ParamChoices, value: number): string => `${c.areBits && Number.isInteger(value) && value >= 0 && value < 64 ? 1n << BigInt(value) : value}`
/** All of them on a line. */
export const listChoices = (c: ParamChoices): string => c.all.map((a) => `${numberText(c, a.value)}: ${a.name}`).join(', ')
/** The option a value is, or the bits set in it; undefined for a value that is none of the options. */
export function nameOfValue(c: ParamChoices, value: number): string | undefined {
  if (!c.areBits) return (c.all.find((a) => a.value === value) ?? c.all.find((a) => Math.fround(a.value) === value))?.name
  return c.all.filter((a) => isBitSet(value, a.value)).map((a) => a.name).join(', ') || 'None'
}
/** The option that is shown for a value: a REAL32 holds 0.1 as 0.10000000149, and 29 as 28.999999 on some vehicles, which is no 28. */
export const optionOf = (options: readonly { readonly value: number }[], value: number): number =>
  options.some((o) => o.value === value) ? value : options.find((o) => Math.fround(o.value) === value)?.value ?? Math.round(value)

const bitsOf = (value: number): bigint => (Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n)
export const isBitSet = (value: number, bit: number): boolean => ((bitsOf(value) >> BigInt(bit)) & 1n) === 1n
/** A value with one of its bits turned over, as a parameter of the type holds it: an INT8's 255 is -1. */
export function toggleBit(value: number, bit: number, type: number): number {
  const bits = bitsOf(value) ^ (1n << BigInt(bit))
  const size = type === MAV_PARAM_TYPE.INT8 ? 8 : type === MAV_PARAM_TYPE.INT16 ? 16 : type === MAV_PARAM_TYPE.INT32 ? 32 : 64
  return Number(BigInt.asIntN(size, bits))
}
