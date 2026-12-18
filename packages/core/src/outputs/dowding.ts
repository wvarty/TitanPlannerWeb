/**
 * Dowding, a counter-drone service: its contacts on the FLY map, one of them followed by an antenna tracker. TP
 * Plugins/Dowding (DowdingPlugin.cs, DowdingUI.cs) and ExtLibs/WebAPIs/Dowding (Dowding.cs, dowdingswagger.json).
 */
import { distanceOf } from '../mission/geodesy.ts'

/** dowdingswagger.json VehicleTick, the fields TP uses; ts in ms */
export interface Tick {
  id: string
  ts: number
  lat: number
  lon: number
  hae: number
  vendor?: string | undefined
  model?: string | undefined
  serial?: string | undefined
}
/** TP marks a contact by its serial, or the id where it has none. */
export const keyOf = (t: Tick): string => t.serial || t.id

/** TP Dowding.Auth: https, or http and ws where the server is on port 80. */
export const apiUrl = (server: string): string => `${server.endsWith(':80') ? 'http' : 'https'}://${server}/api/1.0`
export const wsUrl = (server: string): string => `${server.endsWith(':80') ? 'ws' : 'wss'}://${server}/ws`
/** TP StartWS: the first message, which says what to send and who asks */
export const subscribe = (token: string): string => JSON.stringify({ event: 'vehicle_ticks', data: { headers: { authorization: `Bearer ${token}` } } })

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : undefined)

/** A VehicleTick as the service sends it, or undefined when it has no place. */
export function tickOf(d: unknown): Tick | undefined {
  if (!d || typeof d !== 'object') return undefined
  const o = d as Record<string, unknown>
  const id = str(o.id), lat = num(o.lat), lon = num(o.lon)
  if (!id || lat === undefined || lon === undefined) return undefined
  return { id, ts: num(o.ts) ?? 0, lat, lon, hae: num(o.hae) ?? 0, vendor: str(o.vendor), model: str(o.model), serial: str(o.serial) }
}
/** TP Dowding.Start: a contact's last place, kept under serial ?? vehicle_id */
export function fromContact(d: unknown): Tick | undefined {
  if (!d || typeof d !== 'object') return undefined
  const o = d as Record<string, unknown>
  return tickOf({ id: o.vehicle_id, ts: o.vehicle_last_ts, lat: o.vehicle_last_lat, lon: o.vehicle_last_lon, hae: o.vehicle_last_hae, serial: o.serial, vendor: o.vendor, model: o.model })
}
/** TP: the 100 most recent of the last 120 s */
export const firstContacts = (list: unknown[]): Tick[] =>
  list.map(fromContact).filter((t): t is Tick => t !== undefined).sort((a, b) => b.ts - a.ts).slice(0, 100)

/** TP Loop: a contact is shown when heard in the last 120 s and within 100 km of the map's middle. */
export const shown = (t: Tick, now: number, center: { lat: number; lng: number }): boolean =>
  t.ts / 1000 > now / 1000 - 120 && distanceOf(center, { lat: t.lat, lng: t.lon }) <= 100_000

/** TP's tooltip of the one followed */
export const tracking = (t: Tick): string => `Tracking\nVendor: ${t.vendor ?? ''}\nModel: ${t.model ?? ''}\nSerial: ${t.serial ?? ''}`

/**
 * What the antenna tracker is told, as TP DowdingPlugin_UpdateOutput: GLOBAL_POSITION_INT, which ArduPilot's AntennaTracker
 * follows (Tracker tracking_update_position). Altitudes in mm: relative to the tracker's home (TP subtracts meters from mm).
 */
export const positionFor = (p: { lat: number; lng: number; alt: number }, home: { alt: number }, bootMs: number) => ({
  time_boot_ms: Math.max(0, Math.trunc(bootMs)) >>> 0,
  lat: Math.trunc(p.lat * 1e7), lon: Math.trunc(p.lng * 1e7),
  alt: Math.trunc(p.alt * 1e3), relative_alt: Math.trunc((p.alt - home.alt) * 1e3),
  vx: 0, vy: 0, vz: 0, hdg: 0,
})

// ---- Cursor on Target in: TP CoTmainloop, ProcessCoTMessage

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag)?.slice(2).find((x) => x !== undefined)
/** One CoT <event> as a contact: uid, type as the model, "CoT" as the vendor; undefined where it is not one. */
export function cotTick(xml: string): Tick | undefined {
  const event = /<event\b[^>]*>/.exec(xml)?.[0], point = /<point\b[^>]*>/.exec(xml)?.[0]
  if (!event || !point) return undefined
  const uid = attr(event, 'uid'), time = Date.parse(attr(event, 'time') ?? '')
  const lat = num(attr(point, 'lat')), lon = num(attr(point, 'lon')), hae = num(attr(point, 'hae'))
  if (!uid || lat === undefined || lon === undefined || hae === undefined || Number.isNaN(time)) return undefined
  // TP: whole seconds, as toUnixTime
  return { id: uid, serial: uid, ts: Math.floor(time / 1000) * 1000, lat, lon, hae, vendor: 'CoT', model: attr(event, 'type') }
}
/** Cuts a stream into `<?xml ... </event>` messages, whichever way they are split into reads. */
export class CotSplitter {
  #text = ''
  push(chunk: string): string[] {
    this.#text += chunk
    const out: string[] = []
    for (;;) {
      const start = this.#text.indexOf('<?xml')
      if (start < 0) {
        // keep what could be the start of the next
        this.#text = this.#text.slice(-4)
        return out
      }
      const end = this.#text.indexOf('</event>', start)
      if (end < 0) {
        this.#text = this.#text.slice(start)
        if (this.#text.length > 1 << 20) this.#text = ''
        return out
      }
      out.push(this.#text.slice(start, end + 8))
      this.#text = this.#text.slice(end + 8)
    }
  }
}
