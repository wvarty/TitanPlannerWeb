/** A tile's trend: what it showed over the last minute. TP Controls/DashboardData.cs and Dashboard.cs DrawTrend. */
export const TREND_MS = 60_000, TREND_STEP_MS = 250
export interface TrendPoint { at: number; value: number }

/** Adds a reading, and takes out those of more than a minute ago. */
export function addToTrend(points: TrendPoint[], value: number, at: number): void {
  if (Number.isFinite(value)) points.push({ at, value })
  const first = points.findIndex((p) => p.at >= at - TREND_MS)
  points.splice(0, first < 0 ? points.length : first)
}
/** kept off the very edges, for the line's width and the dot */
const EDGE = 3
/** Its points in the room, now at the right; none for less than two. A change of less than `least` isn't drawn from the top to the bottom. */
export function trendPoints(points: readonly TrendPoint[], now: number, room: { width: number; height: number }, least: number): [number, number][] {
  if (points.length < 2 || room.width < 8 || room.height < 6) return []
  let low = Infinity, high = -Infinity
  for (const { value } of points) {
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  if (high - low < least) {
    const middle = (low + high) / 2
    low = middle - least / 2
    high = middle + least / 2
  }
  const wide = room.width - EDGE * 2, tall = room.height - EDGE * 2
  return points.map((p) => [room.width - EDGE - ((now - p.at) / TREND_MS) * wide, EDGE + tall - ((p.value - low) / (high - low)) * tall])
}
/** Ten of the last figure shown, in the base unit. */
export const leastSpan = (decimals: number, perBase = 1): number => Math.max(1e-9, 10 ** (1 - decimals) / (perBase || 1))
