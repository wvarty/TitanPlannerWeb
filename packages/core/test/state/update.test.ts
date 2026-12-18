import { describe, expect, it } from 'vitest'
import { MAV_CMD } from '../../src/mavlink/index.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { CurrentState } from '../../src/state/current-state.ts'
import { SharedState } from '../../src/state/shared.ts'
import { speechConversion } from '../../src/state/speech.ts'
import { displayUnits } from '../../src/util/units.ts'
import { FakeVehicle, Rig, T0 } from './vehicle.ts'

const M = 1 / 111194.92664455873 // degrees of latitude in a meter, on the sphere GetDistance uses

describe('update (TP UpdateCurrentSettings)', () => {
  it('runs at 20 Hz at most', () => {
    const rig = new Rig()
    rig.vehicle.packetsNotLost = 90
    rig.vehicle.packetsLost = 10
    rig.cs.update(T0 + 50)
    expect(rig.cs.linkqualitygcs).toBe(0)
    rig.cs.update(T0 + 51)
    expect(rig.cs.linkqualitygcs).toBe(90)
    rig.vehicle.packetsLost = 90
    rig.cs.update(T0 + 60)
    expect(rig.cs.linkqualitygcs).toBe(90)
    rig.cs.update(T0 + 60, true)
    expect(rig.cs.linkqualitygcs).toBe(50)
  })
  it('the link quality falls each second of nothing, and is 0 after 10 seconds', () => {
    const rig = new Rig()
    rig.vehicle.packetsNotLost = 999
    rig.vehicle.packetsLost = 1
    rig.cs.update(T0 + 900)
    expect(rig.cs.linkqualitygcs).toBe(99)
    // MainV2.SerialReader: times 0.8 for each second with no packet
    rig.cs.update(T0 + 1000)
    expect(rig.cs.linkqualitygcs).toBe(79)
    rig.cs.update(T0 + 2500)
    expect(rig.cs.linkqualitygcs).toBe(63)
    rig.cs.update(T0 + 10_000)
    expect(rig.cs.linkqualitygcs).toBe(10)
    rig.cs.update(T0 + 10_100)
    expect(rig.cs.linkqualitygcs).toBe(0)
  })

  const fly = (rig: Rig, seconds: number, groundspeed: number, step = 100) => {
    for (let t = 0; t < seconds * 1000; t += step) {
      rig.read('VFR_HUD', { groundspeed }, step)
      rig.cs.update()
    }
  }
  it('counts the distance while armed and moving', () => {
    const rig = new Rig()
    fly(rig, 10, 5)
    expect(rig.cs.distTraveled).toBe(0)
    rig.heartbeat(true)
    fly(rig, 60, 5)
    expect(rig.cs.distTraveled).toBeCloseTo(300, 6)
    fly(rig, 60, 0.17)
    expect(rig.cs.distTraveled).toBeCloseTo(300, 6)
  })
  it('a gap in the telemetry counts for 10 seconds at most', () => {
    const rig = new Rig()
    rig.heartbeat(true)
    fly(rig, 1, 5)
    const before = rig.cs.distTraveled
    rig.read('VFR_HUD', { groundspeed: 5 }, 60_000)
    rig.cs.update()
    expect(rig.cs.distTraveled - before).toBeCloseTo(50, 6)
  })
  it('counts the time in the air while armed with the throttle up or moving', () => {
    const rig = new Rig()
    rig.heartbeat(true)
    fly(rig, 75, 5)
    expect(rig.cs.timeInAir).toBe(75)
    expect(rig.cs.timeInAirMinSec).toBeCloseTo(1.15, 9)
    fly(rig, 10, 1)
    expect(rig.cs.timeInAir).toBe(75)
    for (let i = 0; i < 5; i++) {
      rig.read('VFR_HUD', { groundspeed: 0, throttle: 30 }, 1000)
      rig.cs.update()
    }
    expect(rig.cs.timeInAir).toBe(80)
    // the time since arming starts again, the other goes on
    rig.heartbeat(false)
    rig.heartbeat(true)
    expect([rig.cs.timeInAir, rig.cs.timeSinceArmInAir]).toEqual([80, 0])
  })
  it('works out the wind until the vehicle sends it', () => {
    const rig = new Rig()
    rig.read('ATTITUDE', { yaw: 0 })
    rig.read('GPS_RAW_INT', { fix_type: 3, vel: 1500, cog: 0 })
    for (let i = 0; i < 1000; i++) {
      rig.read('VFR_HUD', { airspeed: 20, groundspeed: 15 }, 1000)
      rig.cs.update()
    }
    // a head wind of 5 m/s from the north
    expect(rig.cs.wind_vel).toBeCloseTo(5, 2)
    expect(Math.min(rig.cs.wind_dir, 360 - rig.cs.wind_dir)).toBeCloseTo(0, 6)
    rig.read('WIND', { direction: 90, speed: 3 }, 1000)
    rig.cs.update()
    expect([rig.cs.wind_dir, rig.cs.wind_vel]).toEqual([90, 3])
  })
  it('asks for the streams at once, then every 38 seconds, but not in playback', () => {
    const rig = new Rig()
    const asked: number[] = []
    let first: { stream: number; rate: number }[] = []
    rig.cs.onStreamsDue((r) => {
      asked.push(rig.vehicle.time - T0)
      first = r
    })
    for (let i = 0; i < 80; i++) {
      rig.vehicle.time += 1000
      rig.cs.update()
    }
    expect(asked).toEqual([1000, 39000, 77000])
    expect(first).toEqual([
      { stream: 2, rate: 2 }, { stream: 6, rate: 2 }, { stream: 10, rate: 4 }, { stream: 11, rate: 4 }, { stream: 12, rate: 2 },
      { stream: 1, rate: 2 }, { stream: 3, rate: 2 },
    ])
    rig.vehicle.playback = true
    rig.vehicle.time += 60_000
    rig.cs.update()
    expect(asked).toHaveLength(3)
  })
  it('climb rate from the altitude, until VFR_HUD gives it', () => {
    const rig = new Rig()
    const at = (relative_alt: number, ms: number) => rig.read('GLOBAL_POSITION_INT', { relative_alt }, ms)
    at(1000, 0)
    at(2000, 500)
    expect([rig.cs.climbrate, rig.cs.verticalspeed]).toEqual([2, 2])
    at(2100, 100) // too soon
    expect(rig.cs.climbrate).toBe(2)
    rig.read('VFR_HUD', { climb: 0.5 })
    at(5000, 900)
    expect([rig.cs.climbrate, rig.cs.verticalspeed]).toEqual([0.5, 3])
  })
  it('altoffsethome lowers the altitude', () => {
    const rig = new Rig()
    rig.cs.altoffsethome = 10
    rig.read('GLOBAL_POSITION_INT', { relative_alt: 35000 })
    expect(rig.cs.alt).toBe(25)
  })
  it('acceleration from the airspeed, and slow flight by AIRSPEED_MIN', () => {
    const rig = new Rig()
    rig.vehicle.param('AIRSPEED_MIN', 12)
    rig.read('AIRSPEED', { id: 0, airspeed: 10 })
    expect(rig.cs.lowairspeed).toBe(true)
    rig.read('AIRSPEED', { id: 0, airspeed: 14 }, 2000)
    expect(rig.cs.accel_air).toBe(2)
    expect(rig.cs.lowairspeed).toBe(false)
    rig.read('VFR_HUD', { airspeed: 10, groundspeed: 5 })
    // VFR_HUD's is for a vehicle in the air with a healthy sensor
    expect([rig.cs.lowairspeed, rig.cs.lowgroundspeed]).toEqual([false, true])
    const bits = { onboard_control_sensors_enabled: 0x8010, onboard_control_sensors_health: 0x8010 }
    rig.read('SYS_STATUS', bits)
    rig.heartbeat(true)
    fly(rig, 3, 5)
    rig.read('VFR_HUD', { airspeed: 10, groundspeed: 5 })
    expect(rig.cs.lowairspeed).toBe(true)
  })
  it('resetInternals starts again, but keeps the position', () => {
    const rig = new Rig()
    rig.read('GLOBAL_POSITION_INT', { lat: 342000000, lon: -1185000000 })
    rig.heartbeat(true)
    fly(rig, 5, 5)
    rig.cs.addStatusText(6, 'hello')
    rig.shared.rates = { attitude: 10, position: 3, status: 3, sensors: 3, rc: 3 }
    rig.cs.resetInternals()
    expect(rig.cs).toMatchObject({ mode: 'Unknown', distTraveled: 0, timeInAir: 0, messages: [], lat: 34.2, rateattitude: 10, raterc: 3, voltageflag: 4 })
    rig.heartbeat(true)
    expect(rig.cs.mode).toBe('Loiter')
  })
})

describe('places', () => {
  it('distance and direction to home', () => {
    const rig = new Rig()
    const { cs } = rig
    expect([cs.DistToHome, cs.AZToMAV, cs.ELToMAV]).toEqual([0, 0, 0])
    cs.HomeLocation = { lat: 60, lng: 10, alt: 100 }
    // 0.01 degrees north and, at 60 degrees where they are half as long, 0.02 east
    Object.assign(cs, { lat: 60.01, lng: 10.02, altasl: 100 + 1113.195 * Math.SQRT2 })
    expect(cs.DistToHome).toBeCloseTo(1113.195 * Math.SQRT2, 3)
    expect(cs.ELToMAV).toBeCloseTo(45, 6)
    expect(cs.AZToMAV).toBeCloseTo(45, 6)
    cs.groundspeed = 10
    expect(cs.toh).toBe(157)
    cs.wp_dist = 99
    expect(cs.tot).toBe(9)
    // a tracker, shared by every vehicle, stands in for home
    cs.TrackerLocation = { lat: 60.01, lng: 10.02, alt: 0 }
    expect(cs.DistToHome).toBe(0)
    cs.Base = { lat: 60.01, lng: 10, alt: 0 }
    expect(cs.DistFromMovingBase).toBeCloseTo(1113.195 * 2 * Math.cos((60.01 * Math.PI) / 180), 3)
  })
  it('what is static in TP is shared by the vehicles', () => {
    const shared = new SharedState()
    const [a, b] = [new CurrentState(new FakeVehicle(), shared), new CurrentState(new FakeVehicle(), shared)]
    expect(b.KIndex).toBe(-1)
    shared.kIndex = 4
    a.PlannedHomeLocation = { lat: 5, lng: 6, alt: 7 }
    a.TrackerLocation = { lat: 1, lng: 2, alt: 3 }
    a.HomeLocation = { lat: 9, lng: 9, alt: 9 }
    expect([b.KIndex, b.PlannedHomeLocation.lat, b.TrackerLocation.lat, b.HomeLocation.lat]).toEqual([4, 5, 1, 0])
  })
  it('turning', () => {
    const { cs } = new Rig()
    Object.assign(cs, { roll: 45, groundspeed: 20 })
    expect(cs.turnrate).toBeCloseTo((45 * 9.80665) / 20, 9)
    expect(cs.turng).toBeCloseTo(Math.SQRT2, 9)
    expect(cs.radius).toBeCloseTo(400 / 9.80665, 9)
    cs.groundspeed = 1
    expect([cs.turnrate, cs.radius]).toEqual([0, 0])
  })
  it('the battery left, in km', () => {
    const { cs } = new Rig()
    Object.assign(cs, { groundspeed: 10, current: 18, battery_remaining: 75, battery_usedmah: 1000 })
    expect(cs.battery_mahperkm).toBeCloseTo(500, 9)
    expect(cs.battery_kmleft).toBeCloseTo((4000 - 1000) / 500, 9)
  })
  it('the range the radio has left', () => {
    const { cs } = new Rig()
    cs.HomeLocation = { lat: 60, lng: 10, alt: 0 }
    Object.assign(cs, { lat: 60.01, lng: 10, rssi: 100, noise: 100 - 1.9 * 11, remrssi: 100, remnoise: 0 })
    expect(cs.DistRSSIRemain).toBeCloseTo(1113.195 * 2, 3)
  })
})

describe('GeoFenceDist', () => {
  const at = (command: number, p1: number, north: number, east: number): MissionItem =>
    ({ command, frame: 0, p1, p2: 0, p3: 0, p4: 0, lat: north * M, lng: east * M, alt: 0 })
  const square = (command: number, half: number): MissionItem[] =>
    [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([n, e]) => at(command, 4, n! * half, e! * half))
  const rig = (north: number, east: number, ...items: MissionItem[]) => {
    const r = new Rig()
    items.forEach((item, i) => r.vehicle.fence.set(i, item))
    Object.assign(r.cs, { lat: north * M, lng: east * M })
    return r.cs
  }

  it('99999 without a fence, a return point being none', () => {
    expect(rig(0, 0).GeoFenceDist).toBe(99999)
    expect(rig(0, 0, at(MAV_CMD.FENCE_RETURN_POINT, 0, 0, 0)).GeoFenceDist).toBe(99999)
  })
  it('inside a polygon, the nearest side; 0 outside', () => {
    const fence = square(MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, 100)
    expect(rig(70, 10, ...fence).GeoFenceDist).toBeCloseTo(30, 2)
    expect(rig(130, 10, ...fence).GeoFenceDist).toBe(0)
  })
  it('outside an exclusion polygon, the nearest side or corner; 0 inside', () => {
    const fence = square(MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION, 100)
    expect(rig(150, 0, ...fence).GeoFenceDist).toBeCloseTo(50, 2)
    expect(rig(130, 140, ...fence).GeoFenceDist).toBeCloseTo(50, 2)
    expect(rig(0, 0, ...fence).GeoFenceDist).toBe(0)
  })
  it('circles', () => {
    expect(rig(60, 0, at(MAV_CMD.FENCE_CIRCLE_INCLUSION, 100, 0, 0)).GeoFenceDist).toBeCloseTo(40, 3)
    expect(rig(101, 0, at(MAV_CMD.FENCE_CIRCLE_INCLUSION, 100, 0, 0)).GeoFenceDist).toBe(0)
    expect(rig(160, 0, at(MAV_CMD.FENCE_CIRCLE_EXCLUSION, 100, 0, 0)).GeoFenceDist).toBeCloseTo(60, 3)
    expect(rig(60, 0, at(MAV_CMD.FENCE_CIRCLE_EXCLUSION, 100, 0, 0)).GeoFenceDist).toBe(0)
  })
  it('a circle about home, unknown without one', () => {
    const cs = rig(60, 0, at(MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION, 100, 0, 0))
    expect(cs.GeoFenceDist).toBe(0)
    cs.HomeLocation = { lat: 10 * M, lng: 0, alt: 0 }
    expect(cs.GeoFenceDist).toBeCloseTo(50, 3)
  })
  it('two polygons one after the other are two', () => {
    const inner = square(MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, 50)
    const outer = square(MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, 100)
    expect(rig(20, 0, ...outer, ...inner).GeoFenceDist).toBeCloseTo(30, 2)
    expect(rig(70, 0, ...outer, ...inner).GeoFenceDist).toBe(0)
  })
})

describe('speechConversion', () => {
  it('fills in the values, in the display units', () => {
    const { cs } = new Rig()
    cs.options.units = displayUnits({ altunits: 'Feet', speedunits: 'kph' })
    Object.assign(cs, { alt: 100, airspeed: 10, groundspeed: 12, battery_voltage: 15.678, battery_remaining: 42, timeInAir: 3725, mode: 'Loiter', wpno: 0 })
    expect(speechConversion(cs, '{mode} at {alt} {altunit}, {asp} {speedunit}, {wpn}')).toBe('Loiter at 328 ft, 36 kph, Home')
    expect(speechConversion(cs, '{batv} {batp} {timeinair} {sysid}')).toBe('15.68 42 01:02:05 1')
    cs.wpno = 7
    expect(speechConversion(cs, '{wpn}')).toBe('7')
  })
  it('then any property by its name', () => {
    const { cs } = new Rig()
    Object.assign(cs, { roll: 12.345, armed: true, satcount: 11, groundspeed: 10 })
    cs.options.units = displayUnits({ speedunits: 'kph' })
    expect(speechConversion(cs, '{roll} {armed} {groundspeed} {nothing}')).toBe('12.3 True 36.0 {nothing}')
  })
})
