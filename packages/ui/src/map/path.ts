import type { MissionOverlay } from '@tgcs/core/mission/overlay.ts'
import { SEGMENT, type Segment } from '@tgcs/core/mission/segments.ts'
import type { LngLat } from './MapView.tsx'

/** The leg to a waypoint, as the mission has it: not an alternate's, nor a bookmark's. */
export const legTo = (overlay: Pick<MissionOverlay, 'segments'>, current: number): Segment | undefined => overlay.segments.find((s) => s.end !== undefined && s.end.index + 1 === current && !(s.flags & (SEGMENT.ALTERNATE | SEGMENT.FROM_BOOKMARK)))
/** Where a vehicle that flies to waypoint `current` is going: the end of the leg to it, or the waypoint's own place. None for an item without one. */
export function goingTo(overlay: Pick<MissionOverlay, 'segments' | 'markers'>, current: number): LngLat | undefined {
  if (current <= 0) return undefined
  const end = legTo(overlay, current)?.path.at(-1) ?? overlay.markers.find((m) => m.number === current)
  return end && { lat: end.lat, lng: end.lng }
}

/** A path up to its point nearest to `at`. Flat about there, which a leg is short enough for. */
export function pathTo(path: readonly LngLat[], at: LngLat): LngLat[] {
  const wide = Math.cos((at.lat * Math.PI) / 180)
  let best = { far: Infinity, i: 0, point: path[0] }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!
    const dx = (b.lng - a.lng) * wide, dy = b.lat - a.lat, px = (at.lng - a.lng) * wide, py = at.lat - a.lat
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1))), far = Math.hypot(px - t * dx, py - t * dy)
    if (far < best.far) best = { far, i, point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) } }
  }
  return best.point ? [...path.slice(0, best.i), best.point] : []
}
