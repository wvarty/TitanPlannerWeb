/** How a parameter reads in the table and beside it. */
import { nameOfValue, isBitSet } from '@tgcs/core/params/choices.ts'
import { choicesOf, type ParamMeta } from '@tgcs/core/params/metadata.ts'

/** "10 500" of the documentation as "10 to 500"; anything else as it is written. */
export const rangeOf = (meta: ParamMeta | undefined): string => (meta?.range ? `${meta.range.min} to ${meta.range.max}` : meta?.rangeText ?? '')

/** The Options column: what the value stands for, over what it can be. */
export function optionsOf(meta: ParamMeta | undefined, value: number): { now: string; all: string } {
  const choices = choicesOf(meta)
  if (!choices) return { now: '', all: rangeOf(meta) }
  const now = nameOfValue(choices, value) ?? ''
  if (choices.areBits) return { now, all: `Bitmask, ${choices.all.filter((c) => isBitSet(value, c.value)).length} of ${choices.all.length} set` }
  return { now, all: choices.all.map((c) => `${c.value} ${c.name}`).join(', ') }
}
/** A text with its web addresses apart: every second part is one. */
export const withLinks = (text: string): string[] => text.split(/(https?:\/\/[^\s<>()]*[^\s<>().,;:])/)

/** Names for what was typed so far, as TP's search box suggests them: those that start with it. */
export function suggestNames(names: Iterable<string>, typed: string, most = 50): string[] {
  const start = typed.trim().toUpperCase()
  if (start === '') return []
  const found = [...names].filter((n) => n.toUpperCase().startsWith(start)).sort()
  return found.length === 1 && found[0]!.toUpperCase() === start ? [] : found.slice(0, most)
}
