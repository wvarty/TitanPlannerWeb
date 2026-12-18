/** The ground's height, kept as it is asked for: the plan's columns, the profile and the drags want it at once, and the tiles come later. */
import { useSyncExternalStore } from 'react'
import type { LatLng } from '@tpn/core/mission/geodesy.ts'
import { services } from '../stores/index.ts'

// about a meter, finer than the terrain data
const keyOf = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`
const MANY = 100_000, AT_ONCE = 2000
/** TP TerrainProfilePanel.cs asks this often for what the service is still downloading. */
export const TRIES = 30

type Lookup = (points: LatLng[]) => Promise<(number | null)[]>
/** `lookup` gives null for a place without data yet. */
export function groundCache(lookup: Lookup, wait = 2000) {
  const heights = new Map<string, number>(), tries = new Map<string, number>(), due = new Map<string, LatLng>()
  const listeners = new Set<() => void>()
  let version = 0, timer: ReturnType<typeof setTimeout> | undefined
  const known = (p: LatLng) => heights.get(keyOf(p))
  const changed = () => {
    version++
    for (const cb of [...listeners]) cb()
  }
  async function fetch(points: readonly LatLng[]): Promise<(number | undefined)[]> {
    const missing = points.filter((p) => known(p) === undefined)
    for (let i = 0; i < missing.length; i += AT_ONCE) {
      const part = missing.slice(i, i + AT_ONCE)
      const found = await lookup(part.map(({ lat, lng }) => ({ lat, lng })))
      if (heights.size > MANY) heights.clear()
      part.forEach((p, j) => {
        const h = found[j]
        if (h !== null && h !== undefined && Number.isFinite(h)) heights.set(keyOf(p), h)
      })
    }
    return points.map(known)
  }
  const run = async () => {
    timer = undefined
    const batch = [...due]
    due.clear()
    try {
      await fetch(batch.map(([, p]) => p))
    } catch (e) {
      console.warn('The terrain was not read', e)
    }
    for (const [key, p] of batch) {
      const n = (tries.get(key) ?? 0) + 1
      tries.set(key, n)
      if (!heights.has(key) && n < TRIES) due.set(key, p)
    }
    if (due.size) timer ??= setTimeout(() => void run(), wait)
    changed()
  }
  return {
    /** What is known of it now; what isn't is asked for, and the listeners hear of it. */
    at(p: LatLng): number | undefined {
      const h = known(p)
      if (h !== undefined || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return h
      const key = keyOf(p)
      if (!due.has(key) && (tries.get(key) ?? 0) < TRIES) {
        if (tries.size > MANY) tries.clear()
        due.set(key, p)
        timer ??= setTimeout(() => void run(), 30)
      }
      return undefined
    },
    /** Whether some of it is still on its way */
    get waiting() { return due.size > 0 || timer !== undefined },
    fetch,
    subscribe(cb: () => void) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    version: () => version,
  }
}
export const ground = groundCache((points) => services.call('elevation.at', { points }))
/** Renders again as more of the ground is known; the number is another each time. */
export const useGround = (): number => useSyncExternalStore(ground.subscribe, ground.version)
