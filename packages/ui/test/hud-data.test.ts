import { expect, test } from 'vitest'
import { displayUnits } from '@tgcs/core/util/units.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { batteryLevel, hudData, itemText, waypointRadius } from '../src/fly/hud/data.ts'

const params = (p: Record<string, number>) => new Map<string, Param>(Object.entries(p).map(([name, value]) => [name, { name, value, type: 9 }]))
const planner = { warnVolts: 9.6, warnPercent: 20 }

test('the battery warns by the vehicle’s limits, and by the planner’s where it has none', () => {
  const p = params({ BATT_LOW_VOLT: 14.4, BATT_CRT_VOLT: 13.8, BATT_LOW_MAH: 1000, BATT_CRT_MAH: 500, BATT_CAPACITY: 5000 })
  expect([15, 14.4, 13.9, 13.8].map((v) => batteryLevel(v, 90, p, planner))).toEqual(['ok', 'low', 'low', 'critical'])
  expect([21, 20, 19, 9].map((r) => batteryLevel(15, r, p, planner))).toEqual(['ok', 'ok', 'low', 'critical'])
  // without a critical limit, low is critical, as in TP
  expect(batteryLevel(9.5, 90, params({}), planner)).toBe('critical')
  expect(batteryLevel(15, 19, params({}), planner)).toBe('critical')
})
test('the numbers are in the chosen units', () => {
  const d = hudData({ DistToHome: 100, targetalt: 100, wp_dist: 50, battery_voltage: 12 }, { alt: 100, airspeed: 10, verticalspeed: 2 } as never,
    params({ AIRSPEED_MIN: 9 }), displayUnits({ altunits: 'Feet', speedunits: 'knots' }), { ...planner, cells: 0, items: [] }, true)
  expect(d.alt).toBeCloseTo(328.08, 1)
  expect(d.airspeed).toBeCloseTo(19.44, 2)
  // for Snipes: the lowest safe airspeed, and the climb in feet a minute
  expect(d.minSpeed).toBeCloseTo(17.49, 2)
  expect(d.verticalSpeed).toBeCloseTo(393.7, 1)
  expect(d.climb * d.speedPerMeter).toBeCloseTo(3.888, 2)
  expect([d.climb, d.distToHome, d.altUnit, d.speedUnit]).toEqual([2, 100, 'ft', 'kts'])
  expect(d.batteries).toHaveLength(1)
})
test('user items as TP writes them', () => {
  expect(itemText('timeInAir', 3725)).toBe('01:02:05')
  expect(itemText('lat', -35.36326171875)).toBe('-35.3632617')
  expect(itemText('battery_usedmah', 1480.7)).toBe('1481')
  expect(itemText('airspeed', 12.346, 2)).toBe('24.69')
  expect(itemText('mode', 'Auto')).toBe('Auto')
})
test('the place from home is in meters whatever the units, and nowhere until home is set, without a grid, as in TP', () => {
  const of = (home: object | undefined) => hudData({ HomeLocation: home }, { lat: -35.35, lng: 149.16, alt: 50 } as never,
    params({}), displayUnits({ altunits: 'Feet', distunits: 'Feet' }), { ...planner, cells: 0, items: [] }, true)
  const d = of({ lat: -35.36, lng: 149.15, alt: 584 })
  expect(d.north).toBeCloseTo(1113.2, 1)
  expect(d.east).toBeCloseTo(907.8, 0)
  expect(d.height).toBe(50)
  expect([of(undefined).north, of({ lat: 0, lng: 0, alt: 0 }).east]).toEqual([NaN, NaN])
  // Snipes' grid is there all the same: from home, and from the nearest whole degrees until that is set
  expect(d.around).toEqual({ north: d.north, east: d.east })
  expect(of(undefined).around!.north).toBeCloseTo(-0.35 * 111_319.5, 0)
  expect(of({ lat: 0, lng: 0, alt: 0 }).around).toEqual(of(undefined).around)
})
test('how near a target counts as there: the waypoint radius, and for a plane no less than its circle', () => {
  const plane = params({ WP_RADIUS: 90, WP_LOITER_RAD: -120, RTL_RADIUS: 200 })
  expect([waypointRadius(plane, true, 'Auto'), waypointRadius(plane, true, 'RTL'), waypointRadius(plane, false, 'Auto')]).toEqual([120, 200, 90])
  expect(waypointRadius(params({ WPNAV_RADIUS: 200 }), false, 'Auto')).toBe(2)
  expect(waypointRadius(params({ WP_RADIUS_M: 3, WPNAV_RADIUS: 200 }), false, 'Auto')).toBe(3)
  expect(waypointRadius(params({ LOITER_RADIUS: 80 }), true, 'Auto')).toBe(80)
  expect(waypointRadius(params({}), false, 'Auto')).toBe(0)
})
