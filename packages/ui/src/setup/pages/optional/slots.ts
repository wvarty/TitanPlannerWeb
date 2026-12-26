/** Outputs, radio channels and relays that are given one use each by their function. TP ConfigMount.cs Slots, Which, Give. */
import type { ParamValues, Write } from '@tgcs/core/setup/types.ts'

export interface Slots { kind: 'Output' | 'Channel' | 'Relay'; names: readonly string[] }
const find = (kind: Slots['kind'], pattern: RegExp) => (names: Iterable<string>): Slots => ({ kind, names: [...names].filter((n) => pattern.test(n)).sort((a, b) => numberOf(a) - numberOf(b)) })
export const numberOf = (name: string): number => Number(/\d+/.exec(name)?.[0] ?? 0)
export const outputsOf = find('Output', /^(SERVO|RC)\d+_FUNCTION$/)
export const channelsOf = find('Channel', /^(RC\d+_OPTION|CH\d+_OPT)$/)
export const relaysOf = find('Relay', /^RELAY\d+_FUNCTION$/)

export const whole = (p: ParamValues, name: string | undefined): number => (name === undefined ? 0 : Math.round(p.get(name)?.value ?? 0))
export const nameOf = (p: ParamValues, ...names: readonly string[]): string | undefined => names.find((n) => p.has(n))
/** The one that has the function, or undefined. */
export const which = (p: ParamValues, s: Slots, what: number): string | undefined => s.names.find((n) => whole(p, n) === what)
export const slotText = (s: Slots, name: string): string => `${s.kind} ${numberOf(name)}`
/** What giving `to` (undefined: none) the function writes: the others that had it lose it, and it is set last. */
export const giveWrites = (p: ParamValues, s: Slots, to: string | undefined, what: number): Write[] => [
  ...s.names.filter((n) => n !== to && whole(p, n) === what).map((name) => ({ name, value: 0 })), ...(to !== undefined && whole(p, to) !== what ? [{ name: to, value: what }] : []),
]
/** A setting of the output that has a function: SERVO9_MIN, or RC9_MIN on an older vehicle. */
export const ofOutput = (p: ParamValues, s: Slots, what: number, ...settings: readonly string[]): string | undefined => {
  const output = which(p, s, what)
  return output && nameOf(p, ...settings.map((x) => output.replace('FUNCTION', x)))
}
