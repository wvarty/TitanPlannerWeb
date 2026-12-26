/** The pure part of drawing and picking on the map. TP GCSViews/FlightPlanner.PolygonDrawing.cs. */
import { create } from 'zustand'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { isOnOutline } from '@tgcs/core/mission/polygons.ts'

export interface XY { x: number; y: number }
/** Pixels: how near a press is on a corner, and on a side */
export const CORNER_REACH = 9, SIDE_REACH = 7

/** The polygon being drawn, and the rectangle marked for a download. */
export const useDrawing = create<{ corners: readonly LatLng[] | undefined; area: { a: LatLng; b: LatLng } | undefined }>(() => ({ corners: undefined, area: undefined }))
export const near = (a: XY, b: XY, reach: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= reach

/** What a press does to the polygon being drawn: another corner, its end, or nothing where the last corner was pressed again. */
export function pressWhileDrawing(corners: readonly XY[], at: XY): 'corner' | 'finish' | 'none' {
  if (corners.length >= 3 && near(corners[0]!, at, CORNER_REACH)) return 'finish'
  return corners.length > 0 && near(corners.at(-1)!, at, 3) ? 'none' : 'corner'
}
/** The outline under a press, the last drawn first; undefined where there is none. */
export const outlineAt = <T>(outlines: readonly { ref: T; corners: readonly XY[] }[], at: XY): T | undefined =>
  outlines.findLast((o) => isOnOutline(o.corners, at, SIDE_REACH))?.ref

/** Every point in the box between two corners, whichever they are. */
export function inBox(points: readonly { key: number; x: number; y: number }[], a: XY, b: XY): number[] {
  const [x1, x2, y1, y2] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)]
  return points.filter((p) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2).map((p) => p.key)
}
