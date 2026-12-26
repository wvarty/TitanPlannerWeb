/**
 * The ground's height under places, from the elevation service: what the tilted map stands its markers, lines and walls on.
 * Asked for together, kept for as long as the app runs.
 */
import { useMemo, useSyncExternalStore } from 'react'
import { services } from '../stores/index.ts'

interface Place { lat: number; lng: number }
/** null: nothing is known there */
const known = new Map<string, number | null>()
const waiting = new Map<string, Place>()
const heard = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined, version = 0
const name = (p: Place): string => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`

function ask(): void {
  timer = undefined
  const points = [...waiting.entries()]
  waiting.clear()
  services.call('elevation.at', { points: points.map(([, p]) => ({ lat: p.lat, lng: p.lng })) }).then((heights) => {
    points.forEach(([key], i) => known.set(key, heights[i] ?? null))
  }, () => {
    // asked again the next time it is wanted
  }).finally(() => {
    version++
    for (const h of heard) h()
  })
}
/** Meters above sea level; undefined until it is known, and where it isn't. Asks for what it doesn't have. */
export function groundOf(p: Place): number | undefined {
  const key = name(p), have = known.get(key)
  if (have !== undefined) return have ?? undefined
  if (!waiting.has(key)) {
    waiting.set(key, p)
    timer ??= setTimeout(ask, 40)
  }
  return undefined
}
/** `groundOf` for a component, which is drawn again as heights come: another function then, for what is worked out from it. */
export function useGround(): (p: Place) => number | undefined {
  const now = useSyncExternalStore((h) => {
    heard.add(h)
    return () => { heard.delete(h) }
  }, () => version)
  return useMemo(() => (p: Place) => groundOf(p), [now])
}
