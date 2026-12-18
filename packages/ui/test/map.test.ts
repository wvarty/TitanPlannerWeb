import { expect, test } from 'vitest'
import { addPoint } from '../src/map/track-math.ts'
import { scaleBar } from '../src/map/scale.ts'

test('the track skips no-fix and repeated positions and keeps the latest', () => {
  expect(addPoint([], { lat: 0, lng: 0 }, 5)).toBeUndefined()
  let t = addPoint([], { lat: 1, lng: 1 }, 3)!
  expect(addPoint(t, { lat: 1, lng: 1 }, 3)).toBeUndefined()
  for (const i of [2, 3, 4, 5]) t = addPoint(t, { lat: i, lng: 1 }, 3)!
  expect(t.map((p) => p.lat)).toEqual([3, 4, 5])
})
test('the scale bar has a round length that fits', () => {
  expect(scaleBar(1, false)).toEqual({ width: 100, text: '100 m' })
  expect(scaleBar(5, false)).toEqual({ width: 100, text: '500 m' })
  expect(scaleBar(30, false)).toMatchObject({ text: '2 km' })
  expect(scaleBar(1, true)).toMatchObject({ text: '200 ft' })
  expect(scaleBar(100, true)).toMatchObject({ text: '5 mi' })
  expect(scaleBar(0.005, false)).toMatchObject({ text: '0.5 m' })
})
