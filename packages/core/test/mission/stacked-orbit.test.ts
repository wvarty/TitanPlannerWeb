/** Ports TP StackedOrbitTests.cs: aircraft from a field at 300 m, sent to a stack with its floor at 100 m and 30 m between the slots. */
import { describe, expect, it } from 'vitest'
import { planStackedOrbit, retryConflicts, sendOrder, type OrbitAircraft, type OrbitPlan } from '../../src/mission/stacked-orbit.ts'

const FIELD = 300
const FLOOR = 100
const SEP = 30
const [ABSOLUTE, RELATIVE, TERRAIN] = [0, 3, 10]
const plane = (sysid: number, aboveField: number, home = FIELD): OrbitAircraft => ({ name: `Aircraft ${sysid}`, sysid, amsl: home + aboveField, homeAmsl: home })
const three = [plane(1, 80), plane(2, 150), plane(3, 110)]
const order = (p: OrbitPlan) => p.slots.map((s) => s.aircraft.sysid)
const targets = (p: OrbitPlan) => p.slots.map((s) => s.target)
const amsl = (p: OrbitPlan) => p.slots.map((s) => s.targetAmsl)
const valid = (...a: Parameters<typeof planStackedOrbit>) => planStackedOrbit(...a).errors.length === 0

describe('StackedOrbitTests', () => {
  it('TheLowestAircraftTakesTheFloor', () => {
    const p = planStackedOrbit(three, RELATIVE, FLOOR, SEP)
    expect([p.errors, order(p), targets(p), amsl(p)]).toEqual([[], [1, 3, 2], [100, 130, 160], [400, 430, 460]])
  })
  it('AircraftAtTheSameHeightGoBySystemId', () => {
    expect(order(planStackedOrbit([plane(7, 90), plane(4, 90), plane(5, 60)], RELATIVE, FLOOR, SEP))).toEqual([5, 4, 7])
  })
  it('AStackSentAgainKeepsItsSlots', () => {
    const first = planStackedOrbit(three, RELATIVE, FLOOR, SEP)
    const settled = first.slots.map((s) => plane(s.aircraft.sysid, s.target)).reverse()
    expect(order(planStackedOrbit(settled, RELATIVE, FLOOR, SEP))).toEqual(order(first))
  })
  it('AbsoluteCommandsHeightsAboveSeaLevel', () => {
    const p = planStackedOrbit(three, ABSOLUTE, 450, SEP)
    expect([p.errors, targets(p), amsl(p)]).toEqual([[], [450, 480, 510], [450, 480, 510]])
  })
  it('AnAbsoluteFloorUnderTheFieldIsRefused', () => {
    // a height above home, typed with Absolute selected
    expect(valid(three, ABSOLUTE, FLOOR, SEP)).toBe(false)
  })
  it('AnAbsoluteFloorUnderTheGroundAtTheCentreIsRefused', () => {
    expect(valid(three, ABSOLUTE, 450, SEP, 500)).toBe(false)
    expect(valid(three, ABSOLUTE, 450, SEP, 320)).toBe(true)
  })
  it('TerrainCountsFromTheGroundAtTheCentre', () => {
    const p = planStackedOrbit(three, TERRAIN, FLOOR, SEP, 350)
    expect([p.errors, amsl(p)]).toEqual([[], [450, 480, 510]])
    // not known: the slots are still set, their height above sea level isn't
    const unknown = planStackedOrbit(three, TERRAIN, FLOOR, SEP)
    expect([unknown.errors, amsl(unknown), order(unknown)]).toEqual([[], [NaN, NaN, NaN], [1, 3, 2]])
  })
  it('ZeroSeparationOrFloorIsRefused', () => {
    expect([valid(three, RELATIVE, FLOOR, 0), valid(three, RELATIVE, FLOOR, -10), valid(three, RELATIVE, 0, SEP), valid(three, TERRAIN, 0, SEP, 350), valid([], RELATIVE, FLOOR, SEP)])
      .toEqual([false, false, false, false, false])
    expect(planStackedOrbit([], ABSOLUTE, FLOOR, SEP).errors).toEqual(['No aircraft are selected.'])
  })
  it('RelativeWithHomesAtDifferentHeightsWarnsThenRefuses', () => {
    const lower = (by: number) => [plane(1, 80), plane(2, 150, FIELD - by)]
    // the upper aircraft's home is 10 m lower: 20 m between them, not 30
    const closer = planStackedOrbit(lower(10), RELATIVE, FLOOR, SEP)
    expect([closer.errors.length, closer.warnings.length, closer.slots[1]!.targetAmsl - closer.slots[0]!.targetAmsl]).toEqual([0, 1, 20])
    // 20 m lower: 10 m between them, under half the separation; 40 m lower: the upper slot would be under the lower one
    expect([valid(lower(20), RELATIVE, FLOOR, SEP), valid(lower(40), RELATIVE, FLOOR, SEP)]).toEqual([false, false])
    // a home a little off, as two GPS on one field are, says nothing
    const same = planStackedOrbit(lower(2), RELATIVE, FLOOR, SEP)
    expect([same.errors, same.warnings]).toEqual([[], []])
    // and Absolute doesn't depend on the homes
    expect(valid(lower(40), ABSOLUTE, 450, SEP)).toBe(true)
  })
  it('ClimbersGoFromTheTopThenDescendersFromTheBottom', () => {
    // slots 100/130/160/190: the aircraft at 80 and 120 climb, those at 170 and 250 descend
    const p = planStackedOrbit([plane(1, 80), plane(2, 120), plane(3, 170), plane(4, 250)], RELATIVE, FLOOR, SEP)
    expect(order(p)).toEqual([1, 2, 3, 4])
    expect(sendOrder(p).map((s) => s.aircraft.sysid)).toEqual([2, 1, 3, 4])
  })
  it('TheSeparationHasALeast', () => {
    expect(valid(three, RELATIVE, FLOOR, 5)).toBe(false)
    const close = planStackedOrbit(three, RELATIVE, FLOOR, 15)
    expect([close.errors.length, close.warnings.length]).toEqual([0, 1])
  })
  it('EverySlotClearsTheGroundAtTheCenter', () => {
    // the floor at 400 m above sea level, 20 m over ground at 380 m, then 40 m over ground at 360 m
    expect([valid(three, RELATIVE, FLOOR, SEP, 380), valid(three, RELATIVE, FLOOR, SEP, 360)]).toEqual([false, true])
    expect(valid(three, ABSOLUTE, 450, SEP, 430)).toBe(false)
    // Terrain: the floor is the height above the ground
    expect([valid(three, TERRAIN, 20, SEP, 350), valid(three, TERRAIN, 30, SEP)]).toEqual([false, true])
  })
  it('ARetryMayNotPassALevelTheStackHolds', () => {
    const conflicts = (now: number, target: number) => retryConflicts([{ name: 'Aircraft 1', now, target }], [{ name: 'Aircraft 3', level: 430 }], SEP).length
    // down through 430, up from under it, starting within half a separation, down to a separation above it, and not known
    expect([conflicts(470, 400), conflicts(380, 400), conflicts(420, 400), conflicts(500, 460), conflicts(NaN, 400)]).toEqual([1, 0, 1, 0, 1])
  })
  it('EveryAircraftIsSentOnce', () => {
    expect(sendOrder(planStackedOrbit(three, TERRAIN, FLOOR, SEP)).map((s) => s.aircraft.sysid).sort()).toEqual([1, 2, 3])
  })
})
