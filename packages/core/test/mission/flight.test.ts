/**
 * Ports TP MissionSegmentizerTests.cs, MissionEstimateTests.cs, MissionProgressTests.cs and WPOverlay2Tests.cs: the lines
 * the map draws for a mission, against how ArduPilot flies it (AP_Mission, AC_WPNav, SplineCurve and Plane's update_loiter).
 */
import { describe, expect, it } from 'vitest'
import { MAV_CMD as Cmd } from '../../src/mavlink/generated/enums.ts'
import { estimateMission, flightSpeeds, missionLegs, type MissionEnd, type MissionEstimate } from '../../src/mission/estimate.ts'
import { loiterRadius, missionGraph } from '../../src/mission/flight.ts'
import { distance, type LatLngAlt } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { newItem } from '../../src/mission/items.ts'
import { DEFAULT_STYLE, legColumns, legTexts, markerStyle, missionOverlay, pathLength, readMissionStyle, segmentStyle, writeMissionStyle } from '../../src/mission/overlay.ts'
import { missionSegments, SEGMENT, type Segment } from '../../src/mission/segments.ts'
import type { VehicleClass } from '../../src/state/current-state.ts'
import { displayUnits, SI_UNITS } from '../../src/util/units.ts'

const PER_DEGREE = (6371000 * Math.PI) / 180
const near = (value: number, expected: number, within: number, what = '') =>
  expect(Math.abs(value - expected), `${what} ${value}, not ${expected}`).toBeLessThanOrEqual(within)

describe('MissionSegmentizerTests', () => {
  const at = (east: number, north: number, alt = 50): LatLngAlt =>
    ({ lat: 34 + north / PER_DEGREE, lng: -118 + east / PER_DEGREE / Math.cos((34 * Math.PI) / 180), alt })
  const home = at(0, 0, 600)
  const item = (command: number, east: number, north: number, p: Partial<MissionItem> = {}) => newItem(command, { ...at(east, north), ...p })
  // an item at 0, 0: here, or one whose position is ignored
  const here = (command: number, p1 = 0, p2 = 0) => newItem(command, { alt: 50, p1, p2 })
  const wp = (east: number, north: number) => item(Cmd.WAYPOINT, east, north)
  const build = (vehicle: VehicleClass, from: LatLngAlt | undefined, radius: number, ...items: MissionItem[]) => missionSegments(missionGraph(from, items), vehicle, radius)
  const copter = (...items: MissionItem[]) => build('Copter', home, 0, ...items)
  const plane = (...items: MissionItem[]) => build('Plane', home, 60, ...items)
  const isAlternate = (s: Segment) => (s.flags & SEGMENT.ALTERNATE) !== 0
  const joins = (s: Segment, from: LatLngAlt, to: LatLngAlt, within = 1) => s.path.length > 1 && distance(s.path[0]!, from) < within && distance(s.path.at(-1)!, to) < within
  const leg = (segments: Segment[], from: LatLngAlt, to: LatLngAlt) => {
    const found = segments.filter((s) => joins(s, from, to))
    expect(found, 'legs between the two points').toHaveLength(1)
    return found[0]!
  }
  const only = <T>(all: T[]): T => {
    expect(all).toHaveLength(1)
    return all[0]!
  }
  const circle = (segments: Segment[]) => only(segments.filter((s) => s.kind === 'loiter' && !isAlternate(s)))
  const splines = (segments: Segment[]) => segments.filter((s) => s.kind === 'spline')

  it('ATimedLoiterOnlyHasADirection', () => {
    expect([1, -1, 100].map((p3) => loiterRadius(item(Cmd.LOITER_TIME, 0, 0, { p1: 30, p3 }), 60))).toEqual([60, -60, 60])
  })
  it('ARadiusOfAMeterOrLessIsTheVehicles', () => {
    expect([80, -80, 1].map((p3) => loiterRadius(item(Cmd.LOITER_TURNS, 0, 0, { p3 }), 60))).toEqual([80, -80, 60])
    expect(loiterRadius(item(Cmd.LOITER_UNLIM, 0, 0, { p3: -1 }), 60)).toBe(-60)
    expect(loiterRadius(item(Cmd.LOITER_UNLIM, 0, 0), -60)).toBe(-60)
    expect(loiterRadius(item(Cmd.LOITER_TO_ALT, 0, 0, { p2: 90, p3: 5 }), 60)).toBe(90)
  })
  it('ReturningToLaunchIsDrawnToHome', () => {
    leg(copter(here(Cmd.TAKEOFF), wp(0, 200), here(Cmd.RETURN_TO_LAUNCH)), at(0, 200), home)
    // but not to 0, 0 while home isn't known, nor a takeoff from it
    for (const none of [undefined, { lat: 0, lng: 0, alt: 0 }])
      leg([only(build('Copter', none, 0, here(Cmd.TAKEOFF), wp(0, 200), wp(100, 200), here(Cmd.RETURN_TO_LAUNCH)))], at(0, 200), at(100, 200))
  })
  it('AnOutAndBackLoiterIsAWholeCircle', () => {
    // entered from home and left for it at the same point
    const segments = plane(here(Cmd.TAKEOFF), item(Cmd.LOITER_TURNS, 0, 500, { p1: 3 }), here(Cmd.RETURN_TO_LAUNCH))
    near(pathLength(circle(segments).path), 2 * Math.PI * 60, 4)
    leg(segments, home, at(0, 440))
    leg(segments, at(0, 440), home)
    // the first leg's dashes aren't the circle's
    expect(circle(segments).flags & SEGMENT.FROM_TAKEOFF).toBe(0)
  })
  it('ALoiterIsLeftTowardsHomeByAReturnToLaunch', () => {
    const segments = plane(wp(-500, 500), item(Cmd.LOITER_TURNS, 0, 500, { p1: 1 }), here(Cmd.RETURN_TO_LAUNCH))
    leg(segments, at(-500, 500), at(-60, 500))
    leg(segments, at(0, 440), home)
  })
  it('ALoiterWithNothingBeforeOrAfterIsACircle', () => {
    near(pathLength(circle(plane(item(Cmd.LOITER_UNLIM, 0, 500))).path), 2 * Math.PI * 60, 4)
    // Plane's own default, where its parameter is 0 or hasn't been read
    near(pathLength(circle(build('Plane', home, 0, item(Cmd.LOITER_UNLIM, 0, 500))).path), 2 * Math.PI * 60, 4)
  })
  it('ACopterCirclesFromTheEdge', () => {
    let segments = copter(wp(0, 0), item(Cmd.LOITER_TURNS, 0, 200, { p1: 2, p3: 50 }), wp(0, 400))
    near(pathLength(circle(segments).path), 2 * Math.PI * 50, 4)
    leg(segments, at(0, 0), at(0, 150))
    // whole turns end where they started
    leg(segments, at(0, 150), at(0, 400))
    // clockwise by a quarter from the south is the west
    leg(copter(wp(0, 0), item(Cmd.LOITER_TURNS, 0, 200, { p1: 1.25, p3: 50 }), wp(0, 400)), at(-50, 200), at(0, 400))
    // no radius is turning on the spot, and the other loiters hover
    segments = copter(wp(0, 0), item(Cmd.LOITER_TURNS, 0, 200, { p1: 1 }), item(Cmd.LOITER_TIME, 100, 200, { p1: 9, p3: 50 }))
    expect(segments.some((s) => s.kind === 'loiter')).toBe(false)
    leg(segments, at(0, 0), at(0, 200))
    leg(segments, at(0, 200), at(100, 200))
  })
  it('ATakeoffAfterLandingOnTheSpotLeavesFromThere', () => {
    const segments = copter(here(Cmd.TAKEOFF), wp(0, 100), here(Cmd.LAND), here(Cmd.TAKEOFF), wp(100, 100))
    expect(leg(segments, at(0, 100), at(100, 100)).flags & SEGMENT.FROM_TAKEOFF).not.toBe(0)
    leg(segments, home, at(0, 100))
    expect(segments).toHaveLength(2)
  })
  it('ATakeoffInTheAirClimbsWhereItIs', () => {
    // ArduPilot ignores its position, so the next leg is from the waypoint before
    const segments = copter(here(Cmd.TAKEOFF), wp(0, 100), here(Cmd.TAKEOFF), wp(100, 100))
    leg(segments, home, at(0, 100))
    leg(segments, at(0, 100), at(100, 100))
    expect(segments).toHaveLength(2)
  })
  it('AMissionThatJumpsBackToItsTakeoff', () => {
    // from the air it only climbs, then goes on to the first waypoint; landed elsewhere, it takes off from home the first
    // time and from there after
    for (const last of [Cmd.WAYPOINT, Cmd.LAND]) {
      const segments = copter(here(Cmd.TAKEOFF), wp(0, 100), item(last, 100, 100), here(Cmd.DO_JUMP, 1, -1))
      expect(isAlternate(leg(segments, home, at(0, 100)))).toBe(false)
      expect(isAlternate(leg(segments, at(100, 100), at(0, 100)))).toBe(true)
      expect(segments).toHaveLength(3)
    }
  })
  const edges = (...items: MissionItem[]) => missionGraph(home, items).edges.map((e) => `${e.from.index}-${e.to.index}${e.repeat === undefined ? '' : ' jump'}`).sort()
  it('JumpsAreFollowedThroughOtherJumps', () => {
    // 3 jumps to 5, which jumps on to 1 and never falls through to 6
    expect(edges(wp(0, 0), wp(0, 100), here(Cmd.DO_JUMP, 5, 2), wp(100, 100), here(Cmd.DO_JUMP, 1, -1), wp(200, 0))).toEqual(['0-1', '1-0 jump', '1-3', '3-0 jump'])
  })
  it('AJumpAfterOneThatNeverEndsIsNotReached', () => {
    expect(edges(wp(0, 0), wp(0, 100), here(Cmd.DO_JUMP, 1, -1), here(Cmd.DO_JUMP, 5, 1), wp(100, 100))).toEqual(['0-1', '1-0 jump'])
  })
  it('JumpsThatGoRoundEachOtherEnd', () => {
    expect(edges(wp(0, 0), here(Cmd.DO_JUMP, 3, -1), here(Cmd.DO_JUMP, 2, 5), here(Cmd.DO_JUMP_TAG, 7, 1), wp(0, 9))).toHaveLength(1)
  })
  it('AHairpinSplineDoesNotBalloon', () => {
    // in and out the same way, whose tangents cancel as vectors
    const spline = only(splines(copter(wp(0, 0), wp(0, 1000), item(Cmd.SPLINE_WAYPOINT, 50, 1000), wp(50, 0))))
    expect(Math.max(...spline.path.map((p) => p.lat))).toBeLessThan(at(0, 1060).lat)
  })
  it('ASplineFromATakeoffIgnoresHomesAltitude', () => {
    // home's is above the sea, the waypoints' above home
    const [low, high] = [0, 3000].map((alt) => splines(build('Copter', at(0, 0, alt), 0, here(Cmd.TAKEOFF), wp(0, 100), item(Cmd.SPLINE_WAYPOINT, 100, 100), item(Cmd.SPLINE_WAYPOINT, 100, 0)))) as [Segment[], Segment[]]
    expect(low).toHaveLength(2)
    low.forEach((s, i) => s.path.forEach((p, j) => near(distance(p, high[i]!.path[j]!), 0, 0.01)))
  })
  it('EveryWayOnFromASplineIsDrawn', () => {
    // on to the return to launch, which it stops for, or back to the start, which it doesn't
    const found = splines(copter(wp(0, 0), item(Cmd.SPLINE_WAYPOINT, 0, 100), here(Cmd.DO_JUMP, 1, 1), here(Cmd.RETURN_TO_LAUNCH)))
    expect(found.map(isAlternate)).toEqual([false, true])
  })
  it('AVehicleStopsForADelayBetweenSplines', () => {
    const first = (...items: MissionItem[]) => pathLength(splines(copter(...items))[0]!.path)
    // straight, as with nothing after it
    near(first(wp(0, 0), item(Cmd.SPLINE_WAYPOINT, 0, 100), here(Cmd.DELAY, 5), item(Cmd.SPLINE_WAYPOINT, 100, 100)), 100, 0.1)
    expect(first(wp(0, 0), item(Cmd.SPLINE_WAYPOINT, 0, 100), item(Cmd.SPLINE_WAYPOINT, 100, 100))).toBeGreaterThan(101)
  })
  it('AnArcEndsAtItsWaypoint', () => {
    for (const p1 of [3, -3, 90, 180, -270, 355, 540, 3000]) {
      const arc = only(copter(wp(0, 0), item(Cmd.ARC_WAYPOINT, 3000, 4000, { p1 })))
      expect(arc.kind).toBe('arc')
      expect(joins(arc, at(0, 0), at(3000, 4000), 0.1), `angle ${p1}`).toBe(true)
    }
    // clockwise from south to north goes round by the west
    const half = only(copter(wp(0, 0), item(Cmd.ARC_WAYPOINT, 0, 100, { p1: 180 })))
    near(distance(half.midpoint!, at(-50, 50)), 0, 1)
    near(pathLength(half.path), Math.PI * 50, 1)
  })
  it('AnArcWithoutAnAngleIsStraight', () => {
    for (const p1 of [0, 0.5, 360, -720, NaN, Infinity]) expect(only(copter(wp(0, 0), item(Cmd.ARC_WAYPOINT, 0, 100, { p1 }))).kind, `angle ${p1}`).toBe('straight')
  })
  it('StackedLoitersKeepTheWaysIntoEach', () => {
    // up in the same circle, then back to the second one from further on
    const segments = plane(wp(0, 0), item(Cmd.LOITER_TO_ALT, 0, 500, { p2: 80 }), item(Cmd.LOITER_TO_ALT, 0, 500, { p2: 80 }), wp(500, 500), here(Cmd.DO_JUMP, 2, 1), here(Cmd.RETURN_TO_LAUNCH))
    circle(segments)
    leg(segments, at(0, 0), at(0, 420))
    leg(segments, at(80, 500), at(500, 500))
  })
  it('ADifferentRadiusIsAnotherCircle', () => {
    const circles = plane(item(Cmd.LOITER_TURNS, 0, 500, { p1: 1, p3: 80 }), item(Cmd.LOITER_TURNS, 0, 500, { p1: 1, p3: 150 }))
      .filter((s) => s.kind === 'loiter' && !isAlternate(s)).map((s) => pathLength(s.path)).sort((a, b) => a - b)
    expect(circles).toHaveLength(2)
    near(circles[0]!, 2 * Math.PI * 80, 5)
    near(circles[1]!, 2 * Math.PI * 150, 9)
  })
})

describe('MissionEstimateTests', () => {
  const home = { lat: 0.0000001, lng: 10, alt: 600 }
  // round a 60 m circle
  const round = 2 * Math.PI * 60
  const at = (east: number, north: number, command: number = Cmd.WAYPOINT, p: Partial<MissionItem> = {}) =>
    newItem(command, { lat: north / PER_DEGREE, lng: 10 + east / PER_DEGREE, alt: 50, ...p })
  const here = (command: number, p1 = 0, p2 = 0) => newItem(command, { alt: 50, p1, p2 })
  const takeoff = here(Cmd.TAKEOFF)
  const rtl = here(Cmd.RETURN_TO_LAUNCH)
  // ArduPilot's defaults, but for these
  const known = (vehicle: VehicleClass, params: Record<string, number> = {}) => flightSpeeds(vehicle, 60, (n) => params[n])
  const plane = (...items: MissionItem[]) => estimateMission(home, items, known('Plane'))
  const copter = (...items: MissionItem[]) => estimateMission(home, items, known('Copter'))
  const isAbout = (expected: number, e: MissionEstimate, end: MissionEnd = 'done') => {
    near(e.meters, expected, Math.max(3, expected * 0.003))
    expect(e.end).toBe(end)
  }

  it('FromHomeAndBackWhetherOrNotItHasATakeoff', () => {
    const there = 2000 + Math.SQRT2 * 1000
    isAbout(there, copter(takeoff, at(1000, 0), at(1000, 1000), rtl))
    isAbout(there, copter(at(1000, 0), at(1000, 1000), rtl))
    // without one that is known, from the first waypoint
    isAbout(1000, estimateMission({ lat: 0, lng: 0, alt: 0 }, [at(1000, 0), at(1000, 1000), rtl], known('Copter')))
    isAbout(0, copter())
  })
  it('HeightIsNotDistance', () => {
    isAbout(2000, copter(takeoff, at(1000, 0, Cmd.WAYPOINT, { alt: 900 }), at(2000, 0, Cmd.WAYPOINT, { alt: 20 })))
  })
  it('ALoitersTurnsAndTheWayRoundToLeaveIt', () => {
    // into the circle's west side, five times round, and on from its east side
    isAbout(2000 - 120 + 5.5 * round, plane(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 5 }), at(2000, 0)))
    // at the end of the mission there is nothing to turn to
    isAbout(1000 - 60 + 5 * round, plane(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 5 })))
    // a copter goes on from where it came to the circle, and stays in place without a radius
    isAbout(1000 - 30 + 2 * 2 * Math.PI * 30 + 1030, copter(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 2, p3: 30 }), at(2000, 0)))
    isAbout(2000, copter(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 2 }), at(2000, 0)))
  })
  it('ALoiterForATimeIsAtTheCruiseSpeed', () => {
    const loiter = at(1000, 0, Cmd.LOITER_TIME, { p1: 100 })
    // 100 s at 12 m/s is 3.18 times round, so 3.5 to leave on the far side
    let e = plane(takeoff, loiter, at(2000, 0))
    isAbout(2000 - 120 + 3.5 * round, e)
    near(e.seconds, (2000 - 120 + 3.5 * round) / 12, 1)
    // or the mission's: 25 m/s is 6.63
    e = plane(takeoff, here(Cmd.DO_CHANGE_SPEED, 0, 25), loiter, at(2000, 0))
    isAbout(2000 - 120 + 7.5 * round, e)
    near(e.seconds, (2000 - 120 + 7.5 * round) / 25, 1)
    // a copter waits
    e = copter(takeoff, loiter, at(2000, 0))
    isAbout(2000, e)
    near(e.seconds, 50 / 2.5 + 200 + 100, 1)
    // and a plane circles where it is for one without a position
    isAbout(1000 + 1200, plane(takeoff, at(1000, 0), here(Cmd.LOITER_TIME, 100)))
  })
  it('ALoiterToAHeightIsForWhatIsLeftToClimb', () => {
    // 1000 m up at 5 m/s is 200 s, or 2400 m, of which 940 are on the way
    isAbout(2400, plane(takeoff, at(1000, 0, Cmd.LOITER_TO_ALT, { alt: 1050 })))
    // there by the time it arrives: just the way round to leave
    isAbout(2000 - 120 + 0.5 * round, plane(takeoff, at(1000, 0, Cmd.LOITER_TO_ALT, { alt: 100 }), at(2000, 0)))
  })
  it('LoitersOnTheSameCircleGoOnFromOneToTheNext', () => {
    // as an autoland's are: no leaving the first for the second
    isAbout(2000 - 120 + 3.5 * round, plane(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 1 }), at(1000, 0, Cmd.LOITER_TURNS, { p1: 2 }), at(2000, 0)))
  })
  it('JumpsAreFlownAsOftenAsTheySay', () => {
    // out to 2000, then back to 1000 and out again three times
    isAbout(2000 + 3 * 2000 + 2000, copter(takeoff, at(1000, 0), at(2000, 0), here(Cmd.DO_JUMP, 2, 3), rtl))
    // forever: once back, and it says so
    isAbout(3000, copter(takeoff, at(1000, 0), at(2000, 0), here(Cmd.DO_JUMP, 2, -1), rtl), 'repeating')
    // by a tag, and nowhere
    isAbout(4000, copter(takeoff, here(Cmd.JUMP_TAG, 7), at(1000, 0), at(2000, 0), here(Cmd.DO_JUMP_TAG, 7, 1), here(Cmd.DO_JUMP, 99, 1)))
  })
  it('OneThatNeverEndsSaysSo', () => {
    isAbout(1000 - 60 + round, plane(takeoff, at(1000, 0, Cmd.LOITER_UNLIM), at(2000, 0)), 'circling')
    const items = Array.from({ length: 500 }, (_, i) => at((i + 1) * 10, 0))
    const start = performance.now()
    expect(copter(...items, here(Cmd.DO_JUMP, 1, 30000)).end).toBe('unknown')
    expect(performance.now() - start).toBeLessThan(3000)
  })
  it('NothingIsFlownAfterLandingOrTheReturnHome', () => {
    isAbout(1000, copter(takeoff, at(1000, 0, Cmd.LAND), at(5000, 0)))
    isAbout(2000, copter(takeoff, at(1000, 0), rtl, at(5000, 0)))
    // but for a takeoff
    isAbout(1500, copter(takeoff, at(1000, 0, Cmd.LAND), takeoff, at(1500, 0)))
  })
  it('APlanesReturnGoesOnToTheLanding', () => {
    const items = [takeoff, at(1000, 0), rtl, at(0, 1000, Cmd.DO_LAND_START), at(0, 1000), at(0, 500, Cmd.LAND)]
    const land = (autoland?: number) => estimateMission(home, items, known('Plane', autoland === undefined ? {} : { RTL_AUTOLAND: autoland }))
    isAbout(2000, land(0))
    isAbout(3500, land(1))
    isAbout(3500, land())
    isAbout(1000 + Math.SQRT2 * 1000 + 500, land(2))
    // a copter's doesn't
    isAbout(2000, copter(...items))
  })
  it('ACoptersClimbsAndWaitsTakeTime', () => {
    // up 50 m, 1000 m out, up to 15 m for the return (there already), back, 5 s over home, down 40 m and the last 10
    near(copter(takeoff, at(1000, 0), rtl).seconds, 50 / 2.5 + 100 + 100 + 5 + 40 / 1.5 + 10 / 0.5, 1)
    // 400 m up takes longer than the 1000 m it is over
    near(copter(takeoff, at(1000, 0, Cmd.WAYPOINT, { alt: 450 })).seconds, 50 / 2.5 + 400 / 2.5, 1)
    // a wait at a waypoint, one on its own, and two turns on the spot at 20 degrees a second
    near(copter(takeoff, at(1000, 0, Cmd.WAYPOINT, { p1: 30 }), here(Cmd.DELAY, 45), at(2000, 0, Cmd.LOITER_TURNS, { p1: 2 })).seconds, 50 / 2.5 + 100 + 30 + 45 + 100 + 36, 1)
    // a circle no faster than half its acceleration allows: 6.1 m/s round 30 m
    near(copter(takeoff, at(1000, 0, Cmd.LOITER_TURNS, { p1: 1, p3: 30 })).seconds, 50 / 2.5 + 97 + (2 * Math.PI * 30) / Math.sqrt(0.5 * 2.5 * 30), 1)
    // a landing: there at its height, then down
    near(copter(takeoff, at(1000, 0, Cmd.LAND, { alt: 0 })).seconds, 50 / 2.5 + 100 + 40 / 1.5 + 10 / 0.5, 1)
  })
  it('APlaneClimbsOnItsWay', () => {
    near(plane(takeoff, at(1000, 0, Cmd.WAYPOINT, { alt: 300 }), rtl).seconds, 2000 / 12, 1)
    // but a quadplane straight up, and down
    near(plane(here(Cmd.VTOL_TAKEOFF), at(1000, 0, Cmd.VTOL_LAND, { alt: 0 })).seconds, 50 / 2.5 + 1000 / 12 + 44 / 1.5 + 6 / 0.5, 1)
  })
  it('TheSpeedsAreTheVehiclesByAnyOfTheirNames', () => {
    const seconds = (vehicle: VehicleClass, params: Record<string, number>) => estimateMission(home, [at(1000, 0, Cmd.WAYPOINT, { alt: 0 })], known(vehicle, params)).seconds
    near(seconds('Plane', { AIRSPEED_CRUISE: 25 }), 1000 / 25, 0.5)
    near(seconds('Plane', { TRIM_ARSPD_CM: 1800 }), 1000 / 18, 0.5)
    near(seconds('Copter', { WP_SPD: 5 }), 1000 / 5, 0.5)
    near(seconds('Copter', { WPNAV_SPEED: 800 }), 1000 / 8, 0.5)
    // a rover's cruise where its own for waypoints is 0
    near(seconds('Rover', { WP_SPEED: 0, CRUISE_SPEED: 3 }), 1000 / 3, 0.5)
    near(seconds('Rover', {}), 1000 / 2, 0.5)
    // the mission's, then the vehicle's own again for the return
    near(plane(here(Cmd.DO_CHANGE_SPEED, 0, 20), at(1000, 0), rtl).seconds, 1000 / 20 + 1000 / 12, 1)
  })
  it('TheLandingIsTheNearestOneEvenWithoutAPositionOfItsOwn', () => {
    // the first starts at its next waypoint, 5 km off, the second 1 km from home
    isAbout(3500, plane(takeoff, at(1000, 0), rtl, here(Cmd.DO_LAND_START), at(0, -5000), at(0, -4500, Cmd.LAND), here(Cmd.DO_LAND_START), at(0, 1000), at(0, 500, Cmd.LAND)))
  })
})

const HOME = { lat: 34, lng: -118, alt: 600 }
const north = (meters: number, command: number = Cmd.WAYPOINT, p1 = 0) => newItem(command, { lat: 34 + meters / PER_DEGREE, lng: -118, alt: 50, p1 })
const here = (command: number, p1 = 0, p2 = 0) => newItem(command, { alt: 50, p1, p2 })

describe('MissionProgressTests', () => {
  const mission = [here(Cmd.TAKEOFF), north(100), north(5000, Cmd.DO_SET_ROI), north(300), north(4000, Cmd.DO_LAND_START), north(600), here(Cmd.RETURN_TO_LAUNCH)]
  const rounded = (legs: number[]) => legs.map((a) => Math.round(a / 5) * 5)
  it('EachLegIsFromThePointBefore', () => {
    const { legs, along } = missionLegs(HOME, mission, 4)
    expect(rounded(legs)).toEqual([0, 100, 200, 300, 600])
    near(along, 300, 2)
  })
  it('AWaypointWithoutAPositionIsAtTheLastPoint', () => {
    expect(missionLegs(HOME, mission, 1).along).toBe(0)
    near(missionLegs(HOME, mission, 3).along, 100, 1)
    near(missionLegs(HOME, mission, 7).along, 1200, 5)
  })
  it('WithoutHomeItStartsAtTheFirstPoint', () => {
    const { legs, along } = missionLegs({ lat: 0, lng: 0, alt: 0 }, mission, 6)
    expect(rounded(legs)).toEqual([0, 200, 300])
    near(along, 500, 3)
    expect(missionLegs(undefined, [], 0).legs).toEqual([])
  })
})

describe('WPOverlay2Tests', () => {
  const build = (vehicle: VehicleClass, ...items: MissionItem[]) => missionOverlay(HOME, items, { vehicle, wpRadius: 30, loiterRadius: 60, units: SI_UNITS })
  it('TheDistanceIsOfWhatIsFlownOnce', () => {
    near(build('Copter', here(Cmd.TAKEOFF), north(1000), north(2000), here(Cmd.DO_JUMP, 2, 3), north(3000), here(Cmd.RETURN_TO_LAUNCH)).length, 6000, 10)
    // with the loiter once round, entered and left 60 m short of its center
    near(build('Plane', here(Cmd.TAKEOFF), north(1000, Cmd.LOITER_TURNS, 5), here(Cmd.RETURN_TO_LAUNCH)).length, 2 * 940 + 2 * Math.PI * 60, 10)
  })
  it('EveryLegCanBeSplitAndNamesWhatItIsBefore', () => {
    expect(build('Copter', here(Cmd.TAKEOFF), north(1000), north(2000), here(Cmd.RETURN_TO_LAUNCH)).inserts.map((i) => i.before)).toEqual([2, 3, 4])
    // too short for one
    expect(build('Copter', north(0), north(20)).inserts).toEqual([])
  })
  it('LinesThatLookTheSameShareAPen', () => {
    const styles = build('Copter', north(0), north(1000), north(2000), here(Cmd.DO_JUMP, 1, 1)).segments.map((s) => segmentStyle(s))
    expect(styles).toHaveLength(3)
    expect(styles[0]).toEqual(styles[1])
    expect(styles[2]).toEqual({ color: 'yellow', width: 2, dash: 'Dash', arrow: true })
  })
  it('AnRoiThatIsCanceledIsNowhere', () => {
    const items = [north(1000), here(Cmd.DO_SET_ROI), north(2000)]
    expect(build('Copter', ...items).markers.map((m) => m.label)).toEqual(['H', '1', '3'])
    expect(legColumns(HOME, items, () => undefined).map((l) => l !== undefined)).toEqual([true, false, true])
  })
  it('AStyleFileEditedByHandStillDraws', () => {
    expect(readMissionStyle('')).toBeUndefined()
    expect(readMissionStyle('not a style')).toBeUndefined()
    const style = readMissionStyle('{"SegmentRules":[null,{"StrokeColor":"#FF8000","StrokeWidth":-3},{"StrokeColor":"oragne"}],"MarkerRules":null}')!
    expect([style.segments.length, style.markers.length]).toEqual([2, 0])
    // neither a color nor a width that can't be drawn
    expect(segmentStyle({ kind: 'straight', flags: 0 }, style)).toMatchObject({ color: '#ff8000', width: 3 })
  })
  it('ASavedStyleComesBack', () => {
    const style = { ...DEFAULT_STYLE, segments: DEFAULT_STYLE.segments.map((r, i) => (i === 0 ? { ...r, arrow: false, color: '#01020328' } : r)) }
    const file = writeMissionStyle(style)
    expect(JSON.parse(file)).toMatchObject({ SegmentRules: { 0: { StrokeColor: '#28010203', ShowArrow: false }, 1: { RequiredFlags: 'Alternate', DashStyle: 'Dash' } }, MarkerRules: { 1: { Filter: 'Loiters' } } })
    expect(readMissionStyle(file)).toEqual(style)
  })
})

describe('the markers and the columns of the table', () => {
  it('say what each is', () => {
    const { markers } = missionOverlay(HOME, [north(100), north(200, Cmd.DO_SET_ROI), here(Cmd.JUMP_TAG, 5), north(300, Cmd.LOITER_TURNS), north(400, Cmd.DO_LAND_START)],
      { vehicle: 'Plane', wpRadius: 30, loiterRadius: -80, units: displayUnits({ altunits: 'Feet' }) })
    expect(markers.map((m) => [m.label, m.number, m.tooltip, m.radius, m.draggable])).toEqual([
      ['H', 0, 'Alt: 1969 (MSL)', 0, true], ['1', 1, 'Alt: 164 (Rel)', 30, true], ['4', 4, 'Alt: 164 (Rel)', 80, true],
      ['T5', 4, undefined, 0, false], ['LS', 5, undefined, 0, true], ['2', 2, 'ROI: 2', 0, true],
    ])
    expect(markerStyle(Cmd.DO_SET_ROI)).toEqual({ marker: 'purple', circle: 'transparent' })
    expect(markerStyle(Cmd.WAYPOINT)).toEqual({ marker: 'green', circle: '#ffffff40' })
  })
  it('have the leg from the point before, but for an ROI', () => {
    const items = [north(100), north(9000, Cmd.DO_SET_ROI), { ...north(200), alt: 150 }, north(200), { ...north(0), frame: 10 }, here(Cmd.RETURN_TO_LAUNCH)]
    const texts = (ground: (lat: number, lng: number) => number | undefined) => legColumns(HOME, items, ground).map((l) => Object.values(legTexts(l, SI_UNITS)).join(' '))
    expect(texts(() => 600)).toEqual(['50.0 26.6 111.8 0', '   ', '100.0 45.0 141.4 0', expect.stringMatching(/^-Infinity|^-∞/) as string, '0.0 0.0 200.0 180', '   '])
    expect(texts(() => undefined)[4]).toBe('   180')
    expect(legColumns(undefined, items, () => 600)[0]).toBeUndefined()
  })
})
