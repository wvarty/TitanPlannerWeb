/** Ports TP MissionPlannerTests/Controls/PpsTests.cs, by its names; then what TP has no test of. */
import { describe, expect, it } from 'vitest'
import { aircraftBingo, bingoProfile, vehicleMission, type LiveAircraft } from '../../src/lrh/aircraft.ts'
import { cellsFrom, cellVoltage, loadedVoltage, type BatteryModel } from '../../src/lrh/battery.ts'
import { bingoPlan, type BingoInput } from '../../src/lrh/bingo.ts'
import { PpsDelta, type PpsReading } from '../../src/lrh/delta.ts'
import { isOutsideSweep, parsePps, performanceAt, PpsError } from '../../src/lrh/pps.ts'
import { estimateRange, rangeVerdict, type FlightSample } from '../../src/lrh/range.ts'
import { PackResistance } from '../../src/lrh/resistance.ts'
import { MAV_CMD } from '../../src/mavlink/generated/enums.ts'
import { distanceOf } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { newItem } from '../../src/mission/items.ts'
import { missionProfile } from '../../src/mission/profile.ts'

// the first rows of a real PPS export (Raptor), summary on the first row after the empty column
const RAPTOR = `Airspeed (m/s),L/D,Range (km),Endurance (h),Climb Rate (m/s),Induced Drag (N),Parasite Drag (N),Total Drag (N),Efficiency (Wh/km),Power (W),Fuselage AoA,Prop RPM,Throttle (%),Prop+Motor Efficiency (%),,AUW,Stall Speed,Cruise Speed,Loiter Speed,Best Eff,Max Endurance,Max Climb,Max Range,Min Current,Cruise Current,Cruise Power,Cruise AoA,Wing Loading,Prop,Motor
11.45554222506041,10.47440839682393,158.35290268192944,3.839793573054993,2.2692668378695,2.882832258021887,0.7767202195789473,3.659552477600834,2.0460629045164547,84.37953599214478,11.77863158209732,3867.4435050947422,28.324219708422888,54.88663604383805,,3.9088,11.45554222506041,16.455542225060412,13.95554222506041,1.5620597300769343,3.8886105144282594,2.827363176631634,207.4184448657686,3.7063500430377,4.168303758867156,92.53634344685086,2.732548446601223,121.015479876161,APC 10x10E,BH 2816 620Kv
11.95554222506041,10.97463855078293,167.66034551744877,3.895458467928752,2.3533554709214095,2.6467451057522937,0.8460029262332723,3.492748031985566,1.9324784223725735,83.17377855969634,10.341186588185709,3879.032992970694,28.362290819500956,55.548220906229716
12.45554222506041,11.419240291510595,176.16547004250592,3.9287613421701226,2.4264839120162294,2.4385148083198396,0.9182450304670619,3.3567598387869015,1.8391799478173787,82.46874059828555,9.073351402121844,3903.822112304449,28.497255874065242,56.14471733440299
12.95554222506041,11.803899025399357,183.65539778929815,3.937726988849914,2.4962392850363537,2.2539251300423495,0.993446532280316,3.2473716623226654,1.7641735767097606,82.28097095543696,7.949454966348258,3939.685622646831,28.71646286922665,56.63827512018609
`
// a made-up aircraft: 100 W at any speed, 100 Wh of battery, 2 kg, at 20 m/s half its power pushing it along
const FLAT = `Airspeed (m/s),Range (km),Endurance (h),Total Drag (N),Efficiency (Wh/km),Power (W),,AUW,Cruise Speed
10,36,1,3.5,2.7777777777777777,100,,2,20
30,108,1,1.5,0.9259259259259259,100
`
const flat = parsePps(FLAT, 'Flat')
const O = 1
const LEG = 0.1
const HOME = { lat: O, lng: O, alt: 100 }
const wp = (lng: number, alt: number) => newItem(MAV_CMD.WAYPOINT, { lat: O, lng: O + lng, alt, frame: 3 })
const rtl = newItem(MAV_CMD.RETURN_TO_LAUNCH)
const changeSpeed = (p2: number) => newItem(MAV_CMD.DO_CHANGE_SPEED, { p2 })
const METERS = distanceOf({ lat: O, lng: O }, { lat: O, lng: O + LEG })
// 100 W for the leg at 20 m/s, as % of 100 Wh
const LEG_PERCENT = (100 * METERS) / 20 / 3600
const outAndBack = (alt = 0) => [wp(LEG, alt), rtl]
const bingo = (mission: MissionItem[], more: Partial<BingoInput> = {}) => bingoPlan({
  profile: missionProfile({ home: HOME, mission, vehicle: 'Plane' }, () => NaN), mission, pps: flat, cruise: 20, margin: 20, windSpeed: 0, windFrom: 0, ...more,
})
const near = (v: number, expected: number, within: number) => expect(Math.abs(v - expected), `${v}, not ${expected}`).toBeLessThanOrEqual(within)
const at = (lng: number) => ({ lat: O, lng: O + lng, alt: 100, usedWh: 0, nextItem: -1, volts: NaN })

describe('PpsTests', () => {
  it('ReadsTheSweepAndSummaryByHeader', () => {
    const pps = parsePps(RAPTOR, 'Raptor_data')
    expect(pps.sweep).toHaveLength(4)
    near(pps.auw, 3.9088, 1e-6)
    near(pps.cruiseSpeed, 16.4555, 1e-3)
    expect([pps.prop, pps.motor]).toEqual(['APC 10x10E', 'BH 2816 620Kv'])
    near(pps.sweep[2]!.power, 82.469, 1e-3)
    near(pps.sweep[2]!.propMotorEfficiency, 56.145, 1e-3)
  })
  it('UsableEnergyIsRangeTimesEfficiency', () => near(parsePps(RAPTOR, 'Raptor_data').usableWh, 324, 1))
  it('InterpolatesBetweenAirspeedsAndClampsOutside', () => {
    const pps = parsePps(RAPTOR, 'Raptor_data')
    expect(isOutsideSweep(pps, 11.7055422250604)).toBe(false)
    near(performanceAt(pps, 11.7055422250604).power, (84.37953599214478 + 83.17377855969634) / 2, 1e-6)
    expect(isOutsideSweep(pps, 40)).toBe(true)
    near(performanceAt(pps, 40).power, pps.sweep.at(-1)!.power, 1e-9)
  })
  it('RejectsAFileWithoutAirspeedAndPower', () => expect(() => parsePps('a,b\n1,2\n3,4\n', 'x')).toThrow(PpsError))
  it('BingoOutAndBackInStillAir', () => {
    const result = bingo(outAndBack())
    expect(result.problem).toBeUndefined()
    expect(result.rows.map((r) => r.label)).toEqual(['1', 'RTL'])
    const [out, back] = result.rows as [typeof result.rows[0], typeof result.rows[0]]
    near(out.homeKm, METERS / 1000, 0.01)
    near(out.arrival, 100 - LEG_PERCENT, 0.01)
    near(out.bingo, LEG_PERCENT + 20, 0.01)
    expect(out.status).toBe('ok')
    near(back.arrival, 100 - 2 * LEG_PERCENT, 0.01)
    near(back.bingo, 20, 0.01)
    expect(result.pointOfNoReturn).toBeUndefined()
    expect(result.moMode).toBe(false)
  })
  it('AHeadwindHomeRaisesBingoAndATailwindLowersIt', () => {
    // the waypoint is east of home, so home is west: wind from the west is a headwind on the way back
    const level = (windSpeed: number, windFrom: number) => bingo(outAndBack(), { windSpeed, windFrom }).rows[0]!.bingo
    near(level(5, 270), ((METERS / 15) * 100) / 3600 + 20, 0.05)
    expect(level(5, 270)).toBeGreaterThan(level(0, 0))
    expect(level(0, 0)).toBeGreaterThan(level(5, 90))
  })
  it('WindStrongerThanTheAirspeedIsUnreachable', () => {
    const result = bingo(outAndBack(), { windSpeed: 25, windFrom: 270 })
    expect(result.rows[0]!.status).toBe('unreachable')
    expect(result.pointOfNoReturn).toBe(result.rows[0])
  })
  it('PointOfNoReturnIsTheFirstWaypointBelowBingo', () => {
    const result = bingo(outAndBack(), { margin: 80 })
    expect(result.rows[0]!.status).toBe('below')
    expect(result.pointOfNoReturn).toBe(result.rows[0])
  })
  it('ZeroMarginIsMoMode', () => {
    const result = bingo(outAndBack(), { margin: 0 })
    expect(result.moMode).toBe(true)
    near(result.rows[0]!.bingo, LEG_PERCENT, 0.01)
  })
  it('ChangeSpeedAppliesToTheLegsAfterIt', () => near(bingo([changeSpeed(30), ...outAndBack()]).rows[0]!.arrival, 100 - (100 * METERS) / 30 / 3600, 0.01))
  it('AClimbCostsItsPotentialEnergyOverTheEfficiency', () => {
    // 2 kg up 100 m at half efficiency, as % of 100 Wh
    near(bingo(outAndBack()).rows[0]!.arrival - bingo(outAndBack(100)).rows[0]!.arrival, (2 * 9.80665 * 100) / 0.5 / 3600, 0.01)
  })
  it('InFlightStartsFromTheVehicleAndTheEnergyUsed', () => {
    const result = bingo(outAndBack(), { live: { ...at(0), usedWh: 10, nextItem: 0 } })
    near(result.now!.arrival, 90, 0.01)
    near(result.now!.bingo, 20, 0.01)
    near(result.rows[0]!.arrival, 90 - LEG_PERCENT, 0.01)
  })
  it('WaypointsAlreadyFlownArePassed', () => {
    const result = bingo(outAndBack(), { live: { ...at(LEG), nextItem: 1 } })
    expect(result.rows[0]!.status).toBe('passed')
    near(result.rows[1]!.arrival, 100 - LEG_PERCENT, 0.01)
  })
  it('CellVoltageFollowsTheChemistrysCurve', () => {
    near(cellVoltage('LiIon', 100), 4.20, 1e-9)
    near(cellVoltage('LiIon', 30), 3.57, 1e-9)
    near(cellVoltage('LiIon', 35), (3.57 + 3.65) / 2, 1e-9)
    near(cellVoltage('LiPo', 30), 3.77, 1e-9)
    near(cellVoltage('LiHV', 120), 4.35, 1e-9)
  })
  it('LoadedVoltageSagsByTheCurrentThroughTheResistance', () => {
    const pack: BatteryModel = { chemistry: 'LiIon', cells: 6, resistanceOhm: 0.1 }
    const v = loadedVoltage(pack, 100, 100)
    // V = Voc - (P/V)·R
    near(v, 25.2 - (100 / v) * 0.1, 1e-9)
    near(loadedVoltage(pack, 100, 0), 25.2, 1e-9)
    expect(loadedVoltage(pack, -5, 100)).toBeNaN()
  })
  it('CellsComeFromTheVoltageAtTheChargeLeft', () => {
    expect(cellsFrom(25.1, 100, 50, 'LiIon', 0.05)).toBe(6)
    // a 6S Li-ion pack near empty reads under what 5S reads full
    expect(cellsFrom(20.6, 15, 90, 'LiIon', 0.05)).toBe(6)
    expect(cellsFrom(12.5, 100, 20, 'LiPo', 0.05)).toBe(3)
    expect(cellsFrom(0, 100, 0, 'LiIon', 0.05)).toBe(0)
  })
  it('RowsCarryTheVoltageOnArrivalAndAtBingo', () => {
    const battery: BatteryModel = { chemistry: 'LiIon', cells: 6, resistanceOhm: 0.05 }
    const row = bingo(outAndBack(), { battery }).rows[0]!
    near(row.arrivalVolts, loadedVoltage(battery, row.arrival, 100), 1e-9)
    near(row.bingoVolts, loadedVoltage(battery, row.bingo, 100), 1e-9)
    expect(row.arrivalVolts).toBeGreaterThan(row.bingoVolts)
    expect(bingo(outAndBack()).rows[0]!.bingoVolts).toBeNaN()
  })

  // a 24 V pack of 40 mΩ: the voltage sags by the current through it, and arrives smoothed as the HUD has it
  const fly = (amps: (t: number) => number, seconds: number, drain = 0) => {
    const pack = new PackResistance()
    let smoothed = 0
    for (let t = 0; t <= seconds; t += 0.25) {
      const v = 24 - drain * t - amps(t) * 0.04
      smoothed = smoothed === 0 ? v : v * 0.4 + smoothed * 0.6
      pack.add(t, smoothed, amps(t))
    }
    return pack
  }
  it('PackResistanceComesFromThrottleSteps', () => {
    // 4 A cruise and 12 A climbs, alternating every 8 s
    const pack = fly((t) => (Math.floor(t / 8) % 2 === 0 ? 4 : 12), 120)
    expect(pack.ready).toBe(true)
    near(pack.ohm, 0.04, 0.004)
  })
  it('PackResistanceIgnoresSteadyFlightAndRamps', () => {
    // steady cruise as the pack drains, then a slow ramp in current: no steps to measure
    expect(fly(() => 4, 120, 0.01).steps).toHaveLength(0)
    expect(fly((t) => 4 + t * 0.1, 60).steps).toHaveLength(0)
    expect(fly(() => 4, 10).ohm).toBeNaN()
  })

  const steady: Omit<PpsReading, 't'> = { armed: true, airspeed: 20, climbRate: 0, watts: 110, volts: 22, throttle: 40, roll: 2, pitch: 3, groundWhPerKm: NaN, rpm: 0 }
  const compare = (more: Partial<PpsReading> = {}) => {
    const delta = new PpsDelta()
    for (let t = 0; t <= 10; t += 0.25) delta.add({ ...steady, ...more, t }, flat)
    return delta
  }
  it('DeltaComparesSteadyFlightWithPps', () => {
    const delta = compare()
    expect(delta.notSteady).toBeUndefined()
    const power = delta.rows.find((r) => r.name === 'Power')!
    near(power.predicted, 100, 1e-9)
    near(power.actual, 110, 1e-9)
    near(power.percent, 10, 1e-9)
    expect(delta.points.length).toBeGreaterThan(0)
  })
  it('DeltaWaitsOutClimbsAndTurns', () => {
    expect(compare({ climbRate: 2 }).notSteady).toMatch(/^Climbing/)
    expect(compare({ climbRate: 2 }).rows).toHaveLength(0)
    expect(compare({ roll: 30 }).notSteady).toMatch(/^Turning/)
  })
  it('says what else keeps it from being steady', () => {
    expect(compare({ armed: false }).notSteady).toBe('Not armed')
    expect(compare({ airspeed: 0 }).notSteady).toBe('No airspeed')
    expect(compare({ watts: 0 }).notSteady).toBe('No battery power reading')
    expect(compare({ airspeed: 40 }).notSteady).toBe('Airspeed 40.0 m/s is outside the PPS sweep (10.0 to 30.0 m/s)')
    expect(new PpsDelta().notSteady).toBe('No readings yet')
  })
})

describe('range left', () => {
  const flight: FlightSample[] = Array.from({ length: 40 }, (_, i) => ({ t: i / 4, amps: 5, speed: 20 }))
  it('is the charge left over the mean efficiency', () => {
    const e = estimateRange(flight, { capacity: 10_000, usedMah: 2800, remaining: 72 }, 5000)
    near(e.mahPerKm, 5000 / 72, 1e-9)
    near(e.rangeKm, 7200 / (5000 / 72), 1e-6)
    near(e.minutesLeft, (7.2 / 5) * 60, 1e-9)
    expect(rangeVerdict(e)).toEqual({ level: 'ok', text: 'The range left is 20.7× the distance to home' })
  })
  it('works without BATT_CAPACITY from the share used', () => near(estimateRange(flight, { capacity: 0, usedMah: 2000, remaining: 80 }, 0).leftMah, 8000, 1e-9))
  it('says what it waits for, and when it is short', () => {
    const battery = { capacity: 10_000, usedMah: 9000, remaining: 10 }
    expect(rangeVerdict(undefined).text).toBe('Not connected')
    expect(rangeVerdict(estimateRange(flight, { capacity: 0, usedMah: 0, remaining: 100 }, 0)).text).toMatch(/^No range estimate: set BATT_CAPACITY/)
    expect(rangeVerdict(estimateRange(flight.map((f) => ({ ...f, speed: 0 })), battery, 0)).text).toMatch(/^The range estimate starts/)
    expect(rangeVerdict(estimateRange(flight, battery, 10)).text).toBe('At home: 14.4 km of range left')
    expect(rangeVerdict(estimateRange(flight, battery, 12_000))).toEqual({ level: 'close', text: 'Getting close: the range left is only 1.2× the distance to home' })
    expect(rangeVerdict(estimateRange(flight, battery, 15_000))).toEqual({ level: 'short', text: 'NOT ENOUGH RANGE TO GET HOME: 14.4 km left, home is 15.0 km away' })
  })
})

describe('the aircraft\'s bingo', () => {
  const battery = { chemistry: 'LiIon', cells: 0, parallel: 1, cellMilliohm: 8, liveResistance: false } as const
  const live: LiveAircraft = { lat: O, lng: O, altasl: 100, volts: 24.9, watts: 100, usedWh: 0, usedMah: 0, wpno: 1, windSpeed: 0, windFrom: 0 }
  const params: Record<string, number> = {}
  const run = (items: MissionItem[], o: { ardupilot?: boolean; live?: LiveAircraft | undefined; params?: Record<string, number>; battery?: Partial<typeof battery> | object } = {}) => {
    const { ardupilot = true } = o
    const mission = vehicleMission(items, ardupilot, HOME)!
    return aircraftBingo({
      pps: flat, source: 'Vehicle mission', mission, profile: bingoProfile(mission), ardupilot, margin: 20, battery: { ...battery, ...o.battery },
      param: (n) => (o.params ?? params)[n], live: 'live' in o ? o.live : live, resistance: { ohm: NaN, steps: 2 },
    })
  }
  const home = newItem(MAV_CMD.WAYPOINT, { lat: O, lng: O, alt: 100 })
  it('has no mission with home alone', () => expect(vehicleMission([home], true, HOME)).toBeUndefined())
  it('counts the waypoint flown to from after home on ArduPilot, and from the first item on others', () => {
    const items = [wp(LEG, 0), wp(2 * LEG, 0), rtl]
    expect(run([home, ...items], { live: { ...live, wpno: 2 } }).result.rows.map((r) => r.status === 'passed')).toEqual([true, false, false])
    expect(run(items, { ardupilot: false, live: { ...live, wpno: 1 } }).result.rows.map((r) => r.status === 'passed')).toEqual([true, false, false])
  })
  it('takes the cells from the voltage, and says so', () => {
    expect(run([home, ...outAndBack()]).details).toBe("Vehicle mission · 6S1P Li-ion (from the live voltage), 48 mΩ pack (8 mΩ/cell) · cruise 20.0 m/s · no wind · Descents give nothing back, and turns at the waypoints aren't counted.")
    expect(run([home, ...outAndBack()], { live: undefined }).details).toContain('6S1P Li-ion (assumed; set the cells or connect)')
    expect(run([home, ...outAndBack()], { battery: { cells: 4, parallel: 2, liveResistance: true } }).details).toContain('4S2P Li-ion, 16 mΩ pack (8 mΩ/cell); live: 2 of 5 throttle steps')
  })
  it('flies at AIRSPEED_CRUISE, climbs to RTL_ALTITUDE and compares BATT_CAPACITY', () => {
    const { result, details } = run([home, ...outAndBack()], { params: { AIRSPEED_CRUISE: 25, RTL_ALTITUDE: 100, BATT_CAPACITY: 10_000 } })
    expect(details).toContain('cruise 25.0 m/s')
    near(result.rows[0]!.arrival, 100 - (100 * METERS) / 25 / 3600, 0.01)
    // the climb home of 2 kg by 100 m, at half efficiency
    near(result.rows[0]!.bingo, (100 * METERS) / 25 / 3600 + 20 + (2 * 9.80665 * 100) / 0.5 / 3600, 0.01)
    expect(result.notes[0]).toBe("BATT_CAPACITY (about 223 Wh) differs from PPS's 100 Wh.")
  })
})
