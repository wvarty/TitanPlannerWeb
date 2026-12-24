import type { LngLat } from './MapView.tsx'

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
