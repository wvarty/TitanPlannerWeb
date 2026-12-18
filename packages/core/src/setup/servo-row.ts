/** A servo output as Servo Output has it, in microseconds. TP Controls/ServoRow.cs, ConfigRadioOutput.cs. */
export const LEAST = 500, MOST = 2500
export interface ServoRange { min: number; trim: number; max: number }
export type ServoTest = 'Min' | 'Trim' | 'Max' | 'Sweep'

/** The farthest from trim that both min and max can be. */
export const mostOffset = (trim: number): number => Math.max(0, Math.min(trim - LEAST, MOST - trim))
/** How far min and max are from trim, if that is the same for both and they can be set so here. */
export function findOffset({ min, trim, max }: ServoRange): number | undefined {
  const offset = trim - min
  return offset >= 0 && offset <= mostOffset(trim) && max - trim === offset ? offset : undefined
}
/** Min and max this far from trim, or as far as both can be. */
export function spread(trim: number, offset: number): ServoRange {
  const o = Math.max(0, Math.min(mostOffset(trim), offset))
  return { min: trim - o, trim, max: trim + o }
}
/** The range it has, centered on trim. */
export const center = ({ min, trim, max }: ServoRange): ServoRange => spread(trim, Math.trunc(Math.abs(max - min) / 2))

/** Outputs that run a motor or rotor: these are tested on Motor Setup, not here. */
export const isMotorFunction = (f: number): boolean =>
  // throttle, left, right, boost; heli rotor and tail rotor speed; motors 1 to 8, 9 to 12, 13 to 32
  [70, 73, 74, 81, 31, 32].includes(f) || (f >= 33 && f <= 40) || (f >= 82 && f <= 85) || (f >= 160 && f <= 179)

/** ms */
export const HOLD = 3000, SWEEP = 4000
/** Where a test has the output over time: [ms, pulse], straight in between. A sweep goes once from trim to max, to min and back. */
export function testPath(r: ServoRange, test: ServoTest): [number, number][] {
  const hold = (v: number): [number, number][] => [[0, v], [HOLD, v]]
  if (test !== 'Sweep') return hold(test === 'Min' ? r.min : test === 'Max' ? r.max : r.trim)
  const span = Math.max(1, Math.abs(r.max - r.min))
  const up = Math.min(1, Math.abs(r.max - r.trim) / span) * (SWEEP / 2)
  return [[0, r.trim], [Math.round(up), r.max], [Math.round(up + SWEEP / 2), r.min], [SWEEP, r.trim]]
}
/** where a path is at a time; undefined once it has ended */
export function pathAt(path: readonly (readonly [number, number])[], ms: number): number | undefined {
  const i = path.findIndex(([t]) => t > ms)
  if (i < 0) return undefined
  const [t1, v1] = path[i]!, [t0, v0] = path[i - 1] ?? path[i]!
  return Math.round(t1 === t0 ? v1 : v0 + ((v1 - v0) * (ms - t0)) / (t1 - t0))
}
