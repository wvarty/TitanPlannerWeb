import { expect, test } from 'vitest'
import { gatherPhotos, isInside, overlapCounts, tiltedFootprint, type PhotoShot } from '../../src/grid/photos.ts'
import { covers, groundOn, latticeOver, postsOf } from '../../src/grid/terrain.ts'
import { bearingOf, distanceOf, newpos } from '../../src/mission/geodesy.ts'

const here = { lat: 0, lng: 0 }
const shot = (o: Partial<PhotoShot>): PhotoShot => ({ ...here, compid: 1, time: 0, camera: 0, image: 0, alt: 100, roll: 0, pitch: 0, yaw: 0, ...o })
const nowhere = () => undefined

test('a level photo covers what its lens takes in, its corners round from ahead on the left', () => {
  const f = tiltedFootprint(shot({}), 90, 53.130102, nowhere)!
  // 100 m up: 100 m to each side, 50 m ahead and behind
  for (const p of f) expect(distanceOf(here, p)).toBeCloseTo(Math.hypot(100, 50), 0)
  expect(bearingOf(here, f[1]!)).toBeCloseTo(63.43, 1)
  const turned = tiltedFootprint(shot({ yaw: 90 }), 90, 53.130102, nowhere)!
  expect(bearingOf(here, turned[1]!)).toBeCloseTo(153.43, 1)
})
test('rolled right it sees to the left, pitched up ahead, and past the horizon nothing', () => {
  const east = (p: { lng: number }) => p.lng * 111_195
  const north = (p: { lat: number }) => p.lat * 111_195
  const rolled = tiltedFootprint(shot({ roll: 20 }), 40, 40, nowhere)!
  // the sides are at 20 +- 20 degrees
  expect(Math.max(...rolled.map(east))).toBeCloseTo(0, 0)
  expect(Math.min(...rolled.map(east))).toBeCloseTo(-100 * Math.tan((40 * Math.PI) / 180), 0)
  const pitched = tiltedFootprint(shot({ pitch: 20 }), 40, 40, nowhere)!
  expect(Math.min(...pitched.map(north))).toBeCloseTo(0, 0)
  expect(Math.max(...pitched.map(north))).toBeCloseTo(83.9, 0)
  expect(tiltedFootprint(shot({ roll: 75 }), 40, 40, nowhere)).toBeUndefined()
  expect(tiltedFootprint(shot({ alt: 10 }), 40, 40, () => 20)).toBeUndefined()
})
test('higher ground makes it smaller', () => {
  const f = tiltedFootprint(shot({}), 90, 90, () => 60)!
  for (const p of f) expect(distanceOf(here, p)).toBeCloseTo(Math.hypot(40, 40), 0)
})
test('two components telling of one photo show it once, and photos too soon are marked', () => {
  const all = gatherPhotos([
    shot({ compid: 100, time: 500.2, lat: 0.000002 }), shot({ compid: 1, time: 10 }), shot({ compid: 1, time: 11, lat: 0.001 }), shot({ compid: 1, time: 11.2, lat: 0.00105 }),
    shot({ compid: 100, time: 502, lat: 0.002 }),
  ], 1, 0.5)
  expect(all.map((p) => [p.compid, p.time, p.early])).toEqual([[1, 10, false], [1, 11, false], [1, 11.2, true], [100, 502, false]])
})
test('the dots count the photos over them', () => {
  const square = (w: number, e: number) => [{ lat: 0.00005, lng: w }, { lat: 0.00005, lng: e }, { lat: 0.00095, lng: e }, { lat: 0.00095, lng: w }]
  const counts = overlapCounts([square(0.00005, 0.00095), square(0.00055, 0.00145)])
  // 9 rows; 9 columns each, 4 of them of both
  expect(counts).toHaveLength(9 * 14)
  expect(counts.filter((c) => c.count === 2)).toHaveLength(9 * 4)
  expect(overlapCounts([])).toEqual([])
  expect(overlapCounts([square(0, 2)])).toEqual([])
  expect(isInside(square(0.00005, 0.00095), { lat: 0.0005, lng: 0.0005 })).toBe(true)
})
test('a lattice of ground heights reads straight between its posts', () => {
  const area = [here, newpos(here, 45, 300)]
  const l = latticeOver(area, 50)!
  expect(covers(l, area)).toBe(true)
  const posts = postsOf(l)
  expect(posts).toHaveLength(l.rows * l.columns)
  const slope = (p: { lat: number; lng: number }) => 100 + p.lat * 20_000 + p.lng * 10_000
  const ground = groundOn(l, posts.map(slope))
  const p = newpos(here, 30, 123)
  expect(ground(p)).toBeCloseTo(slope(p), 6)
  expect(ground(newpos(here, 225, 500))).toBeUndefined()
  expect(groundOn(l, posts.map(() => null))(p)).toBeUndefined()
  expect(latticeOver([], 50)).toBeUndefined()
  // a large area keeps to the most posts
  expect(latticeOver([here, { lat: 1, lng: 1 }], 0)!.rows).toBe(60)
})
