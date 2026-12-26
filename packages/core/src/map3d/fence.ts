/**
 * The fence's exclusions, its polygons and circles, as walls: red at the foot, fading out as they rise. Each stands under the
 * lowest ground along it, so that it comes out of the terrain all the way round. The vehicle stays out of them at any height,
 * so the walls only show where they are. TP Overlays/FenceOverlay.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { fencePolygons } from '../mission/editor.ts'
import { distanceOf, newpos, type LatLng } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import type { GroundAt } from './mission.ts'

/** Meters under the lowest ground, the least height, and where a wall is half as strong as at its foot. */
export const UNDER = 5, LEAST_HEIGHT = 200, MIDDLE = 0.3
const SPACING = 30, MAX_STEPS = 200, CIRCLE_SIDES = 72
const COLOR = [0.92, 0.16, 0.16] as const
export const FOOT_ALPHA = 0.6, MIDDLE_ALPHA = 0.28
/** x, y, z, red, green, blue, alpha */
export const WALL_FLOATS = 7

/** The corners of each exclusion, the last joined to the first. */
export function exclusions(items: readonly MissionItem[]): LatLng[][] {
  return [
    ...fencePolygons(items).filter((p) => p.command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION).map((p) => [...p.corners]),
    ...items.filter((i) => i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION && i.p1 > 0)
      .map(({ lat, lng, p1 }) => Array.from({ length: CIRCLE_SIDES }, (_, i) => newpos({ lat, lng, alt: 0 }, (360 * i) / CIRCLE_SIDES, p1))),
  ]
}
/** The lowest ground along an outline's sides. `complete` is false while some of it isn't known: `fallback` stands in for it. */
export function lowestAlong(corners: readonly LatLng[], ground: GroundAt, fallback: number): { lowest: number; complete: boolean } {
  let lowest = Infinity, complete = true
  corners.forEach((from, i) => {
    const to = corners[(i + 1) % corners.length]!
    const steps = Math.max(1, Math.min(MAX_STEPS, Math.ceil(distanceOf(from, to) / SPACING)))
    for (let k = 0; k < steps; k++) {
      const g = ground(from.lat + ((to.lat - from.lat) * k) / steps, from.lng + ((to.lng - from.lng) * k) / steps)
      complete &&= g !== undefined
      lowest = Math.min(lowest, g ?? fallback)
    }
  })
  return { lowest, complete }
}
/** How high the walls go over their lowest ground: twice the vehicle's height over it, or 200 m. */
export const wallHeight = (lowest: number, vehicleZ: number | undefined): number => Math.max(LEAST_HEIGHT, vehicleZ === undefined ? 0 : 2 * (vehicleZ - lowest))

export interface Wall { points: readonly { x: number; y: number }[]; lowest: number }
/** Triangles, two for each of the two bands of a side. */
export function wallVertices(walls: readonly Wall[], height: number): Float32Array {
  const out = new Float32Array(walls.reduce((n, w) => n + w.points.length, 0) * 12 * WALL_FLOATS)
  let o = 0
  const put = (p: { x: number; y: number }, z: number, alpha: number) => {
    out.set([p.x, p.y, z, ...COLOR, alpha], o)
    o += WALL_FLOATS
  }
  for (const { points, lowest } of walls)
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length]!
      for (const [low, high, lowAlpha, highAlpha] of [[lowest - UNDER, lowest + MIDDLE * height, FOOT_ALPHA, MIDDLE_ALPHA], [lowest + MIDDLE * height, lowest + height, MIDDLE_ALPHA, 0]] as const) {
        put(a, low, lowAlpha)
        put(b, low, lowAlpha)
        put(a, high, highAlpha)
        put(a, high, highAlpha)
        put(b, low, lowAlpha)
        put(b, high, highAlpha)
      }
    })
  return out
}
