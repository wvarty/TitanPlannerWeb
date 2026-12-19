/** Ports TP TerrainProfileTests.cs (MissionProfileTests). */
import { describe, expect, it } from 'vitest'
import { MAV_CMD as Cmd } from '../../src/mavlink/generated/enums.ts'
import { fenceAreas, fenceFrom, fenceState, isLimitEnforced, type Fence } from '../../src/mission/fence-check.ts'
import { distanceOf } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { newItem } from '../../src/mission/items.ts'
import { axisText, conflictRuns, missionProfile, niceStep, plotRange, profileAt, routeDistanceText, type Ground, type MissionProfile } from '../../src/mission/profile.ts'
import { displayUnits, SI_UNITS } from '../../src/util/units.ts'

// home at 1N 1E and 100 m (0,0 means "no position" to a mission); 0.01 degrees of longitude is about 1113 m
const O = 1
const LEG = 0.01
const HOME = { lat: O, lng: O, alt: 100 }
const flat: Ground = () => 100
const at = (command: number, lat: number, lng: number, alt: number, p: Partial<MissionItem> = {}) => newItem(command, { lat, lng, alt, ...p })
// an item east of home by lng degrees
const item = (command: number, lng: number, alt: number, frame = 3) => at(command, O, O + lng, alt, { frame })
const wp = (lng: number, alt: number, frame = 3) => item(Cmd.WAYPOINT, lng, alt, frame)
const takeoff = (alt: number) => item(Cmd.TAKEOFF, 0, alt)
const rally = (lat: number, lng: number, alt: number) => at(Cmd.RALLY_POINT, lat, lng, alt)
const build = (mission: MissionItem[], { ground = flat, home = HOME, vertical = true, ...more }: { ground?: Ground; home?: typeof HOME | undefined; vertical?: boolean; rally?: MissionItem[]; fence?: Fence } = {}) =>
  missionProfile({ home, mission, vehicle: vertical ? 'Copter' : 'Plane', ...more }, ground)!
const labels = (points: { label: string }[]) => points.map((p) => p.label).join()
const near = (v: number, expected: number, within: number) => expect(Math.abs(v - expected), `${v}, not ${expected}`).toBeLessThanOrEqual(within)
const last = (p: MissionProfile) => p.samples.at(-1)!
const fence = (params: Record<string, number>, areas?: Fence['areas']) => fenceFrom((n) => params[n], undefined, areas)
const square = (half: number, east = 0) => [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([n, e]) => at(Cmd.FENCE_POLYGON_VERTEX_INCLUSION, O + n! * half, O + east + e! * half, 0, { p1: 4 }))

describe('MissionProfileTests', () => {
  it('RelativeItemsClimbInAStraightLineFromHome', () => {
    const p = build([wp(LEG, 50)])
    near(p.length, 1113, 5)
    expect(labels(p.waypoints)).toBe('H,1')
    near(p.samples[0]!.altitude, 100, 0.01)
    near(last(p).altitude, 150, 0.01)
    near(profileAt(p, p.length / 2).altitude, 125, 0.5)
    expect(p.groundComplete).toBe(true)
  })
  it('AbsoluteItemsUseTheirAltitudeAsIs', () => near(last(build([wp(LEG, 300, 0)])).altitude, 300, 0.01))
  it('TakeoffClimbsVerticallyAtHome', () => {
    const p = build([takeoff(30), wp(LEG, 30)])
    near(p.samples[1]!.distance, 0, 1e-9)
    near(p.samples[1]!.altitude, 130, 0.01)
    near(last(p).altitude, 130, 0.01)
  })
  // the ground climbs 100 m per leg eastwards
  const slope: Ground = (_, lng) => 100 + ((lng - O) / LEG) * 100
  it('TerrainFrameLegsHoldTheirHeightAboveARisingGround', () => {
    const p = build([takeoff(40), wp(LEG, 40, 10), wp(2 * LEG, 40, 10)], { ground: slope })
    const second = p.samples.filter((s) => s.distance > 1114)
    expect(second.length).toBeGreaterThan(10)
    for (const s of second) near(s.altitude - s.ground, 40, 0.5)
    near(last(p).altitude, 340, 0.5)
  })
  it('AHillAboveTheRouteIsAConflict', () => {
    // a 200 m hill in the middle of the leg
    const p = build([takeoff(50), wp(LEG, 50)], { ground: (_, lng) => (Math.abs(lng - O - LEG / 2) < LEG / 10 ? 300 : 100) })
    near(p.conflict!.meters, 150, 0.5)
    near(p.conflict!.distance, p.length / 2, p.length / 10)
    near(p.clearance!.meters, -150, 0.5)
    const runs = conflictRuns(p)
    expect(runs).toHaveLength(1)
    near(p.samples[runs[0]![0]]!.distance, p.length * 0.4, p.length * 0.01)
  })
  it('TheClimbFromHomeAndTheGlideInDoNotSetTheMinimumClearance', () => {
    // no takeoff item, so the route climbs from home on a slope, and a plane glides down to land
    const p = build([wp(LEG, 50), wp(2 * LEG, 50), item(Cmd.LAND, 3 * LEG, 0)], { vertical: false })
    near(p.clearance!.meters, 50, 0.01)
    near(p.clearance!.distance, 1113 * 1.5, 1113 * 0.6)
    expect(p.conflict).toBeUndefined()
  })
  it('AHillInTheGlideIsStillAConflict', () => {
    const p = build([takeoff(50), wp(LEG, 50), wp(2 * LEG, 50), item(Cmd.LAND, 3 * LEG, 0)], { vertical: false, ground: (_, lng) => (Math.abs(lng - O - 2.5 * LEG) < LEG / 10 ? 200 : 100) })
    near(p.conflict!.distance, 1113 * 2.5, 1113 * 0.2)
    near(p.clearance!.meters, 50, 0.01)
  })
  it('ClearanceNextToHomeAndTheLandingDoesNotCount', () => {
    const p = build([takeoff(50), wp(LEG, 50), item(Cmd.LAND, 2 * LEG, 0)], { ground: () => 105 })
    expect(p.conflict).toBeUndefined()
    near(p.clearance!.meters, 50, 0.5)
  })
  it('HomeSitsOnTheTerrainWhateverAltitudeItReports', () => {
    // a simulator's home at 0 m, over ground 300 m up
    const p = build([takeoff(50), wp(LEG, 50)], { home: { ...HOME, alt: 0 }, ground: () => 300 })
    near(p.waypoints[0]!.altitude, 300, 0.01)
    near(last(p).altitude, 350, 0.01)
    expect(p.conflict).toBeUndefined()
  })
  it('HomesReportedAltitudeStandsInUntilTheTerrainLoads', () => {
    const p = build([takeoff(50), wp(LEG, 50)], { home: { ...HOME, alt: 250 }, ground: () => NaN })
    near(p.waypoints[0]!.altitude, 250, 0.01)
    near(last(p).altitude, 300, 0.01)
    expect(p.groundComplete).toBe(false)
  })
  it('AMultirotorLandsStraightDownAndAPlaneGlidesIn', () => {
    const items = [takeoff(50), wp(LEG, 50), item(Cmd.LAND, 2 * LEG, 0)]
    const copter = build(items)
    const before = copter.samples.at(-2)!
    near(last(copter).distance, before.distance, 1e-9)
    near(before.altitude, 150, 0.01)
    near(last(copter).altitude, 100, 0.01)
    const plane = build(items, { vertical: false })
    near(profileAt(plane, plane.length * 0.75).altitude, 125, 0.5)
    near(last(plane).altitude, 100, 0.01)
  })
  it('ReturnToLaunchFliesBackHome', () => {
    const p = build([takeoff(50), wp(LEG, 50), newItem(Cmd.RETURN_TO_LAUNCH)])
    near(p.length, 2 * 1113, 10)
    expect(p.waypoints.at(-1)!.label).toBe('RTL')
    near(last(p).altitude, 150, 0.01)
  })
  it('CommandsWithoutAPlaceAreSkipped', () => {
    expect(labels(build([takeoff(50), newItem(Cmd.DO_CHANGE_SPEED), wp(LEG, 50)]).waypoints)).toBe('H,1,3')
  })
  it('GroundStillLoadingLeavesTheProfileIncomplete', () => {
    const p = build([takeoff(50), wp(LEG, 50)], { ground: (_, lng) => (lng - O > LEG / 2 ? NaN : 100) })
    expect([p.groundComplete, last(p).ground]).toEqual([false, NaN])
    near(last(p).altitude, 150, 0.01)
  })
  it('WithoutHomeTheRouteStartsAtTheFirstPlace', () => {
    const p = build([wp(0, 50), wp(LEG, 80)], { home: { lat: 0, lng: 0, alt: 0 } })
    expect(labels(p.waypoints)).toBe('1,2')
    // relative to the ground there
    near(p.samples[0]!.altitude, 150, 0.01)
    near(last(p).altitude, 180, 0.01)
  })
  it('AMissionWithNoRouteHasNoProfile', () => {
    expect(build([])).toBeUndefined()
    expect(build([takeoff(50)])).toBeUndefined()
  })
  it('RallyPointsSitAtTheRoutesNearestPoint', () => {
    // 0.002 degrees (about 221 m) north of the middle of the leg
    const p = build([wp(LEG, 50)], { rally: [item(Cmd.DO_SET_SERVO, 0, 0), rally(O + 0.002, O + LEG / 2, 30)] })
    expect([p.rallyChain, labels(p.rallyPoints)]).toEqual([false, 'R2'])
    const r = p.rallyPoints[0]!
    near(r.distance, p.length / 2, 5)
    near(r.offRoute, 221, 3)
    near(r.altitude, 130, 0.01)
    near(r.altitude - r.ground, 30, 0.01)
  })
  it('WithoutAMissionTheGroundRunsThroughTheRallyPoints', () => {
    const p = build([], { rally: [rally(O, O + LEG, 30), rally(O, O + 2 * LEG, 120)], ground: slope })
    expect(p.rallyChain).toBe(true)
    near(p.length, 2226, 10)
    near(p.rallyPoints[0]!.distance, 1113, 5)
    near(p.rallyPoints[1]!.distance, 2226, 10)
    expect(p.samples.every((s) => Number.isNaN(s.altitude))).toBe(true)
    near(last(p).ground, 300, 0.5)
    // R1 is 130 m over ground at 200, R2 220 m over ground at 300: the lowest is R2's
    near(p.clearance!.meters, -80, 0.5)
    expect(p.conflict).toBeUndefined()
  })
  it('PointsAboveTheCeilingAreOutsideTheFence', () => {
    const p = build([takeoff(50), wp(LEG, 80), wp(2 * LEG, 120), item(Cmd.LAND, 2 * LEG, 0)], { fence: fence({ FENCE_TYPE: 1, FENCE_ALT_MAX: 100, FENCE_ENABLE: 1, FENCE_ACTION: 1 }) })
    near(p.ceiling, 200, 0.01)
    expect(p.outsideFence.map((w) => [w.label, w.breaches])).toEqual([['3', ['above the ceiling']]])
  })
  it('TheFloorCountsOnceTheRouteHasBeenAboveIt', () => {
    // the takeoff to 10 m is under the floor before it has armed; the last waypoint is under it after
    const p = build([takeoff(10), wp(LEG, 50), wp(2 * LEG, 10)], { fence: fence({ FENCE_TYPE: 8, FENCE_ALT_MIN: 20, FENCE_ENABLE: 1, FENCE_ACTION: 1 }) })
    expect(p.outsideFence.map((w) => [w.label, w.breaches])).toEqual([['3', ['below the floor']]])
  })
  it('TheRouteCrossesTheCircleOutAndBackIn', () => {
    const p = build([wp(LEG, 50), wp(2 * LEG, 50), wp(LEG / 2, 50)], { fence: fence({ FENCE_TYPE: 2, FENCE_RADIUS: 1500, FENCE_ENABLE: 1, FENCE_ACTION: 1 }) })
    expect(p.circleCrossings).toHaveLength(2)
    near(p.circleCrossings[0]!, 1500, 5)
    near(p.circleCrossings[1]!, 2226 + (2226 - 1500), 10)
    expect(p.outsideFence.map((w) => [w.label, w.breaches])).toEqual([['2', ['outside the circle']]])
  })
  it('AFenceThatIsOffDrawsItsLimitsButFlagsNothing', () => {
    const f = fence({ FENCE_TYPE: 3, FENCE_ALT_MAX: 100, FENCE_RADIUS: 500, FENCE_ENABLE: 0, FENCE_ACTION: 1 })
    const p = build([wp(LEG, 150)], { fence: f })
    near(p.ceiling, 200, 0.01)
    expect([f.state, isLimitEnforced(f, f.ceiling), p.circleCrossings, p.outsideFence]).toEqual(['disabled', false, [], []])
  })
  it('PolygonFencesHoldInclusionsAndExclusions', () => {
    // a square about home, 0.015 degrees each way, and an exclusion circle around the first waypoint
    const areas = fenceAreas([...square(0.015), at(Cmd.FENCE_CIRCLE_EXCLUSION, O, O + LEG, 0, { p1: 100 })])
    // offline, the state isn't known and counts as on
    const p = build([wp(LEG, 50), wp(LEG * 1.2, 50), wp(2 * LEG, 50)], { fence: { areas } })
    expect(areas).toHaveLength(2)
    expect(p.outsideFence.map((w) => [w.label, w.breaches])).toEqual([['1', ['inside an exclusion zone']], ['3', ['outside the fence area']]])
  })
  it('TheUnionOfInclusionsNeedsOnlyOne', () => {
    const areas = fenceAreas([...square(0.005), ...square(0.005, LEG)])
    expect(areas).toHaveLength(2)
    const params = { FENCE_TYPE: 4, FENCE_ENABLE: 1, FENCE_ACTION: 1 }
    expect(build([wp(LEG, 50)], { fence: fence(params, areas) }).outsideFence).toHaveLength(1)
    expect(build([wp(LEG, 50)], { fence: fence({ ...params, FENCE_OPTIONS: 2 }, areas) }).outsideFence).toHaveLength(0)
  })
  it('OtherItemsDoNotSplitAPolygon', () => {
    const [a, b, c] = [0, 1, 2].map((i) => at(Cmd.FENCE_POLYGON_VERTEX_INCLUSION, O + i * 0.001, O + (i % 2) * 0.001, 0, { p1: 3 }))
    expect(fenceAreas([a!, wp(LEG, 50), b!, c!])).toMatchObject([{ corners: { length: 3 } }])
  })
  it('TheFenceStateFollowsArduPilot', () => {
    const state = (params: Record<string, number>, reported?: boolean) => fenceState((n) => params[n], reported)
    expect(state({ FENCE_ENABLE: 1, FENCE_ACTION: 0 }, true)).toBe('report only')
    expect(state({ FENCE_ENABLE: 0, FENCE_AUTOENABLE: 3, FENCE_ACTION: 0 })).toBe('report only')
    expect(state({ FENCE_ENABLE: 0, FENCE_AUTOENABLE: 3, FENCE_ACTION: 1 })).toBe('when armed')
    expect(state({ FENCE_ENABLE: 0, FENCE_AUTOENABLE: 1, FENCE_ACTION: 1 }, false)).toBe('after takeoff')
    // an RC switch turned it on, the vehicle says it is off, and older Plane
    expect(state({ FENCE_ENABLE: 0, FENCE_ACTION: 1 }, true)).toBe('enabled')
    expect(state({ FENCE_ENABLE: 1, FENCE_ACTION: 1 }, false)).toBe('disabled')
    expect(state({ FENCE_ACTION: 0 })).toBe('disabled')
  })
  it('OlderPlaneLimitsNeedTheMaximumAboveTheMinimum', () => {
    const used = (FENCE_MAXALT: number) => {
      const f = fence({ FENCE_MAXALT, FENCE_MINALT: 30, FENCE_ACTION: 1 })
      return [f.ceiling!.used, f.floor!.used]
    }
    expect([used(120), used(0)]).toEqual([[true, true], [false, false]])
  })
  it('SplineLegsFollowTheMapsCurve', () => {
    const mission = [takeoff(30), at(Cmd.SPLINE_WAYPOINT, O + 0.005, O + LEG, 30), at(Cmd.SPLINE_WAYPOINT, O - 0.005, O + 2 * LEG, 30), at(Cmd.WAYPOINT, O, O + 3 * LEG, 30)]
    const p = build(mission)
    const straight = mission.reduce((sum, m, i) => sum + (i > 0 ? distanceOf(mission[i - 1]!, m) : 0), 0)
    expect(p.length).toBeGreaterThan(straight + 1)
    expect(p.waypoints.every((w, i) => i === 0 || w.distance >= p.waypoints[i - 1]!.distance)).toBe(true)
    // some are off the straight line from home to the first spline waypoint
    expect(p.samples.some((s) => s.distance > 0 && s.distance < p.waypoints[2]!.distance && Math.abs(s.lat - (O + (0.005 * (s.lng - O)) / LEG)) > 1e-5)).toBe(true)
  })
  it('ArcLegsFollowTheMapsCurveAndTheirAngle', () => {
    const mission = (p1: number) => [takeoff(30), wp(LEG, 30), at(Cmd.ARC_WAYPOINT, O, O + 2 * LEG, 30, { p1 })]
    const straight = build(mission(0))
    const half = build(mission(180))
    expect(half.waypoints).toHaveLength(straight.waypoints.length)
    near(half.length, (straight.length / 2) * (1 + Math.PI / 2), straight.length * 0.01)
  })
  it('APayloadDropIsOnTheRoute', () => {
    expect(labels(build([takeoff(30), at(Cmd.PAYLOAD_PLACE, O + 0.01, O, 30), wp(0, 30)]).waypoints)).toContain('2')
  })
})

describe('legs too far for their ground', () => {
  const asked: number[] = []
  const counting: Ground = (_lat, lng) => {
    asked.push(lng)
    return 100
  }
  const far = { vehicle: 'Plane', farLeg: 500_000 } as const
  it('leaves out a home left on the other side of the world, and the way back to it', () => {
    asked.length = 0
    const mission = [wp(100, 50), wp(100 + LEG, 50), wp(100 + 2 * LEG, 50), at(Cmd.RETURN_TO_LAUNCH, 0, 0, 0)]
    const p = missionProfile({ home: HOME, mission, ...far }, counting)!
    expect(labels(p.waypoints)).toBe('1,2,3')
    near(p.length, 2226, 10)
    near(p.homeAway!, 11_131_000, 30_000)
    expect(p.groundComplete).toBe(true)
    expect(p.farLegs).toEqual([])
    expect(p.farTiles).toBe(101)
    // the way back, from the last waypoint
    expect(p.longestLeg).toBeGreaterThan(p.homeAway!)
    // still relative to the ground at home
    near(p.waypoints[0]!.altitude, 150, 0.01)
    expect(asked.filter((lng) => lng > O + 1 && lng < O + 99)).toEqual([])
    // without the limit it is all there, as for the bingo levels
    expect(labels(build(mission).waypoints)).toBe('H,1,2,3,RTL')
  })
  it('does not ask for the ground under a leg to a waypoint with a wrong place, and samples the others as finely as before', () => {
    asked.length = 0
    const p = missionProfile({ home: HOME, mission: [wp(LEG, 50), wp(100, 50), wp(100 + LEG, 50)], ...far }, counting)!
    expect(p.homeAway).toBeUndefined()
    expect(p.farLegs).toMatchObject([{ label: '2' }])
    expect(p.groundComplete).toBe(true)
    expect(asked.filter((lng) => lng > O + 1 && lng < O + 99)).toEqual([])
    expect(p.samples.filter((s) => s.lng <= O + LEG).length).toBeGreaterThan(250)
  })
  it('has it all once the limit is above the longest leg', () => {
    const mission = [wp(100, 50), wp(100 + LEG, 50)]
    const first = missionProfile({ home: HOME, mission, ...far }, counting)!
    const p = missionProfile({ home: HOME, mission, ...far, farLeg: first.longestLeg * 1.05 }, counting)!
    expect(labels(p.waypoints)).toBe('H,1,2')
    expect(p).toMatchObject({ homeAway: undefined, farLegs: [], farTiles: 0, longestLeg: first.longestLeg })
    expect(p.samples.every((s) => s.ground === 100)).toBe(true)
  })
  it('keeps home where the mission has a single place', () => {
    const p = missionProfile({ home: HOME, mission: [wp(100, 50)], ...far }, counting)!
    expect(labels(p.waypoints)).toBe('H,1')
    expect(p.farLegs).toMatchObject([{ label: '1' }])
  })
})

describe('the profile\'s plot', () => {
  it('has room around what it shows, and round numbers on its axes', () => {
    const p = build([takeoff(50), wp(LEG, 250)])
    const { low, high } = plotRange(p)
    near(low, 100 - 250 * 0.14, 0.01)
    near(high, 350 + 250 * 0.14, 0.01)
    expect(plotRange(p, 0, 10).high).toBeLessThan(170)
    expect([0.13, 0.2, 30, 60, 80, 0, NaN].map(niceStep)).toEqual([0.1, 0.2, 20, 50, 100, 1, 1])
    expect([axisText(150, 50), axisText(0.25, 0.05), axisText(0.5, 0.5)]).toEqual(['150', '0.25', '0.5'])
    const feet = displayUnits({ distunits: 'Feet' })
    expect([routeDistanceText(950, SI_UNITS), routeDistanceText(1234, SI_UNITS), routeDistanceText(1000, feet), routeDistanceText(1609.344, feet)]).toEqual(['950 m', '1.23 km', '3281 ft', '1.00 mi'])
  })
})
