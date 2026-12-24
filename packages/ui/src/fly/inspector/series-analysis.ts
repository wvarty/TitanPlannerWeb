/**
 * TP Utilities/SeriesAnalysis.cs: what a field's graph offers on its readings. Each skips what isn't a real number, which
 * the graph draws as a gap.
 */
type Series = ArrayLike<number>
export interface Summary { count: number; last: number; min: number; max: number; mean: number; stdDev: number }

/** Each reading averaged with the `window` around it, so it has no lag; fewer at the ends. A window of 1 leaves them as they are. */
export function movingAverage(y: Series, window: number): number[] {
  const half = Math.max(0, Math.trunc(window / 2))
  const result: number[] = []
  let sum = 0, real = 0, from = 0, to = 0 // the readings summed, [from, to)
  for (let i = 0; i < y.length; i++) {
    for (const end = Math.min(y.length, i + half + 1); to < end; to++) if (Number.isFinite(y[to])) {
      sum += y[to]!
      real++
    }
    for (const start = Math.max(0, i - half); from < start; from++) if (Number.isFinite(y[from])) {
      sum -= y[from]!
      real--
    }
    result.push(Number.isFinite(y[i]) && real > 0 ? sum / real : NaN)
  }
  return result
}

/** The change per second since the reading before, with `t` in seconds. The first has none, nor one at the same time as another. */
export function derivative(t: Series, y: Series): number[] {
  const result: number[] = []
  let previous = -1
  for (let i = 0; i < y.length; i++) {
    let rate = NaN
    if (Number.isFinite(y[i]) && Number.isFinite(t[i])) {
      const later = previous < 0 || t[i]! > t[previous]!
      if (previous >= 0 && later) rate = (y[i]! - y[previous]!) / (t[i]! - t[previous]!)
      if (later) previous = i
    }
    result.push(rate)
  }
  return result
}

/** The least squares line through the readings. Undefined with fewer than two at different times. */
export function linearFit(t: Series, y: Series): { slope: number; intercept: number } | undefined {
  let sumT = 0, sumY = 0, real = 0
  for (let i = 0; i < y.length; i++) {
    if (!Number.isFinite(t[i]) || !Number.isFinite(y[i])) continue
    sumT += t[i]!
    sumY += y[i]!
    real++
  }
  if (real < 2) return undefined
  // about the means, which keeps the sums small
  const meanT = sumT / real, meanY = sumY / real
  let tt = 0, ty = 0
  for (let i = 0; i < y.length; i++) {
    if (!Number.isFinite(t[i]) || !Number.isFinite(y[i])) continue
    const dt = t[i]! - meanT
    tt += dt * dt
    ty += dt * (y[i]! - meanY)
  }
  if (tt <= 0) return undefined
  const slope = ty / tt
  return { slope, intercept: meanY - slope * meanT }
}

/**
 * The range the value axis keeps: the held one while the readings fit in it and use at least half of it, so its ends don't
 * move with every reading; the two together when they go beyond it, but not over twice their own range; else their own.
 */
export function holdRange(heldMin: number, heldMax: number, min: number, max: number): [min: number, max: number] {
  if (!(heldMax > heldMin) || !Number.isFinite(heldMin) || !Number.isFinite(heldMax)) return [min, max]
  const span = max - min
  if (min < heldMin || max > heldMax) {
    const low = Math.min(min, heldMin), high = Math.max(max, heldMax)
    return high - low > 2 * span ? [min, max] : [low, high]
  }
  return span < 0.5 * (heldMax - heldMin) ? [min, max] : [heldMin, heldMax]
}

/** The most decimals a graph shows a value with, and the finest step of its value axis, whose labels then have no more. */
export const DECIMALS = 3
export const LEAST_STEP = 0.001
const STEPS_PER_UNIT = 1000
/**
 * A value axis taken out to the multiples of LEAST_STEP either side, and a step either side of one that both ends come to:
 * readings that differ by a rounding error only, a battery's 12.6 and 12.600000000000001, are in the middle of two steps.
 */
export function onLeastSteps(min: number, max: number): [min: number, max: number] {
  // a hair off a whole step counts as on it: 12.6 is 12599.999999999998 thousandths
  const low = Math.floor(min * STEPS_PER_UNIT + 1e-6), high = Math.ceil(max * STEPS_PER_UNIT - 1e-6)
  return high <= low ? [(low - 1) / STEPS_PER_UNIT, (low + 1) / STEPS_PER_UNIT] : [low / STEPS_PER_UNIT, high / STEPS_PER_UNIT]
}
/** A value as a graph shows it, without trailing zeros, and 0 for one that rounds to it, not -0. */
export function graphNumber(value: number): string {
  // no decimals are kept of one that large
  if (!(Math.abs(value) < 1e12)) return String(value)
  const shown = (Math.sign(value) * Math.round(Math.abs(value) * STEPS_PER_UNIT)) / STEPS_PER_UNIT
  return String(shown === 0 ? 0 : shown)
}
/** What the value axis may step by: a quarter of a unit has two decimals, of a hundredth four. */
export const valueSteps: number[] = [0.001, 0.002, 0.005, ...Array.from({ length: 22 }, (_, i) => [1, 2, 2.5, 5].map((n) => Number(`${n}e${i - 2}`))).flat()]

/** The standard deviation is the sample one, n - 1. */
export function summarize(y: Series): Summary {
  const s: Summary = { count: 0, last: NaN, min: NaN, max: NaN, mean: NaN, stdDev: 0 }
  let mean = 0, squares = 0 // Welford's running mean and variance
  for (let i = 0; i < y.length; i++) {
    const value = y[i]!
    if (!Number.isFinite(value)) continue
    s.count++
    s.min = s.count === 1 ? value : Math.min(s.min, value)
    s.max = s.count === 1 ? value : Math.max(s.max, value)
    const delta = value - mean
    mean += delta / s.count
    squares += delta * (value - mean)
    s.last = value
  }
  if (s.count > 0) s.mean = mean
  if (s.count > 1) s.stdDev = Math.sqrt(squares / (s.count - 1))
  return s
}
