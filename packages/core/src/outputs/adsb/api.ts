/** ADSBExchange-style web services: adsb.fi, adsb.lol and their like. TP ExtLibs/Utilities/adsb.cs. */
import { icao, type PlaneUpdate } from './plane.ts'

export const DEFAULT_SERVER = 'https://opendata.adsb.fi'
export const DEFAULT_PORT = 30003
/** adsb.lol turns away a client that doesn't say what it is */
export const USER_AGENT = 'TitanPlannerNext'
const KNOTS = 0.51444, FEET = 1 / 3.28, FEET_A_MINUTE = 0.01 / 1.968

/** The server that was saved, with the default of earlier versions replaced by today's. Nothing saved is none. */
export const migrateServer = (saved: string | null | undefined): string | null =>
  saved == null ? null : /^https:\/\/api\.adsb\.lol\/*$/i.test(saved.trim()) ? DEFAULT_SERVER : saved

export const isApi = (server: string): boolean => /^https?:\/\//i.test(server)

/** What to ask for, and how many ms apart the service allows: adsb.fi one a second, the others about one in three. */
export function apiFor(server: string, lat: number, lng: number, nauticalMiles: number): { url: string; delay: number } {
  const s = server.trim().replace(/\/+$/, '')
  const at = [lat.toFixed(6), lng.toFixed(6)].map(Number) as [number, number]
  if (/adsb\.fi/i.test(s)) return { url: `${s}${/\/api$/i.test(s) ? '' : '/api'}/v3/lat/${at[0]}/lon/${at[1]}/dist/${nauticalMiles}`, delay: 1100 }
  return { url: `${s}/v2/point/${at[0]}/${at[1]}/${nauticalMiles}`, delay: 3000 }
}

/** How long to wait after an answer: longer each time it fails, and as long as it asks when it says there were too many. */
export function nextDelay(base: number, current: number, status: number, retryAfter?: string | null): number {
  if (status === 200) return base
  const longer = Math.min(current * 2, 10_000)
  const asked = status === 429 && retryAfter ? Number(retryAfter) * 1000 : 0
  return Number.isFinite(asked) ? Math.max(longer, Math.min(asked, 60_000)) : longer
}
/** Nautical miles around the map's middle: further while there are few to show. */
export const START_RADIUS = 100, MAX_RADIUS = 250
export const nextRadius = (radius: number, planes: number): number => (planes < 10 ? Math.min(radius + 10, MAX_RADIUS) : radius)

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The planes of an answer received at `received`. One without a position or an address is left out. */
export function readApi(body: unknown, received: number): PlaneUpdate[] {
  const { ac, aircraft, now } = (body ?? {}) as Record<string, unknown>
  const list = Array.isArray(ac) ? ac : Array.isArray(aircraft) ? aircraft : []
  // `now` is when the server took its picture, in seconds or ms. A clock that is off must not move the planes.
  const taken = num(now)
  const age = taken === undefined ? 0 : Math.min(Math.max(received - (taken < 1e11 ? taken * 1000 : taken), 0), 5000)
  return list.flatMap((item: unknown) => {
    const p = (item ?? {}) as Record<string, unknown>
    const id = text(p.hex), lat = num(p.lat), lng = num(p.lon)
    if (!id || lat === undefined || lng === undefined) return []
    const track = num(p.track) ?? num(p.true_heading)
    const onGround = p.alt_baro === 'ground'
    return [{
      id: icao(id), lat, lng, alt: onGround ? 0 : (num(p.alt_baro) ?? num(p.alt_geom) ?? 0) * FEET, onGround, heading: track ?? 0, trackKnown: track !== undefined,
      speed: (num(p.gs) ?? 0) * KNOTS, verticalSpeed: (num(p.baro_rate) ?? num(p.geom_rate) ?? 0) * FEET_A_MINUTE, callsign: text(p.flight),
      squawk: /^\d{1,4}$/.test(text(p.squawk)) ? Number(p.squawk) : 0, category: text(p.category), type: text(p.t),
      positionTime: received - (num(p.seen_pos) ?? 0) * 1000 - age,
    }]
  })
}
