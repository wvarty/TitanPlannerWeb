/** Where a vehicle at one height can be seen from the antenna at home, over the terrain. TP ExtLibs/Utilities/SightGen.cs */
import { distance, newpos } from '../mission/geodesy.ts'

export interface Sight {
  home: { lat: number; lng: number; alt: number }
  /** above sea level, m; 0 is not known, and then it is taken as just high enough to be seen from home */
  altitude: number
  /** of the antenna above the ground, m */
  antenna: number
  range: number
  /** what the line of sight must pass the ground by, m */
  clearance: number
  /** degrees between the directions looked in */
  step: number
}
export interface Coverage { outline: { lat: number; lng: number }[]; /** terrain was missing, so the outline may grow */ missing: boolean }
/** Ground height; null when it isn't known. */
export type Ground = (lat: number, lng: number) => Promise<number | null>

/** Every this many meters the ground is compared with the line of sight. */
const SAMPLE = 10

export async function coverage(s: Sight, ground: Ground, signal?: AbortSignal): Promise<Coverage> {
  const { home } = s
  const at = await ground(home.lat, home.lng)
  if (at === null) return { outline: [], missing: true }
  let altitude = s.altitude || home.alt + Math.max(s.antenna, s.clearance) + 0.1
  // terrain and the vehicle's own altitude rarely agree; home is where both are known
  altitude += at - home.alt
  const eye = at + s.antenna
  const target = altitude - s.clearance
  let missing = false
  const outline: { lat: number; lng: number }[] = []
  // counted, so that a step of 0.1 doesn't drift
  for (let i = 0; i * s.step < 360 - 1e-9; i++) {
    if (signal?.aborted) break
    const end = newpos(home, i * s.step, s.range)
    const length = distance(home, end)
    const points = Math.trunc(length / SAMPLE) + 1
    let horizon = -Infinity
    let seen = { lat: home.lat, lng: home.lng }
    for (let a = 1; a <= points; a++) {
      const lat = home.lat + ((end.lat - home.lat) * a) / points
      const lng = home.lng + ((end.lng - home.lng) * a) / points
      const d = (length * a) / points
      const alt = await ground(lat, lng)
      if (alt === null) {
        missing = true
        break
      }
      if (alt >= target || (target - eye) / d < horizon) break
      horizon = Math.max(horizon, (alt - eye) / d)
      seen = { lat, lng }
    }
    const last = outline.at(-1)
    if (last?.lat !== seen.lat || last.lng !== seen.lng) outline.push(seen)
  }
  if (outline.length > 1) outline.push(outline[0]!)
  return { outline, missing }
}
