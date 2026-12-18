/** No-fly zones: the files that come with the app, the user's own, and Hong Kong's from its aviation department. TP NoFly/NoFly.cs, ExtLibs/Utilities/nfz/hknfz.cs. */
import { openKml, readKmlOverlay } from '../mission/kml.ts'
import { distanceOf, type LatLng } from '../mission/geodesy.ts'

export interface NoFlyZone {
  name: string
  description: string
  points: LatLng[]
  /** an area, or only a line */
  area: boolean
}
interface Held extends NoFlyZone { south: number; north: number; west: number; east: number }
/** TP: those this near the middle of the map are shown */
export const ZONES_NEAR = 100_000
export const HK_URL = 'https://esua.cad.gov.hk/web/droneMap/api/nfz?apiKey=a04e6ffec803f6c08126423c32316712'
export const HK_KEEP = 12 * 3_600_000
/** Near Hong Kong, whose zones are only asked for there */
export const nearHongKong = (p: LatLng): boolean => distanceOf(p, { lat: 22.32, lng: 114.17 }) < ZONES_NEAR + 40_000

export function readKmz(bytes: Uint8Array): NoFlyZone[] {
  const { polygons, routes } = readKmlOverlay(openKml(bytes).kml)
  return [...polygons.map((p) => ({ points: p.points, area: true })), ...routes.map((p) => ({ points: p.points, area: false }))].map((z) => ({ name: '', description: '', ...z }))
}
export function readHongKong(geojson: string): NoFlyZone[] {
  interface Feature { geometry?: { type: string; coordinates: number[][][] } | null; properties?: Record<string, unknown> }
  return ((JSON.parse(geojson) as { features?: Feature[] }).features ?? []).flatMap(({ geometry, properties = {} }) => {
    const ring = geometry?.type === 'Polygon' ? geometry.coordinates[0] : undefined
    const text = (v: unknown) => (typeof v === 'string' ? v : '')
    return ring && ring.length > 2 ? [{ name: text(properties.name), description: text(properties.description), points: ring.map(([lng, lat]) => ({ lat: lat!, lng: lng! })), area: true }] : []
  })
}

/** The zones of every source, found by place. */
export class NoFlyZones {
  readonly #held: Held[] = []
  add(zones: readonly NoFlyZone[]): void {
    for (const z of zones) {
      if (z.points.length < 2) continue
      let south = 90, north = -90, west = 180, east = -180
      for (const p of z.points) {
        south = Math.min(south, p.lat)
        north = Math.max(north, p.lat)
        west = Math.min(west, p.lng)
        east = Math.max(east, p.lng)
      }
      this.#held.push({ ...z, south, north, west, east })
    }
  }
  /** Those with a part this near: by their box, so that a large one isn't missed for its corners being far. */
  near(p: LatLng): NoFlyZone[] {
    const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)
    return this.#held.filter((z) => distanceOf(p, { lat: clamp(p.lat, z.south, z.north), lng: clamp(p.lng, z.west, z.east) }) < ZONES_NEAR)
      .map(({ name, description, points, area }) => ({ name, description, points, area }))
  }
}
