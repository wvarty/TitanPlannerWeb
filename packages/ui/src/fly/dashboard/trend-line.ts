/** A tile's trend: what it showed over the last minute. TP Controls/DashboardData.cs and Dashboard.cs DrawTrend. */
export const TREND_MS = 60_000, TREND_STEP_MS = 250
export interface TrendPoint { at: number; value: number }

/** Adds a reading, and takes out those of more than a minute ago. */
export function addToTrend(points: TrendPoint[], value: number, at: number): void {
  if (Number.isFinite(value)) points.push({ at, value })
  const first = points.findIndex((p) => p.at >= at - TREND_MS)
  points.splice(0, first < 0 ? points.length : first)
}
/**
 * As an SVG polyline's points in 100 by 100, now at the right; '' for less than two. A change of a few of the last figures shown
 * isn't drawn from the top to the bottom: the least span is ten of them.
 */
export function trendPoints(points: readonly TrendPoint[], now: number, decimals: number): string {
  if (points.length < 2) return ''
  let low = Infinity, high = -Infinity
  for (const { value } of points) {
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  const least = 10 ** (1 - decimals)
  if (high - low < least) {
    const middle = (low + high) / 2
    low = middle - least / 2
    high = middle + least / 2
  }
  return points.map((p) => `${(100 - ((now - p.at) / TREND_MS) * 100).toFixed(2)},${(96 - ((p.value - low) / (high - low)) * 92).toFixed(2)}`).join(' ')
}
/** The figures after the point of a format: "0.00" has two. */
export const decimalsOf = (format: string): number => /\.([0#]+)/.exec(format)?.[1]?.length ?? 0
