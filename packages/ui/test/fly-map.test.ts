import { expect, test } from 'vitest'
import { coordText, copyText, nextSystem, parseCoords } from '../src/fly/map/coords.ts'
import { follow, type Glide } from '../src/fly/map/glide.ts'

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

const view = { width: 800, height: 600 }
test('the map glides to the vehicle and never backs up for a late fix', () => {
  const still = { lat: 0, lng: 0, groundspeed: 0, groundcourse: 0 }
  const s: Glide = { fix: undefined, since: 0, last: 1000 }
  // 100 px right of the middle: a quarter second closes 63% of it
  let left = 100
  for (let i = 1; i <= 25; i++) {
    const step = follow(s, still, 1000 + i * 10, view, () => ({ x: 400 + left, y: 300 }))
    if ('jump' in step) throw new Error('jumped')
    left -= step.x
  }
  expect(left).toBeCloseTo(100 / Math.E, 0)
  // flying east, the new fix lands 5 px behind the middle: it waits
  const east = { lat: 0, lng: 0, groundspeed: 20, groundcourse: 90 }
  const behind = follow(s, east, 1300, view, () => ({ x: 395, y: 300 }))
  expect('x' in behind && Math.abs(behind.x)).toBeLessThan(1e-9)
  // dragged far ahead: it goes back
  const far = follow(s, east, 1320, view, () => ({ x: 300, y: 300 }))
  expect('x' in far && far.x).toBeLessThan(0)
  expect(follow(s, still, 1340, view, () => ({ x: 5000, y: 300 }))).toHaveProperty('jump')
})
test('the fix is carried along at the vehicle’s speed for a second, no longer', () => {
  const s: Glide = { fix: undefined, since: 0, last: 0 }
  const north = { lat: 10, lng: 20, groundspeed: 111.32, groundcourse: 0 }
  const seen: number[] = []
  for (const t of [1000, 1500, 2000, 9000]) follow(s, north, t, view, (p) => {
    seen.push(Number((p.lat - 10).toFixed(6)))
    return { x: 400, y: 300 }
  })
  expect(seen).toEqual([0, 0.0005, 0.001, 0.001])
})

test('on a turned map the glide keeps to the course as the screen has it', () => {
  // flying east on a map with east up, the new fix lands 5 px behind the middle, which is below it: the view waits
  const east = { lat: 0, lng: 0, groundspeed: 20, groundcourse: 90 }
  const s: Glide = { fix: undefined, since: 0, last: 1000 }
  const step = follow(s, east, 1020, view, () => ({ x: 400, y: 305 }), 90)
  expect('y' in step && Math.abs(step.y)).toBeLessThan(1e-9)
})
