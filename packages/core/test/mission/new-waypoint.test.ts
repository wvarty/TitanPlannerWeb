import { describe, expect, it } from 'vitest'
import { MAV_CMD as C } from '../../src/mavlink/generated/enums.ts'
import type { LatLng } from '../../src/mission/geodesy.ts'
import { newItem } from '../../src/mission/items.ts'
import { newWaypointPlace } from '../../src/mission/new-waypoint.ts'

const DEGREE = (6371000 * Math.PI) / 180
const home = { lat: 34, lng: -118 }
const north = (meters: number, command: number = C.WAYPOINT) => newItem(command, { lat: 34 + meters / DEGREE, lng: -118, alt: 50 })
const here = (command: number) => newItem(command, { alt: 50 })
/** how far north of home, in meters */
const of = (p: LatLng | undefined): number => {
  expect(p?.lng).toBeCloseTo(-118, 9)
  return (p!.lat - 34) * DEGREE
}

// MissionPlannerTests/Utilities/NewWaypointTests.cs
describe('NewWaypoint', () => {
  it('between two waypoints it is halfway', () => expect(of(newWaypointPlace([north(100), north(300)], 1, home))).toBeCloseTo(200, 2))
  it('before the first it is halfway from home, above a takeoff and below it', () => {
    const mission = [here(C.TAKEOFF), north(100), north(300)]
    for (const at of [0, 1]) expect(of(newWaypointPlace(mission, at, home))).toBeCloseTo(50, 2)
  })
  it('items off the way are left out', () => {
    const mission = [north(100), north(5000, C.DO_SET_ROI), here(C.DO_CHANGE_SPEED), north(4000, C.DO_LAND_START), north(300)]
    for (const at of [1, 2, 3, 4]) expect(of(newWaypointPlace(mission, at, home)), `at ${at}`).toBeCloseTo(200, 2)
  })
  it('a return to launch is at home', () => expect(of(newWaypointPlace([north(100), north(300), here(C.RETURN_TO_LAUNCH)], 2, home))).toBeCloseTo(150, 2))
  it('past the last it goes on by half the last leg', () => {
    expect(of(newWaypointPlace([north(100), north(300)], 2, home))).toBeCloseTo(400, 2)
    expect(of(newWaypointPlace([north(100)], 1, home))).toBeCloseTo(150, 2)
  })
  it('without home, before the first goes back by half the first leg', () => {
    for (const none of [undefined, { lat: 0, lng: 0 }]) expect(of(newWaypointPlace([north(100), north(300)], 0, none))).toBeCloseTo(0, 2)
  })
  it('nowhere with nothing to go by', () => {
    expect(newWaypointPlace([], 0, undefined)).toBeUndefined()
    expect(newWaypointPlace([here(C.TAKEOFF)], 1, undefined)).toBeUndefined()
    expect(newWaypointPlace([north(100)], 1, undefined)).toBeUndefined()
  })
  it('goes the short way round', () => {
    const p = newWaypointPlace([newItem(C.WAYPOINT, { lat: 1, lng: 179 }), newItem(C.WAYPOINT, { lat: 1, lng: -177 })], 1, undefined)
    expect(p?.lng).toBeCloseTo(-179, 9)
  })
})
