/** The ground a photo covers, taken straight down. TP ImageProjection.cs calc, and GeoRefImageBase.cs getboundingbox. */
import { DEG, distanceOf, newpos, type LatLng } from '../mission/geodesy.ts'

/** Ground height above sea level, in meters */
export type Ground = (lat: number, lng: number) => number | Promise<number>
export interface Camera {
  /** degrees the photo's height and its width take in */
  along: number
  across: number
  /** how the top of the photo is turned from the vehicle's nose, clockwise */
  turned: number
}
/** lower left, lower right, upper right, upper left of the photo */
export type Corners = [LatLng, LatLng, LatLng, LatLng]

const STEP = 100
const FAR = 20_000

/** Where a ray from a height comes down, `slope` meters along for each meter down. The ground is straight between the steps. */
async function hit(from: LatLng, alt: number, bearing: number, slope: number, ground: Ground): Promise<LatLng> {
  let last = { at: 0, above: alt - (await ground(from.lat, from.lng)) }
  if (last.above <= 0) return from
  for (let at = STEP; at <= FAR; at += STEP) {
    const p = newpos(from, bearing, at)
    const above = alt - at / slope - (await ground(p.lat, p.lng))
    if (above <= 0) return newpos(from, bearing, last.at + (STEP * last.above) / (last.above - above))
    last = { at, above }
  }
  return newpos(from, bearing, FAR)
}

export async function footprint(at: LatLng & { altAmsl: number; yaw: number }, camera: Camera, ground: Ground): Promise<Corners> {
  const across = Math.tan((camera.across / 2) * DEG)
  const along = Math.tan((camera.along / 2) * DEG)
  const corner = Math.atan2(across, along) / DEG
  const top = at.yaw + camera.turned
  const here = { lat: at.lat, lng: at.lng }
  const to = (bearing: number) => hit(here, at.altAmsl, bearing, Math.hypot(across, along), ground)
  return [await to(top + 180 + corner), await to(top + 180 - corner), await to(top + corner), await to(top - corner)]
}

export interface LatLonBox {
  north: number
  south: number
  east: number
  west: number
  /** degrees counterclockwise, -180 to 180 */
  rotation: number
}
/** A footprint as a KML LatLonBox: the photo lying north up over its middle, and then the turn it is given. */
export function latLonBox(c: Corners, top: number): LatLonBox {
  const middle = { lat: c.reduce((n, p) => n + p.lat, 0) / 4, lng: c.reduce((n, p) => n + p.lng, 0) / 4 }
  const half = (a: [LatLng, LatLng], b: [LatLng, LatLng]) => (distanceOf(...a) + distanceOf(...b)) / 4
  const width = half([c[0], c[1]], [c[3], c[2]])
  const height = half([c[1], c[2]], [c[0], c[3]])
  const turn = ((((-top + 180) % 360) + 360) % 360) - 180
  return {
    north: newpos(middle, 0, height).lat, south: newpos(middle, 180, height).lat,
    east: newpos(middle, 90, width).lng, west: newpos(middle, 270, width).lng, rotation: turn,
  }
}
