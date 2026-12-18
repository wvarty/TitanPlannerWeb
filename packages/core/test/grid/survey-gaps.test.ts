/** Survey shapes whose photos and lines have gone wrong in TP: what the survey window relies on the mission core for. */
import { expect, test } from 'vitest'
import { distanceOf, newpos, type LatLng } from '../../src/mission/geodesy.ts'
import { corridorSurvey, gridSurvey, spiralSurvey, SurveyTooLargeError } from '../../src/mission/survey.ts'

const A = { lat: -35.36, lng: 149.16 }
const square = (m: number): LatLng[] => [A, newpos(A, 90, m), newpos(newpos(A, 90, m), 0, m), newpos(A, 0, m)]

test('ends drawn in keep every photo between the camera starting and stopping', () => {
  const points = gridSurvey(square(300), { lineDistance: 50, photoDistance: 20, leadIn: [-25, -25], overshoot: [-25, -25] })
  expect(points.filter((p) => p.tag === 'M').length).toBeGreaterThan(40)
  let on = false
  for (const p of points) {
    if (p.tag === 'SM') on = true
    else if (p.tag === 'ME') on = false
    else if (p.tag === 'M') expect(on).toBe(true)
  }
})
test('a corridor goes along a path that turns sharply or straight back, with every point a finite one near it', () => {
  for (const turn of [90, 150, 179, 180]) {
    const path = [A, newpos(A, 90, 300), newpos(newpos(A, 90, 300), 90 + turn, 250)]
    const points = corridorSurvey(path, 100, { lineDistance: 30, photoDistance: 20 })
    expect(points.length, `${turn}`).toBeGreaterThan(10)
    for (const p of points) {
      expect(Number.isFinite(p.lat) && Number.isFinite(p.lng)).toBe(true)
      expect(Math.min(...path.map((c) => distanceOf(c, p)))).toBeLessThan(350)
    }
  }
})
test('a spiral takes photos all the way, no further apart than asked', () => {
  const photos = spiralSurvey(square(300), { laps: 100, clockwiseLaps: -1, closeFirstLap: true }, { lineDistance: 40, photoDistance: 20 }).filter((p) => p.tag === 'M')
  expect(photos.length).toBeGreaterThan(80)
  for (let i = 1; i < photos.length; i++) expect(distanceOf(photos[i - 1]!, photos[i]!)).toBeLessThan(21)
})
test('too many points are refused in words', () => {
  expect(() => gridSurvey(square(5000), { lineDistance: 0.5, photoDistance: 0.5 })).toThrow(SurveyTooLargeError)
})
