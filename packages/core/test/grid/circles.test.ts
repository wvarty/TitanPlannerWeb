import { expect, test } from 'vitest'
import { canWrite, circleSurvey, splineCircle, textStrokes, textWaypoints, TooManyItemsError, wpCircle } from '../../src/grid/circles.ts'
import { STROKES } from '../../src/grid/strokes.ts'
import { MAV_CMD } from '../../src/mavlink/generated/enums.ts'
import { bearingOf, distanceOf } from '../../src/mission/geodesy.ts'

const center = { lat: -35.36, lng: 149.16 }
const turn = (b: number) => ((b % 360) + 360) % 360

test('a circle of waypoints closes on its first, either way round', () => {
  const on = wpCircle(center, { radius: 50, points: 20, clockwise: true, start: 90, alt: 30, frame: 3 })
  expect(on).toHaveLength(21)
  for (const p of on) expect(distanceOf(center, p)).toBeCloseTo(50, 0)
  expect(bearingOf(center, on[0]!)).toBeCloseTo(90, 1)
  expect(bearingOf(center, on[1]!)).toBeCloseTo(108, 1)
  expect(distanceOf(on[0]!, on[20]!)).toBeLessThan(0.01)
  const back = wpCircle(center, { radius: 50, points: 4, clockwise: false, start: 0, alt: 30, frame: 3 })
  expect(turn(bearingOf(center, back[1]!))).toBeCloseTo(270, 1)
})
test('a spline circle: a level turn facing the center, then up a step a turn to the top', () => {
  const [roi, ...points] = splineCircle(center, { radius: 50, min: 5, max: 20, step: 5, start: 45, frame: 3 })
  expect(roi).toMatchObject({ command: MAV_CMD.DO_SET_ROI, ...center })
  expect(points.slice(0, 5).map((p) => p.alt)).toEqual([5, 5, 5, 5, 5])
  expect(points.slice(5, 9).map((p) => p.alt)).toEqual([6.25, 7.5, 8.75, 10])
  expect(points.at(-1)!.alt).toBe(20)
  expect(points).toHaveLength(17)
  // the start angle typed, which TP ignores
  expect(bearingOf(center, points[0]!)).toBeCloseTo(45, 1)
  // a step under 4 has TP going round for ever
  expect(splineCircle(center, { radius: 50, min: 5, max: 8, step: 1, start: 0, frame: 3 }).at(-1)!.alt).toBe(8)
  expect(() => splineCircle(center, { radius: 50, min: 5, max: 5000, step: 0.001, start: 0, frame: 3 })).toThrow(TooManyItemsError)
})
test('a circle survey takes as many photos a round as asked', () => {
  const items = circleSurvey(center, { low: 10, high: 20, separation: 2, radius: 5, photos: 50, start: 0, frame: 3 })
  expect(items).toHaveLength(1 + 6 * 50 * 2)
  expect(items[1]).toMatchObject({ command: MAV_CMD.WAYPOINT, p1: 2, alt: 10 })
  // MAV_CMD_DO_DIGICAM_CONTROL's param 5
  expect(items[2]).toMatchObject({ command: MAV_CMD.DO_DIGICAM_CONTROL, lat: 1 })
  expect(items.at(-2)!.alt).toBe(20)
})
test('letters are strokes the size asked, running east, and down from the place', () => {
  expect(textStrokes('l', 6, 0)).toEqual([[{ x: 0, y: -0 }, { x: 0, y: -6 }, { x: 4, y: -6 }]].map((s) => s.map((p) => ({ x: expect.closeTo(p.x), y: expect.closeTo(p.y) }))))
  // a quarter turn has the text run south, as TP's does
  const [start, end] = [textStrokes('-', 6, 90)[0]![0]!, textStrokes('-', 6, 90)[0]!.at(-1)!]
  expect(end.y).toBeLessThan(start.y)
  expect(end.x).toBeCloseTo(start.x)
  expect(textWaypoints(center, { text: 'HI', size: 5, rotation: 0, alt: 40, frame: 3 })).toHaveLength(12)
  expect(canWrite('Titan 2')).toBe(true)
  expect(canWrite('é')).toBe(false)
  for (const [c, s] of Object.entries(STROKES)) expect(s === '' || s.split('/').every((l) => l.split(' ').length > 1 && l.split(' ').every((p) => /^[0-4][0-6]$/.test(p))), c).toBe(true)
})
