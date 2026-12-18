import type { LngLat } from './MapView.tsx'

/** The track with the new point, or undefined when it adds nothing. */
export function addPoint(track: readonly LngLat[], at: LngLat, limit: number): LngLat[] | undefined {
  if (at.lat === 0 && at.lng === 0) return undefined
  const last = track.at(-1)
  if (last && last.lat === at.lat && last.lng === at.lng) return undefined
  return [...track.slice(Math.max(0, track.length + 1 - limit)), { lat: at.lat, lng: at.lng }]
}
