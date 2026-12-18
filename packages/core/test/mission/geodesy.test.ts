/** Ports TP LocationProjectionTests.cs; the coordinate systems are checked against published positions. */
import { describe, expect, it } from 'vitest'
import { bearingOf, distanceOf, fromMgrs, fromUtm, gpsOffset, greatCirclePoint, lineToPolygon, newpos, project, toMgrs, toUtm, utmZone } from '../../src/mission/geodesy.ts'

const start = { lat: 33.6, lng: -117.8, alt: 100 }
describe('LocationProjectionTests', () => {
  it('ClimbingRaisesTheAltitude', () => {
    const p = project(start, { x: 0, y: 0, z: -2 }, 1.5)
    expect(p.alt).toBeCloseTo(103, 6)
    expect(distanceOf(start, p)).toBeLessThan(0.01)
  })
  it('TheGroundTrackIgnoresTheVerticalSpeed', () => {
    const p = project(start, { x: 10, y: 0, z: 10 }, 1)
    expect(Math.abs(distanceOf(start, p) - 10)).toBeLessThan(0.05)
    expect(p.lat).toBeGreaterThan(start.lat)
    expect(p.alt).toBeCloseTo(90, 6)
  })
})
describe('positions', () => {
  it('goes there and back', () => {
    const p = newpos({ lat: 10, lng: 20 }, 45, 1000)
    // two radii of the earth, as TP has them
    expect(distanceOf({ lat: 10, lng: 20 }, p)).toBeCloseTo((1000 * 6371000) / 6378100, 3)
    expect(bearingOf({ lat: 10, lng: 20 }, p)).toBeCloseTo(45, 6)
    const q = gpsOffset({ lat: 10, lng: 20 }, 100, 100)
    expect(bearingOf({ lat: 10, lng: 20 }, q)).toBeCloseTo(45, 4)
    const mid = greatCirclePoint({ lat: 0, lng: 0 }, { lat: 0, lng: 10 }, 0.5)
    expect(mid.lng).toBeCloseTo(5, 2)
  })
  it('UTM both ways, north and south', () => {
    // the CN Tower, and the Sydney Opera House
    const cn = toUtm({ lat: 43.642567, lng: -79.387139 })
    expect(cn.zone).toBe(17)
    expect([Math.round(cn.x), Math.round(cn.y)]).toEqual([630084, 4833439])
    const opera = toUtm({ lat: -33.857, lng: 151.215 })
    expect(opera.zone).toBe(-56)
    for (const p of [{ lat: 43.642567, lng: -79.387139 }, { lat: -33.857, lng: 151.215 }, { lat: 0, lng: 0.5 }, { lat: 71.2, lng: 25.7 }]) {
      const back = fromUtm(toUtm(p))
      expect(back.lat).toBeCloseTo(p.lat, 9)
      expect(back.lng).toBeCloseTo(p.lng, 9)
    }
    expect(utmZone({ lat: 1, lng: -180 })).toBe(1)
  })
  it('MGRS both ways in every band and zone', () => {
    expect(toMgrs({ lat: 43.642567, lng: -79.387139 })).toMatch(/^17TPJ3008[3-4]3343[89]$/)
    expect(toMgrs({ lat: 85, lng: 0 })).toBe('')
    for (let lat = -79; lat <= 83; lat += 5.3)
      for (let lng = -179; lng < 180; lng += 7.1) {
        const text = toMgrs({ lat, lng })
        const back = fromMgrs(text)
        expect(distanceOf({ lat, lng }, back), `${lat} ${lng} ${text}`).toBeLessThan(2)
      }
    expect(() => fromMgrs('hello')).toThrow()
    const short = fromMgrs('17T PJ 30 33')
    expect(distanceOf(short, { lat: 43.642567, lng: -79.387139 })).toBeLessThan(1000)
  })
  it('a band along a line', () => {
    const line = [0, 100, 200, 300, 400].map((n) => newpos({ lat: 10, lng: 20 }, 0, n))
    const band = lineToPolygon(line, 10)
    expect(band).toHaveLength(8)
    expect(distanceOf(band[0]!, band[7]!)).toBeCloseTo(20, 1)
    expect(lineToPolygon(line.slice(0, 3), 10)).toEqual([])
  })
})
