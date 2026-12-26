import { expect, test } from 'vitest'
import { missionOverlay } from '@tgcs/core/mission/overlay.ts'
import { goingTo, legTo, pathTo } from '../src/map/path.ts'
import { addPoint } from '../src/map/track-math.ts'
import { scaleBar } from '../src/map/scale.ts'
import { toneFactors } from '../src/map3d/gl/shaders.ts'

test('the track skips no-fix and repeated positions and keeps the latest', () => {
  expect(addPoint([], { lat: 0, lng: 0 }, 5)).toBeUndefined()
  let t = addPoint([], { lat: 1, lng: 1 }, 3)!
  expect(addPoint(t, { lat: 1, lng: 1 }, 3)).toBeUndefined()
  for (const i of [2, 3, 4, 5]) t = addPoint(t, { lat: 1 + i / 1000, lng: 1 }, 3)!
  expect(t.map((p) => p.lat)).toEqual([1.003, 1.004, 1.005])
})
test('the track has no line from where a vehicle without a fix says it is', () => {
  // near 0, 0 and not exactly there: left out
  expect(addPoint([], { lat: 0.0004, lng: -0.0007 }, 5)).toBeUndefined()
  // and from a place far off it starts again
  const t = addPoint([{ lat: 3, lng: -10 }, { lat: 3.001, lng: -10 }], { lat: 34.17, lng: -118.48 }, 5)!
  expect(t).toEqual([{ lat: 34.17, lng: -118.48 }])
  expect(addPoint(t, { lat: 34.171, lng: -118.48 }, 5)).toHaveLength(2)
})
test('the scale bar has a round length that fits', () => {
  expect(scaleBar(1, false)).toEqual({ width: 100, text: '100 m' })
  expect(scaleBar(5, false)).toEqual({ width: 100, text: '500 m' })
  expect(scaleBar(30, false)).toMatchObject({ text: '2 km' })
  expect(scaleBar(1, true)).toMatchObject({ text: '200 ft' })
  expect(scaleBar(100, true)).toMatchObject({ text: '5 mi' })
  expect(scaleBar(0.005, false)).toMatchObject({ text: '0.5 m' })
})

test('a leg up to where the vehicle is along it', () => {
  const path = [{ lng: 0, lat: 0 }, { lng: 1, lat: 0 }, { lng: 1, lat: 1 }]
  expect(pathTo(path, { lng: 0.5, lat: 0.1 })).toEqual([path[0], { lng: 0.5, lat: 0 }])
  expect(pathTo(path, { lng: 1.2, lat: 0.4 })).toEqual([path[0], path[1], { lng: 1, lat: 0.4 }])
  expect(pathTo(path, { lng: -1, lat: 0 })).toEqual([path[0], path[0]])
  expect(pathTo([], { lng: 0, lat: 0 })).toEqual([])
})

test('the 3D map’s tone is MapLibre’s for the same numbers, and nothing for none', () => {
  expect(toneFactors(0, 0, 1).map((v) => v + 0)).toEqual([0, 1, 1])
  const [saturation, contrast, brightness] = toneFactors(-0.55, 0.1, 0.8)
  expect([saturation, contrast, brightness].map((v) => +v.toFixed(3))).toEqual([0.55, 1.111, 0.8])
  expect(toneFactors(0.5, -0.2, 1).map((v) => +v.toFixed(3))).toEqual([-0.996, 0.8, 1])
})

test('where the vehicle is going: the end of the leg to the waypoint it flies to', () => {
  const at = (lat: number, lng: number, command = 16) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng, alt: 50 })
  const units = { dist: { name: 'm', multiplier: 1 }, alt: { name: 'm', multiplier: 1 }, speed: { name: 'm/s', multiplier: 1 } }
  // home, two waypoints, and a camera trigger, which has no place
  const overlay = missionOverlay({ lat: 0, lng: 0, alt: 0 }, [at(0.01, 0), at(0.01, 0.01), at(0, 0, 206)], { vehicle: 'Copter', wpRadius: 2, loiterRadius: 0, units: units as never })
  expect(goingTo(overlay, 1)).toEqual({ lat: 0.01, lng: 0 })
  expect(goingTo(overlay, 2)).toEqual({ lat: 0.01, lng: 0.01 })
  // it is the leg from the waypoint before, which the vehicle need not be on
  expect(legTo(overlay, 2)?.path[0]).toMatchObject({ lat: 0.01, lng: 0 })
  // none while no waypoint is flown to, nor for one that isn't there
  expect([goingTo(overlay, 0), goingTo(overlay, 9)]).toEqual([undefined, undefined])
})

test('the track is drawn as a curve through where the vehicle was, its ends where they were', async () => {
  const { smoothTrack } = await import('../src/map/track-math.ts')
  // a quarter of a circle of 100 m, a point every 5 degrees, each a little off it and its height trembling
  const fixes = Array.from({ length: 19 }, (_, i) => {
    const a = (i * 5 * Math.PI) / 180, off = i % 2 ? 1.5 : -1.5
    return { lat: ((100 + off) * Math.sin(a)) / 111_320, lng: ((100 + off) * (1 - Math.cos(a))) / 111_320, alt: 50 + (i % 2 ? 0.6 : -0.6) }
  })
  const curve = smoothTrack(fixes)
  expect(curve).toHaveLength(18 * 3 + 1)
  expect([curve[0], curve.at(-1)]).toEqual([fixes[0], fixes.at(-1)])
  // off the circle by less than the fixes are, and its height nearly level
  const radius = (q: { lat: number; lng: number }) => Math.hypot(q.lat * 111_320, 100 - q.lng * 111_320)
  const inner = curve.slice(6, -6)
  expect(Math.max(...inner.map((q) => Math.abs(radius(q) - 100)))).toBeLessThan(0.8)
  expect(Math.max(...inner.map((q) => Math.abs(q.alt - 50)))).toBeLessThan(0.25)
  expect(smoothTrack(fixes.slice(0, 2))).toEqual(fixes.slice(0, 2))
})
