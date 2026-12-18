/**
 * Ports TP AutolandPatternTests.cs: a sequence landing on a heading of 324 degrees, at the field in
 * example_autoland.waypoints, with the default inputs.
 */
import { describe, expect, it } from 'vitest'
import { MAV_CMD as Cmd } from '../../src/mavlink/generated/enums.ts'
import {
  AUTOLAND_DEFAULTS, AUTOLAND_ROW as ROW, autolandFingerprint, autolandRadius, DEFAULT_OBSTACLE_HEIGHT, dragAutoland, findAutolands, fromLocal, handleOfRow, holdForObstacle, isInBox,
  layOutAutoland, OBSTACLE_MARGIN, outsideCircuit, recognizeAutoland, sameFingerprint, takeoffHeading, toLocal, type AutolandLayout, type AutolandParams,
} from '../../src/mission/autoland.ts'
import { distanceOf, newpos, type LatLng } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { newItem } from '../../src/mission/items.ts'

const LAND = { lat: 34.1750448, lng: -118.4815407, alt: 0 }
const HEADING = 324
const tan = (deg: number) => Math.tan((deg * Math.PI) / 180)
const layOut = (p: Partial<AutolandParams> = {}, land = LAND) => layOutAutoland(land, { heading: HEADING, ...p })
const wp = (at: LatLng, alt = 100) => newItem(Cmd.WAYPOINT, { lat: at.lat, lng: at.lng, alt })
const local = (l: AutolandLayout, p: LatLng) => toLocal(l.land, l.params.heading, p)
const near = (value: number, expected: number, within: number) => expect(Math.abs(value - expected), `${value}, not ${expected}`).toBeLessThanOrEqual(within)

describe('AutolandPatternTests', () => {
  it('TheRowsAreTheSequenceInOrder', () => {
    const { rows, warnings } = layOut()
    expect(rows.map((r) => r.command)).toEqual([Cmd.DO_LAND_START, Cmd.LOITER_TO_ALT, Cmd.LOITER_TIME, Cmd.WAYPOINT, Cmd.WAYPOINT, Cmd.WAYPOINT, Cmd.WAYPOINT, Cmd.LAND])
    expect(rows.every((r) => r.frame === 3)).toBe(true)
    expect(warnings).toEqual([])
  })
  it('TheLoiterRowsWaitForTheHeadingAndUseTheVehiclesRadius', () => {
    const { rows } = layOut()
    expect(rows[ROW.LOITER_TO_ALT]).toMatchObject({ p1: 1, p2: 0, p4: 0 })
    expect(rows[ROW.LOITER_TIME]).toMatchObject({ p1: 60, p2: 1, p3: 0, p4: 0 })
  })
  it('AnAnticlockwiseVehicleIsGivenAClockwiseRadius', () => {
    const { rows } = layOut(autolandRadius(-60))
    expect([rows[ROW.LOITER_TO_ALT]!.p2, rows[ROW.LOITER_TIME]!.p3]).toEqual([60, 60])
    expect([autolandRadius(80, 70), autolandRadius(0, 70), autolandRadius(undefined)].map((r) => [r.loiterRadius, r.clockwiseRadius])).toEqual([[80, false], [70, false], [60, false]])
  })
  it('TheAltitudesFollowTheAnglesWithAFlatBase', () => {
    const l = layOut()
    const zone = 87.5 * tan(3)
    near(l.zoneAlt, zone, 1e-9)
    near(l.rows[ROW.ZONE_START]!.alt, zone, 0.01)
    // a third of the descent on downwind
    const base = 50 - (50 - zone) / 3
    near(l.baseAlt, base, 1e-9)
    expect(l.rows[ROW.DOWNWIND_END]!.alt).toBe(l.rows[ROW.BASE_END]!.alt)
    near(l.rows[ROW.BASE_END]!.alt, base, 0.01)
    expect(l.rows.slice(0, 4).map((r) => r.alt)).toEqual([50, 50, 50, 50])
    expect(l.rows[ROW.LAND]!.alt).toBe(0)
    // the base end to the landing zone start is flown at the pre-approach angle
    const { along, right } = local(l, l.rows[ROW.BASE_END]!)
    near(right, 0, 0.01)
    near((base - zone) / (-along - 87.5), tan(AUTOLAND_DEFAULTS.preApproach), 1e-4)
    near(l.baseDistance, -along, 0.01)
  })
  it('TheLandingZoneStartsAtTheBoxsNearEndAndLandIsInItsMiddle', () => {
    const l = layOut()
    const { along, right } = local(l, l.rows[ROW.ZONE_START]!)
    near(along, -87.5, 0.01)
    near(right, 0, 0.01)
    expect([LAND, newpos(LAND, HEADING, 85), newpos(LAND, HEADING, 90), newpos(LAND, HEADING + 90, 12), newpos(LAND, HEADING + 90, 13)].map((p) => isInBox(l, p))).toEqual([true, true, false, true, false])
  })
  it('TheLoiterTouchesDownwindAbeamTheBoxsFarEnd', () => {
    const l = layOut()
    const at = (row: number) => local(l, l.rows[row]!)
    // downwind is on the right of the landing direction
    near(at(ROW.DOWNWIND_START).right, 170, 0.01)
    near(at(ROW.DOWNWIND_END).right, 170, 0.01)
    near(at(ROW.DOWNWIND_START).along, 87.5, 0.01)
    // the loiter center is a radius in from the downwind start, so the clockwise loiter leaves along downwind
    near(at(ROW.LOITER_TO_ALT).along, 87.5, 0.01)
    near(at(ROW.LOITER_TO_ALT).right, 110, 0.01)
    near(at(ROW.DOWNWIND_END).along, -l.baseDistance, 0.01)
    expect(new Set(l.rows.slice(0, 3).map((r) => `${r.lat},${r.lng}`)).size).toBe(1)
  })
  it('ASequenceIsRecognizedWithItsInputs', () => {
    const p = { holdAlt: 80, preApproach: 5.5, finalApproach: 2.5, loiterTime: 45, downwindOffset: 220, boxLength: 200 }
    const mission = [...[0, 1, 2].map((i) => wp(newpos(LAND, 90, 500 + i * 100))), ...layOut(p).rows, wp(newpos(LAND, 270, 500)), wp(newpos(LAND, 270, 600))]
    const found = findAutolands(mission, { boxWidth: () => 30 })
    expect(found.map((f) => f.start)).toEqual([3])
    const { params, land } = found[0]!.layout
    for (const [key, value] of Object.entries({ ...p, heading: HEADING, loiterRadius: 60 })) near(params[key as 'heading'], value, 0.01)
    expect(params.boxWidth).toBe(30)
    expect([land.lat, land.lng]).toEqual([LAND.lat, LAND.lng])
  })
  it('ASequenceReadBackAndLaidOutAgainStaysPut', () => {
    const first = layOut().rows
    let rows = first
    for (let i = 0; i < 20; i++) {
      const again = recognizeAutoland(rows, 0)!
      rows = layOutAutoland(again.land, again.params).rows
    }
    rows.forEach((r, i) => {
      near(r.lat, first[i]!.lat, 1e-7)
      near(r.lng, first[i]!.lng, 1e-7)
      near(r.alt, first[i]!.alt, 0.02)
    })
  })
  const two = () => [...layOut().rows, ...layOut({ heading: 144 }, newpos(LAND, 0, 2000)).rows]
  it('TwoSequencesAreBothFound', () => {
    const found = findAutolands(two())
    expect(found.map((f) => f.start)).toEqual([0, 8])
    near(found[1]!.layout.params.heading, 144, 0.01)
  })
  it('ARowEditedByHandLeavesPlainRows', () => {
    const { rows } = layOut()
    const edited = (row: number, change: (r: MissionItem) => Partial<MissionItem>) => findAutolands(rows.map((r, i) => (i === row ? { ...r, ...change(r) } : r)))
    expect(edited(ROW.DOWNWIND_END, (r) => ({ alt: r.alt + 5 }))).toEqual([])
    expect(edited(ROW.DOWNWIND_START, (r) => newpos(r, 0, 10))).toEqual([])
    expect(edited(ROW.LAND, () => ({ command: Cmd.WAYPOINT }))).toEqual([])
  })
  it('TheExampleFileIsNotTakenForASequence', () => {
    // example_autoland.waypoints has the sequence's commands but not its geometry (all loiter params 0)
    const at: [number, number, number, number][] = [
      [Cmd.DO_LAND_START, 34.17722563, -118.48193193, 50], [Cmd.LOITER_TO_ALT, 34.17721662, -118.48193177, 50], [Cmd.LOITER_TIME, 34.1772076, -118.48193162, 50],
      [Cmd.WAYPOINT, 34.1761277, -118.4801888, 50], [Cmd.WAYPOINT, 34.1728967, -118.4774852, 35], [Cmd.WAYPOINT, 34.1721511, -118.4790516, 35],
      [Cmd.WAYPOINT, 34.1743569, -118.4809399, 5], [Cmd.LAND, 34.1750448, -118.4815407, 0],
    ]
    expect(findAutolands(at.map(([command, lat, lng, alt]) => newItem(command, { lat, lng, alt })))).toEqual([])
  })
  it('InputsOutOfRangeAreClampedAndSaidSo', () => {
    const l = layOut({ downwindOffset: 20, holdAlt: 2, preApproach: 0, boxLength: 10 })
    expect(l.params).toMatchObject({ downwindOffset: 60, boxLength: 40, preApproach: 0.5 })
    expect(l.params.holdAlt).toBeGreaterThanOrEqual(l.zoneAlt + 1)
    expect(l.warnings).toHaveLength(4)
  })
  it('DraggingTheHandles', () => {
    const l = layOut()
    const moved = dragAutoland(l, 'move', newpos(LAND, 0, 100))
    near(distanceOf(LAND, moved.land), 100, 0.5)
    expect(moved.params.heading).toBe(HEADING)
    // the handle past the box is where it lands towards, the base leg's end where it comes from
    const ahead = dragAutoland(l, 'turn', newpos(LAND, 250, 120))
    near(ahead.params.heading, 250, 0.1)
    expect(ahead.land).toEqual(LAND)
    const turned = dragAutoland(l, 'rotate', newpos(LAND, 180, 400))
    near(Math.min(turned.params.heading, 360 - turned.params.heading), 0, 0.01)
    const corner = dragAutoland(l, 'corner', fromLocal(LAND, HEADING, -100, 20)).params
    near(corner.boxLength, 200, 0.01)
    near(corner.boxWidth, 40, 0.01)
    near(dragAutoland(l, 'offset', fromLocal(LAND, HEADING, -200, 250)).params.downwindOffset, 250, 0.01)
    near(dragAutoland(l, 'offset', fromLocal(LAND, HEADING, -200, -50)).params.downwindOffset, 60, 0.01)
    expect([ROW.LAND, ROW.BASE_END, ROW.ZONE_START].map(handleOfRow)).toEqual(['move', 'rotate', undefined])
  })
  it('TheBaseLegClearsTheObstacleHeightByTheMargin', () => {
    for (const landAlt of [0, 12])
      for (const obstacle of [0, 25, 60]) {
        const l = layOut({ landAlt, holdAlt: holdForObstacle({ landAlt }, obstacle) })
        near(l.baseAlt, landAlt + obstacle + OBSTACLE_MARGIN, 1e-9)
        near(l.obstacleHeight, obstacle, 1e-9)
        expect(l.warnings).toEqual([])
      }
    // the default obstacles give about the example's heights: base 35 m, hold 50 m
    near(holdForObstacle({}, DEFAULT_OBSTACLE_HEIGHT), 50.2, 0.1)
  })
  it('TheObstacleHeightIsShownAtTheMiddleOfTheBaseLeg', () => {
    const l = layOut()
    const { along, right } = local(l, l.baseMiddle)
    near(along, -l.baseDistance, 0.01)
    near(right, 85, 0.01)
    expect(l.baseMiddle.alt).toBe(l.baseAlt)
  })
  it('ThreeAltitudePointsRunEvenlyDownThePreApproach', () => {
    const l = layOut()
    expect(l.approachPoints).toHaveLength(3)
    l.approachPoints.forEach((p, i) => {
      const f = (i + 1) / 4
      const { along, right } = local(l, p)
      near(along, -l.baseDistance + (l.baseDistance - 87.5) * f, 0.01)
      near(right, 0, 0.01)
      near(p.alt, l.baseAlt + (l.zoneAlt - l.baseAlt) * f, 1e-9)
    })
    // their tags go to the left of the final approach line, away from downwind; the obstacle's before base
    near(local(l, outsideCircuit(l, l.approachPoints[1]!, false)).right, -50, 0.01)
    near(local(l, outsideCircuit(l, l.baseMiddle, true)).along, -l.baseDistance - 50, 0.01)
  })
  it('SteepAnglesAreWarnedAboutButKept', () => {
    // the rounding an angle read back from the rows carries is not steep
    for (const [preApproach, finalApproach] of [[4.5, 3], [6, 3], [6.04, 3.04]]) expect(layOut({ preApproach: preApproach!, finalApproach: finalApproach! }).advisories).toEqual([])
    const steep = layOut({ preApproach: 6.5, finalApproach: 3.5 })
    expect([steep.preApproachSteep, steep.finalApproachSteep, steep.advisories.length, steep.warnings.length, steep.params.preApproach]).toEqual([true, true, 2, 0, 6.5])
    // a steep sequence is still a sequence when read back
    const [read] = findAutolands(steep.rows)
    near(read!.layout.params.preApproach, 6.5, 0.01)
    near(read!.layout.params.finalApproach, 3.5, 0.01)
  })
  it('AConvertedSequenceIsLeftAsPlainWaypoints', () => {
    const mission = two()
    expect(findAutolands(mission, { converted: [autolandFingerprint(mission, 0)] }).map((f) => f.start)).toEqual([8])
  })
  it('AConvertedSequenceStaysConvertedThroughAFileOrTheVehicle', () => {
    const { rows } = layOut()
    const converted = [autolandFingerprint(rows, 0)]
    // a .waypoints file keeps 8 decimals; the vehicle keeps 1e-7 degrees
    for (const scale of [1e8, 1e7]) {
      const round = (v: number) => Math.round(v * scale) / scale
      expect(findAutolands(rows.map((r) => ({ ...r, lat: round(r.lat), lng: round(r.lng) })), { converted })).toEqual([])
    }
    // moved a meter, it's another sequence
    expect(findAutolands(layOut({}, newpos(LAND, 90, 1)).rows, { converted })).toHaveLength(1)
    expect(sameFingerprint(converted[0]!, 'not a fingerprint')).toBe(false)
  })
  it('ANewSequenceLandsAlongTheTakeoff', () => {
    const home = { lat: 34.17, lng: -118.48, alt: 0 }
    const items = [newItem(Cmd.TAKEOFF), wp(newpos(home, 75, 10)), wp(newpos(home, 75, 300))]
    near(takeoffHeading(home, items), 75, 0.01)
    expect([takeoffHeading(home, []), takeoffHeading(undefined, items)]).toEqual([0, 0])
  })
})

it('a sequence read back from ArduPlane, which keeps some of its parameters in its own way, is still one', () => {
  const layout = layOutAutoland({ lat: -35.363261, lng: 149.16523 }, { heading: 254, loiterRadius: 80 })
  // as a vehicle in SITL gave it back
  const back = layout.rows.map((r) => ({ ...r, ...(r.command === 31 && { p1: 0 }), ...(r.command === 19 && { p2: 0, p3: 1 }), ...(r.command === 21 && { p4: 1 }) }))
  expect(recognizeAutoland(back, 0)?.params.heading).toBeCloseTo(254, 0)
  expect(recognizeAutoland(back.map((r) => (r.command === 31 ? { ...r, p1: 2 } : r)), 0)).toBeUndefined()
})
