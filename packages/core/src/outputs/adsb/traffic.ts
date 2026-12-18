/** The aircraft around, from every feed. TP MainV2.cs adsbPlanes, MAVLinkInterface.cs ADSB_VEHICLE. */
import { MAV_COLLISION_THREAT_LEVEL as Threat, ADSB_FLAGS, ADSB_ALTITUDE_TYPE } from '../../mavlink/generated/enums.ts'
import { distanceOf, type LatLng } from '../../mission/geodesy.ts'
import { categoryOf, emitterOf, icao, KEEP_OBSTACLE_SECONDS, KEEP_SECONDS, predict, type Plane, type PlaneSource, type PlaneUpdate } from './plane.ts'

/** What ADSB_VEHICLE has; the message's own fields */
export interface AdsbVehicle {
  ICAO_address: number
  lat: number
  lon: number
  altitude: number
  heading: number
  hor_velocity: number
  ver_velocity: number
  flags: number
  squawk: number
  altitude_type: number
  callsign: string
  emitter_type: number
  tslc: number
}
const OBSTACLE = 255

export class Traffic {
  readonly planes = new Map<string, Plane>()
  /** Callsigns and speeds of those whose position isn't known yet */
  readonly #waiting = new Map<string, { update: PlaneUpdate; time: number }>()
  readonly #threats = new Map<string, { level: Threat; time: number }>()

  apply(update: PlaneUpdate, source: PlaneSource, now: number): void {
    const { id } = update
    const before = this.planes.get(id)
    // the user's own receiver is the quickest, then the vehicle's
    const rank = { receiver: 2, vehicle: 1, api: 0 }
    if (before && rank[before.source] > rank[source] && now - before.time < 10_000) return
    const waiting = this.#waiting.get(id)?.update
    if (!before && (update.lat === undefined || update.lng === undefined)) {
      this.#waiting.set(id, { update: { ...waiting, ...update }, time: now })
      return
    }
    this.#waiting.delete(id)
    const blank: Omit<Plane, 'id' | 'source' | 'time' | 'threat'> = { lat: 0, lng: 0, alt: 0, callsign: '', heading: 0, trackKnown: false, speed: 0, verticalSpeed: 0, squawk: 0, category: '', type: '', onGround: false, positionTime: now }
    this.planes.set(id, { ...blank, ...before, ...waiting, ...update, id, source, time: now, threat: this.#threat(id, now) })
  }

  /** The vehicle's own receiver, or its object avoidance */
  vehicle(m: AdsbVehicle, now: number): void {
    const callsign = m.callsign.replace(/\0.*$/s, '').trim()
    const obstacle = m.emitter_type === OBSTACLE && callsign === 'OA_DB'
    if (m.lat === 0 && m.lon === 0) return
    this.apply({
      id: icao(m.ICAO_address), lat: m.lat / 1e7, lng: m.lon / 1e7, alt: m.altitude / 1000, heading: m.heading / 100, trackKnown: !obstacle && (m.flags & ADSB_FLAGS.VALID_HEADING) !== 0,
      speed: m.hor_velocity / 100, verticalSpeed: m.ver_velocity / 100, callsign, squawk: obstacle ? 0 : m.squawk, category: categoryOf(m.emitter_type),
      // how long ago, in seconds
      positionTime: now - Math.min(m.tslc, 60) * 1000, ...(obstacle ? { obstacle: m.squawk / 100 } : {}),
    }, 'vehicle', now)
  }
  /** COLLISION's word on a plane */
  collision(id: number, level: Threat, now: number): void {
    this.#threats.set(icao(id), { level, time: now })
    const p = this.planes.get(icao(id))
    if (p) p.threat = level
  }
  #threat(id: string, now: number): Threat {
    const t = this.#threats.get(id)
    return t && now - t.time < KEEP_SECONDS * 1000 ? t.level : Threat.NONE
  }

  expire(now: number): void {
    for (const [id, p] of this.planes) {
      if (now - p.time > (p.obstacle === undefined ? KEEP_SECONDS : KEEP_OBSTACLE_SECONDS) * 1000) this.planes.delete(id)
      else p.threat = this.#threat(id, now)
    }
    for (const m of [this.#waiting, this.#threats]) for (const [id, w] of m) if (now - w.time > KEEP_SECONDS * 1000) m.delete(id)
  }
  list(): Plane[] {
    return [...this.planes.values()]
  }

  /** The nearest ones that the vehicle hasn't heard of by itself: at most ten within 10 km. TP tells it one a second, in turn. */
  toVehicle(v: LatLng, now: number): Plane[] {
    return nearest(this.list().filter((p) => p.source !== 'vehicle'), v, now).filter((n) => n.distance < 10_000).slice(0, 10).map((n) => n.plane)
  }
}
export const nearest = (planes: readonly Plane[], to: LatLng, now: number): { plane: Plane; distance: number }[] =>
  planes.filter((p) => p.obstacle === undefined).map((plane) => ({ plane, distance: distanceOf(predict(plane, now), to) })).sort((a, b) => a.distance - b.distance)

/** A plane as the vehicle takes it. TP MainV2.cs 3575. */
export function adsbMessage(p: Plane, now: number): AdsbVehicle {
  const at = predict(p, now)
  const known = p.trackKnown ? ADSB_FLAGS.VALID_HEADING | ADSB_FLAGS.VALID_VELOCITY : 0
  return {
    ICAO_address: Number.parseInt(p.id, 16), lat: Math.round(at.lat * 1e7), lon: Math.round(at.lng * 1e7), altitude: Math.round(at.alt * 1000), heading: Math.round(p.heading * 100) % 36000,
    hor_velocity: Math.min(Math.round(p.speed * 100), 65535), ver_velocity: Math.max(-32768, Math.min(32767, Math.round(p.verticalSpeed * 100))),
    flags: ADSB_FLAGS.VALID_COORDS | ADSB_FLAGS.VALID_ALTITUDE | known | (p.callsign ? ADSB_FLAGS.VALID_CALLSIGN : 0) | (p.squawk ? ADSB_FLAGS.VALID_SQUAWK : 0),
    squawk: p.squawk, altitude_type: ADSB_ALTITUDE_TYPE.GEOMETRIC, callsign: p.callsign.slice(0, 8), emitter_type: emitterOf(p.category), tslc: Math.max(0, Math.min(255, Math.round((now - p.time) / 1000))),
  }
}
