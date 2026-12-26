import { create } from 'zustand'
import { ADSB_EMITTER_TYPE as E } from '@tgcs/core/mavlink/generated/enums.ts'
import type { TrafficState } from '@tgcs/core/api/traffic.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { categoryName, DEFAULT_SERVER, emitterOf, migrateServer, predict, type Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { link } from '../../stores/index.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'
import { token } from '../../theme/tokens.ts'

/** The aircraft around, as the link host last told: once a second while there are any. */
export const useTraffic = create<TrafficState>(() => ({ on: false, planes: [], status: '', failed: false }))
link.on('traffic', (s) => { useTraffic.setState(s) })
link.onAttach(() => { link.call('traffic.state', {}).then((s) => { useTraffic.setState(s) }, () => {}) })

/** TP's settings of it, as the link host takes them. */
export function trafficConfig(read: (key: string, fallback: string) => string): { on: boolean; server: string; port: number } {
  const port = Number(read('adsbport', '30003'))
  return {
    on: /^true$/i.test(read('enableadsb', 'False')), server: migrateServer(read('adsbserverv2', '') || read('adsbserver', '')) || DEFAULT_SERVER,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 30003,
  }
}

/** TP GMapMarkerADSBPlane: the picture for each kind, and its scale */
export function sprite(category: string): { name: string; scale: number } {
  const pictures: Record<number, [string, number?]> = {
    [E.LIGHT]: ['light'], [E.SMALL]: ['small'], [E.LARGE]: ['large', 1.25], [E.HIGH_VORTEX_LARGE]: ['heavy', 1.5], [E.HEAVY]: ['heavy', 1.5], [E.HIGHLY_MANUV]: ['highly_manuv'],
    [E.ROTOCRAFT]: ['rotocraft'], [E.GLIDER]: ['balloon'], [E.LIGHTER_AIR]: ['balloon'], [E.PARACHUTE]: ['parachute'], [E.ULTRA_LIGHT]: ['balloon'], [E.UAV]: ['uav'],
    [E.EMERGENCY_SURFACE]: ['emergency_surface'], [E.SERVICE_SURFACE]: ['service_surface'], [E.POINT_OBSTACLE]: ['balloon'],
  }
  const [name, scale = 1] = pictures[emitterOf(category)] ?? ['unknown']
  return { name, scale: scale * 0.5 }
}
export const planeColor = (p: Pick<Plane, 'onGround' | 'threat'>): string => (p.onGround ? token('map.traffic.grounded') : p.threat === 2 ? token('map.traffic.danger') : token('map.traffic.plane'))

export interface PlaneFacts { away?: string; above?: string; name: string; kind: string; lines: string[]; risk?: 'Warning' | 'Danger' }
/**
 * What TP's tooltip says of a plane (FlightData.cs, Map3D AdsbOverlay.cs), how far it is and how much higher than the vehicle
 * first, by the maintainer. `own`: from the vehicle; left out where that isn't known.
 */
export function planeFacts(p: Plane, { alt, speed, dist }: DisplayUnits, own?: { away: number; altasl: number }): PlaneFacts {
  const signed = (n: number, digits = 0) => `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`
  return {
    ...(own && {
      away: own.away >= 1000 ? `${Number((own.away / 1000).toFixed(1))} km` : `${(own.away * dist.multiplier).toFixed(0)} ${dist.name}`,
      ...(!p.onGround && { above: `${signed(Math.round((p.alt - own.altasl) * alt.multiplier))} ${alt.name}` }),
    }),
    name: p.callsign || p.id, kind: [p.type, categoryName(p.category)].filter(Boolean).join(' / '),
    lines: [
      `${p.onGround ? 'On ground' : `Alt ${(p.alt * alt.multiplier).toFixed(0)} ${alt.name}`}, ${(p.speed * speed.multiplier).toFixed(0)} ${speed.name}, ${p.trackKnown ? `${p.heading.toFixed(0)}°` : 'heading unknown'}`,
      ...(p.onGround ? [] : [`Climb ${signed(p.verticalSpeed * speed.multiplier, 1)} ${speed.name}`]),
      `Squawk ${String(p.squawk).padStart(4, '0')}, ICAO ${p.id}`,
    ],
    ...(p.threat && { risk: p.threat === 1 ? 'Warning' as const : 'Danger' as const }),
  }
}
/** As a vehicle there sees it now; not from one without a position. */
export function factsFrom(p: Plane, units: DisplayUnits, now: number, own?: { lat: number; lng: number; altasl: number }): PlaneFacts {
  const at = predict(p, now)
  return planeFacts({ ...p, alt: at.alt }, units, own && (own.lat !== 0 || own.lng !== 0) ? { away: distanceOf(own, at), altasl: own.altasl } : undefined)
}
