import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { link } from '../../stores/index.ts'

export interface Reading { time: number; data: Readonly<Record<string, unknown>> }
interface Watch { vehicle: VehicleKey; message: string; users: number; readings: Reading[]; keep: Map<symbol, number> }

/** What a graph can start from: readings kept of every message that is open. TP MAVLinkInspectorControl. */
const HISTORY = 2000
const HZ = 50
const watches = new Map<string, Watch>()
const id = (vehicle: VehicleKey, message: string) => `${vehicle} ${message}`
// each window of the app watches for itself
const me = Math.random().toString(36).slice(2)
const told = new Set<VehicleKey>()
let pending = false, listening = false

function tell(): void {
  pending = false
  const names = new Map<VehicleKey, string[]>([...told].map((v) => [v, []]))
  for (const w of watches.values()) {
    const list = names.get(w.vehicle)
    if (list) list.push(w.message)
    else names.set(w.vehicle, [w.message])
  }
  for (const [vehicle, list] of names) {
    if (list.length) told.add(vehicle)
    else told.delete(vehicle)
    // the vehicle can be gone by now, and its watch with it
    link.call('inspector.watch', { vehicle, names: list, hz: HZ, watcher: `inspector:${me}:${vehicle}` }).catch(() => undefined)
  }
}
function tellSoon(): void {
  if (pending) return
  pending = true
  queueMicrotask(tell)
}
function listen(): void {
  if (listening) return
  listening = true
  link.on('watched', (m) => {
    const w = watches.get(id(m.key, m.name))
    if (!w) return
    const last = w.readings.at(-1)
    // a log that was set back, or a vehicle's clock: what was read before isn't before this
    if (last && m.time < last.time) w.readings.length = 0
    w.readings.push({ time: m.time, data: m.data })
    const keep = Math.max(HISTORY, ...w.keep.values())
    // a tenth at a time, as each shift moves the whole list
    if (w.readings.length > keep * 1.1) w.readings.splice(0, w.readings.length - keep)
  })
  link.onAttach((restarted) => restarted && tellSoon())
  window.addEventListener('pagehide', () => {
    watches.clear()
    tell()
  })
}
/** Has a message's readings kept until the returned function is called. `keep`: at least so many of them. */
export function watch(vehicle: VehicleKey, message: string, keep = 0): () => void {
  listen()
  const k = id(vehicle, message)
  let w = watches.get(k)
  if (!w) {
    watches.set(k, (w = { vehicle, message, users: 0, readings: [], keep: new Map() }))
    tellSoon()
  }
  const user = Symbol(k)
  const mine = w
  mine.users++
  mine.keep.set(user, keep)
  return () => {
    if (!mine.keep.delete(user) || --mine.users > 0) return
    watches.delete(k)
    tellSoon()
  }
}
const none: readonly Reading[] = []
export const readings = (vehicle: VehicleKey, message: string): readonly Reading[] => watches.get(id(vehicle, message))?.readings ?? none
