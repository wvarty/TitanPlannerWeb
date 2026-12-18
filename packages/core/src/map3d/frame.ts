/**
 * The scene's coordinates: meters east and north of an origin in one UTM zone, and meters above sea level. Doubles here;
 * what goes to the graphics card is always relative to something near. TP Scene/UtmProjection.cs and WorldFrame.cs.
 */
const A = 6378137
const F = 1 / 298.257223563
const K0 = 0.9996
const RAD = Math.PI / 180
const N = F / (2 - F)
const RADIUS = K0 * (A / (1 + N)) * (1 + (N * N) / 4 + (N * N * N * N) / 64)
const CONFORMAL = (2 * Math.sqrt(N)) / (1 + N)
const ALPHA = [N / 2 - (2 / 3) * N * N + (5 / 16) * N * N * N, (13 / 48) * N * N - (3 / 5) * N * N * N, (61 / 240) * N * N * N]
const BETA = [N / 2 - (2 / 3) * N * N + (37 / 96) * N * N * N, (1 / 48) * N * N + (1 / 15) * N * N * N, (17 / 480) * N * N * N]
const DELTA = [2 * N - (2 / 3) * N * N - 2 * N * N * N, (7 / 3) * N * N - (8 / 5) * N * N * N, (56 / 15) * N * N * N]

export interface EastNorth { e: number; n: number }
export interface LatLngPoint { lat: number; lng: number }
export interface Local { x: number; y: number; z: number }

/** 1 to 60, negative in the southern hemisphere */
export function zoneFor(lat: number, lng: number): number {
  const zone = Math.max(1, Math.min(60, Math.trunc((lng + 186) / 6)))
  return lat < 0 ? -zone : zone
}
const centralMeridian = (zone: number): number => Math.abs(zone) * 6 - 183
/** Degrees, across the antimeridian too */
export function fromCentralMeridian(lng: number, zone: number): number {
  const delta = (lng - centralMeridian(zone)) % 360
  return Math.abs(delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta)
}

/**
 * Transverse Mercator by the Krueger series. The hemisphere is the zone's, so points just over the equator go on from the
 * rest of the scene.
 */
export function toUtm(lat: number, lng: number, zone: number): EastNorth {
  const lambda = (lng - centralMeridian(zone)) * RAD
  const sin = Math.sin(lat * RAD)
  const t = Math.sinh(Math.atanh(sin) - CONFORMAL * Math.atanh(CONFORMAL * sin))
  const xi0 = Math.atan2(t, Math.cos(lambda))
  const eta0 = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t))
  let xi = xi0
  let eta = eta0
  for (let j = 0; j < 3; j++) {
    const k = 2 * (j + 1)
    xi += ALPHA[j]! * Math.sin(k * xi0) * Math.cosh(k * eta0)
    eta += ALPHA[j]! * Math.cos(k * xi0) * Math.sinh(k * eta0)
  }
  return { e: 500000 + RADIUS * eta, n: (zone < 0 ? 10000000 : 0) + RADIUS * xi }
}
export function fromUtm(e: number, n: number, zone: number): LatLngPoint {
  const xi = (n - (zone < 0 ? 10000000 : 0)) / RADIUS
  const eta = (e - 500000) / RADIUS
  let xi0 = xi
  let eta0 = eta
  for (let j = 0; j < 3; j++) {
    const k = 2 * (j + 1)
    xi0 -= BETA[j]! * Math.sin(k * xi) * Math.cosh(k * eta)
    eta0 -= BETA[j]! * Math.cos(k * xi) * Math.sinh(k * eta)
  }
  const chi = Math.asin(Math.sin(xi0) / Math.cosh(eta0))
  let phi = chi
  for (let j = 0; j < 3; j++) phi += DELTA[j]! * Math.sin(2 * (j + 1) * chi)
  return { lat: phi / RAD, lng: centralMeridian(zone) + Math.atan2(Math.sinh(eta0), Math.cos(xi0)) / RAD }
}

/** Once the center is this far from the origin, the origin moves to it. */
const REBASE = 10000
/** A zone is 3 degrees to either side; the fourth keeps a flight along its edge from changing it all the time. */
export const ZONE_CHANGE = 4

export class WorldFrame {
  /** 0 until there is a place */
  zone = 0
  originE = 0
  originN = 0
  /** goes up when the origin moves: local coordinates worked out before are stale */
  version = 0
  /** goes up when the zone changes: UTM coordinates are stale too */
  zoneVersion = 0

  /** Keeps the origin near a place. True if it moved. */
  update(lat: number, lng: number): boolean {
    if (this.zone === 0 || (fromCentralMeridian(lng, this.zone) > ZONE_CHANGE && Math.abs(zoneFor(lat, lng)) !== Math.abs(this.zone))) {
      this.zone = zoneFor(lat, lng)
      this.zoneVersion++
    } else {
      const { e, n } = toUtm(lat, lng, this.zone)
      if (Math.hypot(e - this.originE, n - this.originN) <= REBASE) return false
    }
    const { e, n } = toUtm(lat, lng, this.zone)
    this.originE = e
    this.originN = n
    this.version++
    return true
  }
  toLocal(lat: number, lng: number): { x: number; y: number } {
    const { e, n } = toUtm(lat, lng, this.zone)
    return { x: e - this.originE, y: n - this.originN }
  }
  at(p: { lat: number; lng: number; alt: number }): Local {
    return { ...this.toLocal(p.lat, p.lng), z: p.alt }
  }
  toLatLng(x: number, y: number): LatLngPoint {
    return fromUtm(x + this.originE, y + this.originN, this.zone)
  }
}
