/** Aircraft in the scene. TP Overlays/AdsbOverlay.cs. */
import { categoryName, KEEP_SECONDS, predict, type Plane } from '../outputs/adsb/plane.ts'
import { MAV_COLLISION_THREAT_LEVEL } from '../mavlink/generated/enums.ts'
import { distanceOf, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import type { GroundAt } from './mission.ts'
import type { Vec3 } from './matrix.ts'

/** Farther from our vehicle than this is left out */
export const TRAFFIC_RANGE = 50_000
const RED = 5000
const YELLOW = 10_000
const GREEN = 20_000
/** Shown this much above the terrain when on the ground */
const CLEAR = 10
/** A far circle is still this easy to point at, in pixels */
export const LEAST_HIT = 20

export interface SceneAircraft { plane: Plane; position: LatLngAlt; distance: number; radius: number; color: readonly [number, number, number] }

/** Red near our vehicle, yellow, then green; gray on the ground. */
export function trafficColor(distance: number, grounded: boolean): readonly [number, number, number] {
  if (grounded) return [0.7, 0.7, 0.7]
  if (distance <= RED) return [1, 0, 0]
  if (distance <= YELLOW) return [1, (distance - RED) / (YELLOW - RED), 0]
  if (distance <= GREEN) return [1 - (distance - YELLOW) / (GREEN - YELLOW), 1, 0]
  return [0, 1, 0]
}
/** The aircraft to draw, the farthest first. `smooth`: carried on from their last report. `now`: ms since 1970. */
export function sceneTraffic(planes: readonly Plane[], own: LatLng, diameter: number, smooth: boolean, now: number, ground: GroundAt): SceneAircraft[] {
  const out: SceneAircraft[] = []
  for (const plane of planes) {
    if (plane.time < now - KEEP_SECONDS * 1000 || (plane.lat === 0 && plane.lng === 0)) continue
    const position = smooth ? predict(plane, now) : { lat: plane.lat, lng: plane.lng, alt: plane.alt }
    const distance = distanceOf(own, position)
    if (distance > TRAFFIC_RANGE) continue
    const under = plane.onGround ? ground(position.lat, position.lng) : undefined
    if (under !== undefined) position.alt = Math.max(position.alt, under + CLEAR)
    out.push({ plane, position, distance, radius: diameter / 2 / (plane.onGround ? 5 : 1), color: trafficColor(distance, plane.onGround) })
  }
  return out.sort((a, b) => b.distance - a.distance)
}

const SEGMENTS = 24
/** A circle that faces the camera, as a closed line of x, y, z. */
export function facingCircle(center: Vec3, radius: number, camera: Vec3): number[] {
  const d = { x: center.x - camera.x, y: center.y - camera.y, z: center.z - camera.z }
  const length = Math.hypot(d.x, d.y, d.z) || 1
  const across = Math.hypot(d.x, d.y) / length
  const rx = across > 0.001 ? d.y / length / across : 1
  const ry = across > 0.001 ? -d.x / length / across : 0
  const ux = (ry * d.z) / length
  const uy = (-rx * d.z) / length
  const uz = (rx * d.y - ry * d.x) / length
  const out: number[] = []
  for (let i = 0; i <= SEGMENTS; i++) {
    const a = (2 * Math.PI * i) / SEGMENTS
    const c = Math.cos(a) * radius
    const s = Math.sin(a) * radius
    out.push(center.x + c * rx + s * ux, center.y + c * ry + s * uy, center.z + s * uz)
  }
  return out
}

export interface TrafficUnits { alt: number; altUnit: string; dist: number; distUnit: string; speed: number; speedUnit: string }
/** The tooltip's lines. `ownAlt`: our vehicle's altitude above sea level, as the aircraft's is. */
export function trafficLines(plane: Plane, distance: number, ownAlt: number, u: TrafficUnits): string[] {
  const delta = (plane.alt - ownAlt) * u.alt
  return [
    `ICAO: ${plane.id}`, `Callsign: ${plane.callsign}`, `Type\\Category: ${[plane.type, categoryName(plane.category)].filter(Boolean).join(' ')}`,
    `Squawk: ${plane.squawk}`, `Altitude: ${(plane.alt * u.alt).toFixed(0)} ${u.altUnit}`, `Speed: ${(plane.speed * u.speed).toFixed(0)} ${u.speedUnit}`,
    `Heading: ${plane.heading.toFixed(0)}°`,
    `Distance: ${distance > 1000 ? `${Number((distance / 1000).toFixed(1))} km` : `${(distance * u.dist).toFixed(0)} ${u.distUnit}`}`,
    `Alt Delta: ${delta >= 0 ? '+' : ''}${delta.toFixed(0)} ${u.altUnit}`,
    ...(plane.threat === MAV_COLLISION_THREAT_LEVEL.NONE ? [] : [`Collision risk: ${plane.threat === MAV_COLLISION_THREAT_LEVEL.LOW ? 'Warning' : 'Danger'}`]),
  ]
}
