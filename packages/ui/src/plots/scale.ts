/** The arithmetic of a plot's view: what zooming and panning make of it, and columns that share one x. */
import uPlot from 'uplot'

export type Range = readonly [from: number, to: number]
export type Column = readonly (number | null | undefined)[]

/** A little more than the values' own range, and some around one value alone. */
export function fitRange(min: number | null | undefined, max: number | null | undefined): Range {
  if (min == null || max == null || !(min <= max) || !Number.isFinite(min) || !Number.isFinite(max)) return [0, 1]
  const spare = max > min ? (max - min) * 0.05 : Math.max(Math.abs(max) * 0.1, 0.1)
  return [min - spare, max + spare]
}
/** The first and last x. One alone has a second around it. */
export function extent(x: Column): Range {
  const from = x[0], to = x.at(-1)
  if (from == null || to == null) return [0, 1]
  return from < to ? [from, to] : [from - 0.5, from + 0.5]
}
/** Kept within all there is; undefined when it would show all of it. */
export function clampView([from, to]: Range, [first, last]: Range): Range | undefined {
  const all = last - first, width = to - from
  if (!(width > 0) || width >= all) return undefined
  if (from < first) return [first, first + width]
  return to > last ? [last - width, last] : [from, to]
}
/** Closer by `factor` (over 1), with what is at `at` staying where it is. Not closer than numbers of this size can tell apart. */
export function zoomAt([from, to]: Range, at: number, factor: number, all: Range): Range | undefined {
  const least = Math.max((all[1] - all[0]) * 1e-7, Math.max(Math.abs(from), Math.abs(to)) * 1e-12)
  const width = Math.max(least, (to - from) / factor), share = (at - from) / (to - from)
  return clampView([at - share * width, at + (1 - share) * width], all)
}
export const pan = ([from, to]: Range, by: number, all: Range): Range | undefined => clampView([from + by, to + by], all)

/** Series with x values of their own as columns of one plot. Where another has a reading and this one none, its line goes on. */
export function joinColumns(series: readonly { x: readonly number[]; y: Column }[]): Column[] {
  if (!series.length) return [[]]
  return uPlot.join(series.map((s) => [s.x, s.y] as unknown as uPlot.AlignedData)) as unknown as Column[]
}
/** The reading at or nearest to a place in the column, at most `within` of x away; undefined in a gap. */
export function readingAt(x: Column, y: Column, index: number, within = Infinity): number | undefined {
  const at = x[index]
  if (at == null) return undefined
  if (y[index] !== undefined) return y[index] ?? undefined
  let best: number | undefined, away = within
  for (const step of [-1, 1]) for (let i = index + step; i >= 0 && i < x.length; i += step) {
    const d = Math.abs(x[i]! - at)
    if (d > away) break
    const value = y[i]
    if (value === undefined) continue
    if (value !== null) {
      best = value
      away = d
    }
    break
  }
  return best
}
/** The colors of lines in their order, as the mocks have them. */
export const plotColors = ['--cy', '--mg', '--gn', '--yl', '--vi', '--t1', '--rd'] as const
export const plotColor = (i: number): string => plotColors[i % plotColors.length]!
/** Past the last color, the same ones dashed. */
export const plotDash = (i: number): number[] | undefined => [undefined, [8, 4], [2, 3]][Math.floor(i / plotColors.length) % 3]
