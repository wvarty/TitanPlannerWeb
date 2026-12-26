/** Sending a stacked orbit, one aircraft at a time. TP Controls/SwarmControl.cs. Nothing here is sent twice by itself. */
import type { VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import { plainFrame } from '@tgcs/core/mission/items.ts'
import { retryConflicts, sendOrder, type OrbitAircraft, type OrbitPlan, type OrbitSlot } from '@tgcs/core/mission/stacked-orbit.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'

export interface Plane extends OrbitAircraft { key: VehicleKey }
/** What the sender asks of the app. */
export interface Orbiter {
  /** Why nothing can be sent to it, or undefined */
  blocked(key: VehicleKey): string | undefined
  mode(key: VehicleKey): string
  /** Throws, or says what else than accepted came back */
  setMode(key: VehicleKey, mode: string): Promise<string | undefined>
  guided(key: VehicleKey, to: LatLng & { alt: number; frame: number }): Promise<void>
  wait(ms: number): Promise<void>
}
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** One aircraft: into Guided if it isn't, then its slot. `ok` when it took it. */
async function sendSlot(io: Orbiter, slot: OrbitSlot<Plane>, center: LatLng, frame: number): Promise<{ ok: boolean; text: string }> {
  const { key } = slot.aircraft
  const why = io.blocked(key)
  if (why) return { ok: false, text: why }
  let changed = false
  if (io.mode(key).toUpperCase() !== 'GUIDED') {
    try {
      const refused = await io.setMode(key, 'GUIDED')
      if (refused) return { ok: false, text: `GUIDED ${refused}` }
    } catch (e) {
      return { ok: false, text: `GUIDED rejected (${messageOf(e)})` }
    }
    for (let i = 0; i < 30 && io.mode(key).toUpperCase() !== 'GUIDED'; i++) await io.wait(100)
    if (io.mode(key).toUpperCase() !== 'GUIDED') return { ok: false, text: 'GUIDED not confirmed' }
    changed = true
  }
  try {
    await io.guided(key, { lat: center.lat, lng: center.lng, alt: slot.target, frame })
    return { ok: true, text: 'Accepted' }
  } catch (e) {
    return { ok: false, text: `${messageOf(e)}${changed ? ', holding in GUIDED' : ''}` }
  }
}
/**
 * The slots in the order that keeps the aircraft apart, stopping at the first that doesn't take its own: the rest would
 * pass its level. Those named in `done` have theirs already.
 */
export async function sendStack(io: Orbiter, plan: OrbitPlan<Plane>, center: LatLng, done: ReadonlySet<VehicleKey>, status: (key: VehicleKey, text: string, ok?: boolean) => void, cancelled: () => boolean): Promise<void> {
  const slots = sendOrder(plan).filter((s) => !done.has(s.aircraft.key))
  for (const [i, slot] of slots.entries()) {
    if (cancelled()) {
      for (const s of slots.slice(i)) status(s.aircraft.key, 'Not sent')
      return
    }
    status(slot.aircraft.key, 'Sending...')
    const r = await sendSlot(io, slot, center, plan.frame)
    status(slot.aircraft.key, r.text, r.ok)
    if (!r.ok) {
      for (const s of slots.slice(i + 1)) status(s.aircraft.key, 'Not sent')
      return
    }
  }
}
/** Why the rest of a stack can't have its slots any more: aircraft have moved since. */
export function retryBlocked(plan: OrbitPlan<Plane>, now: (key: VehicleKey) => number, done: ReadonlySet<VehicleKey>, alt: (meters: number) => string): string[] {
  const left = plan.slots.filter((s) => !done.has(s.aircraft.key))
  const taken = plan.slots.filter((s) => done.has(s.aircraft.key))
  return retryConflicts(left.map((s) => ({ name: s.aircraft.name, now: now(s.aircraft.key), target: s.targetAmsl })), taken.map((s) => ({ name: s.aircraft.name, level: s.targetAmsl })), plan.separation, alt)
}
export const frameText = (frame: number): string => (plainFrame(frame) === 0 ? 'above sea level' : plainFrame(frame) === 10 ? 'above the terrain' : 'above each aircraft’s home')
/** The question before anything is sent. */
export function confirmText(plan: OrbitPlan<Plane>, center: LatLng, now: (p: Plane) => string, alt: (meters: number) => string): string {
  const n = plan.slots.length
  return [
    `Send ${n} aircraft to orbit ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}?`, '', `Altitudes are ${frameText(plan.frame)}, ${alt(plan.separation)} apart.`, '',
    ...[...plan.slots].reverse().map((s) => `Aircraft ${s.aircraft.name}: ${alt(s.target)} (now ${now(s.aircraft)})`),
    ...(plan.warnings.length ? ['', ...plan.warnings] : []),
  ].join('\n')
}
/** The radius it circles at in Guided, in meters. ArduPlane Parameters.cpp WP_LOITER_RAD, 4.7's LOITER_RADIUS; LOITER_RAD before 3. */
export function orbitRadius(param: (name: string) => number | undefined): number | undefined {
  for (const name of ['LOITER_RADIUS', 'WP_LOITER_RAD', 'LOITER_RAD']) {
    const v = Math.abs(param(name) ?? 0)
    if (v > 0) return v
  }
  return undefined
}
/** Only ArduPlane circles a Guided point. */
export const canStack = (v: VehicleInfo): boolean => v.firmware === 'ArduPlane' && v.compid === 1 && !v.canNode
