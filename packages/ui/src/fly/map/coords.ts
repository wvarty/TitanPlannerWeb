import { toMgrs, toUtm } from '@tgcs/core/mission/geodesy.ts'
import type { LngLat } from '../../map/MapView.tsx'

/** TP Coords.CoordsSystems */
export const COORD_SYSTEMS = ['GEO', 'UTM', 'MGRS'] as const
export type CoordSystem = (typeof COORD_SYSTEMS)[number]
export const coordSystem = (text: string): CoordSystem => COORD_SYSTEMS.find((s) => s === text) ?? 'GEO'
export const nextSystem = (s: CoordSystem): CoordSystem => COORD_SYSTEMS[(COORD_SYSTEMS.indexOf(s) + 1) % COORD_SYSTEMS.length]!

/** TP Coords.Text: a position in a system; undefined where the system doesn't reach. */
export function coordText(p: LngLat, system: CoordSystem): string | undefined {
  if (system === 'GEO') return `${p.lat.toFixed(7)}  ${p.lng.toFixed(7)}`
  if (p.lat > 84 || p.lat < -80 || p.lng >= 180 || p.lng <= -180) return undefined
  const mgrs = toMgrs(p)
  if (system === 'MGRS' || !mgrs) return mgrs || undefined
  const [, zone = '', band = ''] = /^(\d+)([A-Z])/.exec(mgrs) ?? []
  const { x, y } = toUtm(p, Number(zone))
  return `${zone}${band} ${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`
}
/** What Copy Location copies: TP's LocationText. */
export const copyText = (p: LngLat, system: CoordSystem): string =>
  (system === 'GEO' ? `${p.lat.toFixed(7)}, ${p.lng.toFixed(7)}` : coordText(p, system) ?? '')

/** "lat;long" or "lat;long;alt", as TP's two coordinate boxes take it; undefined for anything else. */
export function parseCoords(text: string): { lat: number; lng: number; alt?: number } | undefined {
  const parts = text.split(';').map((s) => s.trim())
  if ((parts.length !== 2 && parts.length !== 3) || parts.some((s) => s === '' || !Number.isFinite(Number(s)))) return undefined
  const [lat, lng, alt] = parts.map(Number) as [number, number, number | undefined]
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined
  return alt === undefined ? { lat, lng } : { lat, lng, alt }
}
