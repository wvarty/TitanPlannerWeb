/** Waypoints round a place, and along the strokes of letters. TP FlightPlanner.cs createWpCircleToolStripMenuItem_Click, createSplineCircleToolStripMenuItem_Click and textToolStripMenuItem_Click, Utilities/CircleSurveyMission.cs. */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { gpsOffset, newpos, type LatLng } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import { newItem } from '../mission/items.ts'
import { STROKES } from './strokes.ts'

/** More than any autopilot keeps. */
export const MOST_ITEMS = 20_000
export class TooManyItemsError extends Error {
  constructor() {
    super('That makes more waypoints than a vehicle can take: check the numbers.')
    this.name = 'TooManyItemsError'
  }
}
const few = (count: number) => {
  if (!(count <= MOST_ITEMS)) throw new TooManyItemsError()
}

/** Meters and degrees clockwise from north. `points` of them round the circle, and the first again to close it. */
export function wpCircle(center: LatLng, o: { radius: number; points: number; clockwise: boolean; start: number; alt: number; frame: number }): MissionItem[] {
  few(o.points)
  return Array.from({ length: o.points + 1 }, (_, i) =>
    newItem(MAV_CMD.WAYPOINT, { frame: o.frame, ...newpos({ lat: center.lat, lng: center.lng }, o.start + ((o.clockwise ? 360 : -360) * i) / o.points, o.radius), alt: o.alt }))
}

/** Facing the center all the way: one level turn at the lowest altitude, then up by `step` a turn to the highest. */
export function splineCircle(center: LatLng, o: { radius: number; min: number; max: number; step: number; start: number; frame: number }): MissionItem[] {
  const QUARTERS = 4
  const climb = Math.max(0, Math.ceil(((o.max - o.min) * QUARTERS) / o.step - 1e-9))
  few(climb)
  const at = { lat: center.lat, lng: center.lng }
  return [
    newItem(MAV_CMD.DO_SET_ROI, { frame: o.frame, ...at }),
    ...Array.from({ length: QUARTERS + climb + 1 }, (_, i) => newItem(MAV_CMD.SPLINE_WAYPOINT, {
      frame: o.frame, ...newpos(at, o.start + (360 * i) / QUARTERS, o.radius), alt: Math.min(o.max, o.min + (Math.max(0, i - QUARTERS) * o.step) / QUARTERS),
    })),
  ]
}

/** Photos of a thing from all round it, at several heights: two seconds at each, facing it. */
export function circleSurvey(center: LatLng, o: { low: number; high: number; separation: number; radius: number; photos: number; start: number; frame: number }): MissionItem[] {
  const rounds = Math.floor((o.high - o.low) / o.separation + 1e-9) + 1
  few(rounds * o.photos * 2)
  const at = { lat: center.lat, lng: center.lng }
  const out = [newItem(MAV_CMD.DO_SET_ROI, { frame: o.frame, ...at })]
  for (let round = 0; round < rounds; round++)
    for (let n = 0; n < o.photos; n++) {
      out.push(newItem(MAV_CMD.WAYPOINT, { frame: o.frame, p1: 2, ...newpos(at, o.start + (360 * n) / o.photos, o.radius), alt: o.low + round * o.separation }))
      // param 5, "shoot"
      out.push(newItem(MAV_CMD.DO_DIGICAM_CONTROL, { frame: o.frame, lat: 1 }))
    }
  return out
}

const WIDE = 4
const HIGH = 6
/** The text's strokes, meters east and north of the top left of its first letter. `size`: the height of a letter. */
export function textStrokes(text: string, size: number, rotation: number): { x: number; y: number }[][] {
  const unit = size / HIGH
  const [sin, cos] = [Math.sin((rotation * Math.PI) / 180), Math.cos((rotation * Math.PI) / 180)]
  return [...text.toUpperCase()].flatMap((c, i) => (STROKES[c] ?? '').split('/').filter(Boolean).map((stroke) =>
    stroke.split(' ').map((p) => {
      const x = (i * (WIDE + 2) + Number(p[0])) * unit
      const down = Number(p[1]) * unit
      return { x: x * cos - down * sin, y: -(x * sin + down * cos) }
    })))
}
/** Whether there is a letter for each character. */
export const canWrite = (text: string): boolean => [...text.toUpperCase()].every((c) => STROKES[c] !== undefined)
export function textWaypoints(at: LatLng, o: { text: string; size: number; rotation: number; alt: number; frame: number }): MissionItem[] {
  const points = textStrokes(o.text, o.size, o.rotation).flat()
  few(points.length)
  return points.map((p) => newItem(MAV_CMD.WAYPOINT, { frame: o.frame, ...gpsOffset({ lat: at.lat, lng: at.lng }, p.x, p.y), alt: o.alt }))
}
