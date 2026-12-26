import { expect, test } from 'vitest'
import { coordText, copyText, nextSystem, parseCoords } from '../src/fly/map/coords.ts'
import { blend, distanceOf, ease, eyeOf, zoomOf, type View } from '../src/map/views.ts'

test('coordinates as TP’s readout writes them', () => {
  const p = { lat: 37.4219983, lng: -122.0840001 }
  expect(coordText(p, 'GEO')).toBe('37.4219983  -122.0840001')
  expect(copyText(p, 'GEO')).toBe('37.4219983, -122.0840001')
  expect(coordText(p, 'UTM')).toMatch(/^10S 58\d{4}(\.\d+)? 414\d{4}(\.\d+)?$/)
  expect(coordText(p, 'MGRS')).toMatch(/^10SEG\d+$/)
  // in the south the northing counts from 10,000 km
  expect(coordText({ lat: -35.363261, lng: 149.165230 }, 'UTM')).toMatch(/^55H 69\d{4}(\.\d+)? 608\d{4}(\.\d+)?$/)
  expect(coordText({ lat: 88, lng: 0 }, 'UTM')).toBeUndefined()
  expect([nextSystem('GEO'), nextSystem('UTM'), nextSystem('MGRS')]).toEqual(['UTM', 'MGRS', 'GEO'])
})
test('the coordinate boxes take lat;long and lat;long;alt and nothing else', () => {
  expect(parseCoords('-35.1; 149.2')).toEqual({ lat: -35.1, lng: 149.2 })
  expect(parseCoords('-35.1;149.2;50')).toEqual({ lat: -35.1, lng: 149.2, alt: 50 })
  for (const bad of ['', '1', '1,2', '1;', 'a;b', '95;10', '10;190', '1;2;3;4']) expect(parseCoords(bad)).toBeUndefined()
})

test('a view goes over into another by the short way, the size it draws at evenly', () => {
  const above: View = { lat: -27.7, lng: 153.3, alt: 10, d: 23_000, bearing: 350, pitch: 0, roll: 0, fov: 2 }
  const behind: View = { lat: -27.69, lng: 153.31, alt: 90, d: 1, bearing: 20, pitch: 76, roll: 0, fov: 60 }
  expect(blend(above, behind, 0)).toEqual(above)
  const end = blend(above, behind, 1)
  expect([end.lat, end.lng, end.alt, end.d, end.pitch, end.fov].map((v) => +v.toFixed(6))).toEqual([behind.lat, behind.lng, behind.alt, behind.d, behind.pitch, behind.fov])
  // through north, 30 degrees, and not the 330 the other way
  expect(blend(above, behind, 0.5).bearing).toBeCloseTo(365)
  // half way the picture is the mean of the two sizes, as doublings go
  const size = (v: View) => 1 / (v.d * Math.tan((v.fov * Math.PI) / 360))
  expect(size(blend(above, behind, 0.5))).toBeCloseTo(Math.sqrt(size(above) * size(behind)))
  // the place looked at has all but arrived while the view is still wide
  expect(blend(above, behind, 0.5).alt).toBeGreaterThan(85)
  expect(ease(0)).toBe(0)
  expect(ease(1)).toBe(1)
})
test('the eye of a view, and MapLibre’s zoom for its distance', () => {
  const level: View = { lat: 0, lng: 0, alt: 100, d: 111_320, bearing: 0, pitch: 90, roll: 0, fov: 60 }
  const eye = eyeOf(level)
  expect([eye.lat, eye.lng, eye.alt].map((v) => +v.toFixed(6))).toEqual([-1, 0, 100])
  expect(eyeOf({ ...level, pitch: 0, d: 500 }).alt).toBeCloseTo(600)
  expect(distanceOf(zoomOf(1234, 36.87, 45, 800), 36.87, 45, 800)).toBeCloseTo(1234)
  // a zoom more is half as far
  expect(distanceOf(11, 36.87, 45, 800)).toBeCloseTo(distanceOf(10, 36.87, 45, 800) / 2)
})
