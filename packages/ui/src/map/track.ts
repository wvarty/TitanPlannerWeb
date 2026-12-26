import { useSyncExternalStore } from 'react'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { fastRef, readField, readSetting, useVehicles } from '../stores/index.ts'
import type { LngLat } from './MapView.tsx'
import { addPoint } from './track-math.ts'

/**
 * The way each vehicle came while it was armed, kept for as long as the app runs, whichever page is open. TP keeps
 * NUM_tracklength points (200), one each 0.3 s, and its 3D map's trail is of the armed vehicle only (Overlays/TrailOverlay.cs):
 * so is this one, by the maintainer, which keeps the place a vehicle says before it has a fix out of it.
 */
/** `alt`: above home, as the vehicle says it */
export interface TrackPoint extends LngLat { alt: number }
const tracks = new Map<VehicleKey, TrackPoint[]>()
const listeners = new Set<() => void>()
const empty: TrackPoint[] = []
let timer: ReturnType<typeof setInterval> | undefined

function tick(): void {
  const limit = Math.max(2, readSetting('NUM_tracklength', 200))
  let any = false
  for (const key of Object.keys(useVehicles.getState().vehicles)) {
    const f = fastRef(key).current
    // of the armed vehicle only
    if (!f || readField<boolean>('armed', key) !== true) continue
    const next = addPoint<TrackPoint>(tracks.get(key) ?? empty, f, limit, (p) => ({ lat: p.lat, lng: p.lng, alt: p.alt }))
    if (next) {
      tracks.set(key, next)
      any = true
    }
  }
  if (any) for (const l of listeners) l()
}
/** Starts recording. Called once, by the app. */
export function recordTracks(): void {
  timer ??= setInterval(tick, 300)
}
/** Clear Track. */
export function clearTrack(key?: VehicleKey): void {
  if (key === undefined) tracks.clear()
  else tracks.delete(key)
  for (const l of listeners) l()
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
export const useTrack = (key: VehicleKey | undefined): readonly TrackPoint[] =>
  useSyncExternalStore(subscribe, () => (key === undefined ? empty : tracks.get(key) ?? empty))
