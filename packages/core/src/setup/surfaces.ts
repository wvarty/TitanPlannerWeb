/**
 * Which way each control surface goes: the Control Surfaces check. Directions are those of ArduPilot's guide
 * (https://ardupilot.org/plane/docs/plane-basic-first-flight-checks.html), the functions SERVOn_FUNCTION's.
 */
import type { ParamValues } from './types.ts'

export type Way = 'up' | 'down' | 'right' | 'still'
export type SurfaceKind = 'aileron' | 'elevator' | 'rudder' | 'elevon' | 'vtail' | 'flap' | 'flaperon' | 'spoiler'
export interface Surface { kind: SurfaceKind; side?: 'left' | 'right' | undefined; servo: number; name: string }
export type Motion = 'roll' | 'pitch' | 'yaw' | 'flaps' | 'tilt-roll' | 'tilt-nose'

const functions: Readonly<Record<number, readonly [SurfaceKind, ('left' | 'right')?]>> = {
  2: ['flap'], 3: ['flap'], 4: ['aileron'], 16: ['spoiler', 'left'], 17: ['spoiler', 'right'], 19: ['elevator'], 21: ['rudder'], 24: ['flaperon', 'left'], 25: ['flaperon', 'right'],
  77: ['elevon', 'left'], 78: ['elevon', 'right'], 79: ['vtail', 'left'], 80: ['vtail', 'right'], 86: ['spoiler', 'left'], 87: ['spoiler', 'right'],
}
const nouns: Record<SurfaceKind, string> = { aileron: 'aileron', elevator: 'elevator', rudder: 'rudder', elevon: 'elevon', vtail: 'V-tail surface', flap: 'flap', flaperon: 'flaperon', spoiler: 'spoiler' }
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1)
export function surfacesOf(p: ParamValues): Surface[] {
  return Array.from({ length: 32 }, (_, i) => i + 1).flatMap((servo) => {
    const f = functions[Math.round(p.get(`SERVO${servo}_FUNCTION`)?.value ?? 0)]
    return f ? [{ kind: f[0], side: f[1], servo, name: capital(`${f[1] ? `${f[1]} ` : ''}${nouns[f[0]]}`) }] : []
  })
}
const rolls: SurfaceKind[] = ['aileron', 'elevon', 'flaperon', 'spoiler'], pitches: SurfaceKind[] = ['elevator', 'elevon', 'vtail'], yaws: SurfaceKind[] = ['rudder', 'vtail'], flaps: SurfaceKind[] = ['flap', 'flaperon']
/** Which way a surface of a side goes; for one without a side of its own (an aileron), each side. */
export function wayOf(kind: SurfaceKind, side: 'left' | 'right', motion: Motion): Way {
  const opposite = side === 'left'
  if (motion === 'roll' || motion === 'tilt-roll') {
    if (!rolls.includes(kind)) return 'still'
    const up = (motion === 'roll') !== opposite
    // only the spoiler on the side it turns to opens
    return up ? 'up' : kind === 'spoiler' ? 'still' : 'down'
  }
  if (motion === 'pitch' || motion === 'tilt-nose') return !pitches.includes(kind) ? 'still' : motion === 'pitch' ? 'up' : 'down'
  if (motion === 'yaw') return yaws.includes(kind) ? 'right' : 'still'
  return flaps.includes(kind) ? 'down' : 'still'
}
export interface Check {
  motion: Motion
  /** what to do */
  action: string
  /** what happens then */
  expected: string
  question: string
  surfaces: Surface[]
  /** the mode it is tested in */
  mode: 'MANUAL' | 'FBWA'
  /** a reversed output is put right here; what only the tilt gets wrong is the autopilot's mounting */
  canReverse: boolean
}
const joined = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)!}`)
export function checksOf(surfaces: readonly Surface[]): Check[] {
  const of = (kinds: SurfaceKind[]) => surfaces.filter((s) => kinds.includes(s.kind))
  const nounOf = (list: Surface[]) => [...new Set(list.map((s) => nouns[s.kind]))]
  const make = (motion: Motion, action: string, list: Surface[], expected: string, question: string): Check[] => list.length === 0 ? []
    : [{ motion, action, expected: capital(expected), question, surfaces: list, mode: motion.startsWith('tilt') ? 'FBWA' : 'MANUAL', canReverse: !motion.startsWith('tilt') }]
  const roll = of(rolls), pitch = of(pitches), yaw = of(yaws), flap = of(flaps), r = joined(nounOf(roll)), spoilers = roll.length > 0 && roll.every((s) => s.kind === 'spoiler')
  const many = (list: Surface[]) => new Set(list.map((s) => `${s.kind}${s.side}`)).size > 1, plural = (n: string) => n.replace(/surface$/, 'surfaces').replace(/(?<!surfaces)$/, 's').replace(/ss$/, 's')
  const nounFor = (list: Surface[]) => joined(nounOf(list).map((n) => (n === 'elevator' || n === 'rudder' || !many(list) ? n : plural(n))))
  const p = nounFor(pitch), y = nounFor(yaw), f = joined(nounOf(flap).map(plural)), verb = (n: string) => (/s$|and/.test(n) ? 'Do' : 'Does')
  const ask = (n: string, way: string) => `${verb(n)} the ${n} go ${way}?`
  return [
    ...make('roll', 'Roll stick right', roll, spoilers ? `right ${r} up, left ${r} closed` : `right ${r} up, left ${r} down`, spoilers ? `Does the right ${r} go up and the left stay closed?` : `Does the right ${r} go up and the left go down?`),
    ...make('pitch', 'Pitch stick back', pitch, `${p} up`, ask(p, 'up')),
    ...make('yaw', 'Yaw stick right', yaw, `${y} right`, ask(y, 'to the right')),
    ...make('flaps', 'Lower the flaps', flap, `${f} down`, ask(f, 'down')),
    ...make('tilt-roll', 'Roll the aircraft right', roll, spoilers ? `left ${r} up, right ${r} closed` : `right ${r} down, left ${r} up`, spoilers ? `Does the left ${r} go up and the right stay closed?` : `Does the right ${r} go down and the left go up?`),
    ...make('tilt-nose', 'Lift the nose', pitch, `${p} down`, ask(p, 'down')),
  ]
}
/** How far a stick is from its trim, -1 to 1: right, or back. */
export function stickOf(p: ParamValues, channel: number, pulse: number): number {
  const of = (what: string, without: number) => p.get(`RC${channel}_${what}`)?.value ?? without
  const min = of('MIN', 1100), trim = of('TRIM', 1500), max = of('MAX', 1900)
  const v = pulse >= trim ? (pulse - trim) / Math.max(1, max - trim) : (pulse - trim) / Math.max(1, trim - min)
  const reversed = of('REVERSED', 0) === 1 || of('REV', 1) === -1
  return Math.max(-1, Math.min(1, reversed ? -v : v))
}
