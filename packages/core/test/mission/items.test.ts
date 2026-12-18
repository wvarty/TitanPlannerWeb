/** Ports TP PlanItemsTests.cs and MissionAltitudeTests.cs. */
import { describe, expect, it } from 'vitest'
import { MAV_CMD, MAV_FRAME } from '../../src/mavlink/generated/enums.ts'
import { altModeOf, followsTerrain, identicalItems, newItem, sameItems, toAsl, verifiedAltitude } from '../../src/mission/items.ts'
import type { MissionItem } from '../../src/mission/item.ts'

const plan = (o: Partial<MissionItem> = {}) => [
  newItem(MAV_CMD.TAKEOFF, { alt: 60 }), newItem(MAV_CMD.WAYPOINT, { lat: 34.9840544, lng: -117.86, alt: 100, ...o }),
]
describe('PlanItemsTests', () => {
  it('TheSameAfterTheWayThereAndBack', () => {
    expect(sameItems(plan(), plan({ lat: 34.98405441, alt: Math.fround(100.004) }), true)).toBe(true)
    expect(sameItems([], [], true)).toBe(true)
    expect(sameItems(plan(), plan({ frame: MAV_FRAME.GLOBAL_RELATIVE_ALT_INT }), true)).toBe(true)
    expect(sameItems(plan({ p1: NaN }), plan({ p1: NaN }), true)).toBe(true)
  })
  it('AnotherWithAnythingChanged', () => {
    for (const o of [{ lat: 34.98407 }, { alt: 101 }, { p1: 5 }, { p1: NaN }]) expect(sameItems(plan(), plan(o), true)).toBe(false)
    expect(sameItems(plan(), plan().slice(0, 1), true)).toBe(false)
    expect(sameItems(plan(), [], true)).toBe(false)
  })
  it('IdenticalIsButForTheTablesText', () => {
    expect(identicalItems(plan(), plan())).toBe(true)
    expect(identicalItems(plan({ p1: NaN }), plan({ p1: NaN }))).toBe(true)
    // eslint-disable-next-line no-loss-of-precision
    expect(identicalItems(plan({ lat: 34.984054412345 }), plan({ lat: 34.9840544123450001 }))).toBe(true)
    for (const o of [{ lat: 34.98405441 }, { alt: Math.fround(100.01) }, { p1: Math.fround(0.005) }, { frame: MAV_FRAME.GLOBAL }])
      expect(identicalItems(plan(), plan(o))).toBe(false)
    expect(identicalItems(plan(), plan().slice(0, 1))).toBe(false)
  })
  it('AFencesFrameIsNotItsOwn', () => {
    const written = plan({ frame: MAV_FRAME.GLOBAL })
    expect(sameItems(plan(), written, true)).toBe(false)
    expect(sameItems(plan(), written, false)).toBe(true)
  })
})

const home = 1432
const alt = 120
const low = 1418
const high = 1604
const agl = (frame: number, ground: number, a = alt) => toAsl(a, frame, home, ground) - ground
describe('MissionAltitudeTests', () => {
  it('TerrainHoldsTheHeightOverRisingGround', () => {
    expect(toAsl(alt, MAV_FRAME.GLOBAL_TERRAIN_ALT, home, low)).toBe(low + alt)
    expect(agl(MAV_FRAME.GLOBAL_TERRAIN_ALT, low)).toBe(alt)
    expect(agl(MAV_FRAME.GLOBAL_TERRAIN_ALT, high)).toBe(alt)
    expect(agl(MAV_FRAME.GLOBAL_TERRAIN_ALT_INT, high)).toBe(alt)
  })
  it('RelativeFliesLevelAboveHome', () => {
    expect(toAsl(alt, MAV_FRAME.GLOBAL_RELATIVE_ALT, home, high)).toBe(home + alt)
    expect(agl(MAV_FRAME.GLOBAL_RELATIVE_ALT, low)).toBe(134)
    expect(agl(MAV_FRAME.GLOBAL_RELATIVE_ALT, high)).toBe(-52)
  })
  it('AbsoluteIsAboveSeaLevel', () => {
    expect(toAsl(1700, MAV_FRAME.GLOBAL, home, high)).toBe(1700)
    expect(agl(MAV_FRAME.GLOBAL_INT, high, 1700)).toBe(96)
  })
  it('TerrainWithoutTheGroundCountsFromHome', () => {
    expect(toAsl(alt, MAV_FRAME.GLOBAL_TERRAIN_ALT, home, NaN)).toBe(home + alt)
    expect(toAsl(alt, MAV_FRAME.GLOBAL_TERRAIN_ALT, home)).toBe(home + alt)
  })
  it('OnlyTheTerrainFramesFollowTheGround', () => {
    expect([10, 11, 3, 0].map(followsTerrain)).toEqual([true, true, false, false])
  })
  it('the altitude over the ground in each mode, rounded away from zero', () => {
    expect(verifiedAltitude(0, 100.5, 50, 20)).toBe(151)
    expect(verifiedAltitude(3, 100.2, 50, 20)).toBe(130)
    expect(verifiedAltitude(3, 0, 10, 12.5)).toBe(-3)
    expect(verifiedAltitude(10, 100, 50, 20)).toBe(50)
    expect([0, 5, 3, 6, 10, 11, 1, 2].map(altModeOf)).toEqual([0, 0, 3, 3, 10, 10, undefined, undefined])
  })
})
