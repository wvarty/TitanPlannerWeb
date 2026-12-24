import { dateText } from './fields.ts'
import { derivative, graphNumber, LEAST_STEP, linearFit, movingAverage, onLeastSteps, summarize } from './series-analysis.ts'

/** A reading: when it came, in ms since 1970, and the field's numbers then. */
export interface Sample { time: number; values: readonly number[] }

export const DEFAULT_POINTS = 250, MIN_POINTS = 10, MAX_POINTS = 20000
export const keptPoints = (saved: number): number => Math.min(MAX_POINTS, Math.max(MIN_POINTS, Math.trunc(saved)))
/** TP MAVLinkFieldGraph.cs: how many readings each choice averages over. */
export const smoothChoices = [{ name: 'Off', window: 1 }, { name: 'Light', window: 5 }, { name: 'Medium', window: 15 }, { name: 'Heavy', window: 45 }] as const
export const smoothChoice = (saved: number): number => Math.min(smoothChoices.length - 1, Math.max(0, Math.trunc(saved)))
/** the most elements of an array the statistics list */
export const STATS_ROWS = 4

export interface GraphTools { window: number; bestFit: boolean; derivative: boolean }
type Column = (number | null)[]
export interface GraphLine {
  name: string
  raw: Column
  smooth: Column | undefined
  fit: Column | undefined
  stats: { name: string; value: string }[]
}
export interface Graph { x: number[]; lines: GraphLine[]; min: number; max: number }

const gaps = (y: readonly number[]): Column => y.map((v) => (Number.isFinite(v) ? v : null))
export const lineName = (name: string, line: number, lines: number): string => (lines > 1 ? `${name}[${line}]` : name)

/** What is drawn of the readings, with time in seconds since 1970. TP MAVLinkFieldGraph.Redraw. */
export function makeGraph(name: string, samples: readonly Sample[], tools: GraphTools): Graph {
  const x = samples.map((s) => s.time / 1000)
  // from the first reading, as the sums of the fit want small numbers
  const t = samples.map((s) => (s.time - samples[0]!.time) / 1000)
  const count = samples.reduce((n, s) => Math.max(n, s.values.length), 0)
  let min = Infinity, max = -Infinity
  const lines = Array.from({ length: count }, (_, j): GraphLine => {
    let y = samples.map((s) => s.values[j] ?? NaN)
    if (tools.derivative) y = derivative(t, y)
    const sum = summarize(y)
    if (sum.count) {
      min = Math.min(min, sum.min)
      max = Math.max(max, sum.max)
    }
    const fit = tools.bestFit ? linearFit(t, y) : undefined
    const first = y.findIndex(Number.isFinite), last = y.findLastIndex(Number.isFinite)
    return {
      name: lineName(name, j, count), raw: gaps(y), smooth: tools.window > 1 ? gaps(movingAverage(y, tools.window)) : undefined,
      fit: fit && t.map((s, i) => (i < first || i > last ? null : fit.intercept + fit.slope * s)),
      stats: sum.count === 0 ? [] : [
        { name: 'Last', value: graphNumber(sum.last) }, { name: 'Lowest', value: graphNumber(sum.min) }, { name: 'Highest', value: graphNumber(sum.max) },
        { name: 'Mean', value: graphNumber(sum.mean) }, { name: 'Std dev', value: graphNumber(sum.stdDev) },
        ...(fit ? [{ name: 'Slope', value: `${graphNumber(fit.slope).startsWith('-') ? '' : '+'}${graphNumber(fit.slope)}/s` }] : []),
      ],
    }
  })
  return { x, lines, min, max }
}
export const graphUnits = (units: string, rate: boolean): string => (rate ? (units ? `${units}/s` : 'per second') : units)

/** A little more than the readings' own range, and a range around one value alone. */
export function roomFor(min: number, max: number): [number, number] {
  if (!(min <= max)) return [0, 1]
  const spare = max > min ? (max - min) * 0.05 : Math.max(Math.abs(max) * 0.1, 0.1)
  // no wider than a few of the axis's finest steps: out to them, so that there are labels at all
  return max - min + 2 * spare < 5 * LEAST_STEP ? onLeastSteps(min - spare, max + spare) : [min - spare, max + spare]
}

const timeSteps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]
/** Whole times of day to mark between two times in seconds, 8 at most. `zone`: seconds the clock is ahead of UTC. */
export function timeTicks(from: number, to: number, zone = 0): number[] {
  const step = timeSteps.find((s) => (to - from) / s <= 8) ?? Math.ceil((to - from) / 8 / 3600) * 3600
  const ticks: number[] = []
  for (let t = Math.ceil((from + zone) / step) * step - zone; t <= to; t += step) ticks.push(t)
  return ticks
}
export const clockText = (seconds: number, ms = false): string => dateText(seconds * 1000, false).slice(11, ms ? undefined : 19)

/** Save Data As CSV: the readings as they came. */
export function csvOf(name: string, samples: readonly Sample[]): string {
  const count = samples.reduce((n, s) => Math.max(n, s.values.length), 0)
  const rows = samples.map((s) => [dateText(s.time, false), ...Array.from({ length: count }, (_, j) => (Number.isFinite(s.values[j]) ? String(s.values[j]) : ''))].join(','))
  return `${[['time', ...Array.from({ length: count }, (_, j) => lineName(name, j, count))].join(','), ...rows].join('\r\n')}\r\n`
}
/** "ATTITUDE.roll 2026-12-14 00-55-01.csv" */
export const csvName = (name: string, now: number): string => `${name} ${dateText(now, false).slice(0, 19).replaceAll(':', '-')}.csv`
