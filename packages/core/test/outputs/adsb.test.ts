import { describe, expect, it } from 'vitest'
import { distanceOf, bearingOf } from '../../src/mission/geodesy.ts'
import { adsbMessage, AdsbStream, altitude12, apiFor, crc24, DEFAULT_SERVER, migrateServer, ModeS, nextDelay, predict, readApi, readSbs, Traffic, type Plane, type PlaneUpdate } from '../../src/outputs/adsb/index.ts'

const Measured = Date.UTC(2026, 6, 14, 12)
/** 1000 m up, eastbound at 100 m/s, received 2 s after its position was measured */
const plane = (o: Partial<Plane> = {}): Plane => ({
  id: 'ABC123', lat: 51, lng: 7, alt: 1000, heading: 90, speed: 100, verticalSpeed: 0, trackKnown: true, onGround: false, callsign: 'TEST', squawk: 1200, category: 'A3', type: 'B738',
  threat: 0, source: 'api', time: Measured + 2000, positionTime: Measured, ...o,
})
const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (h) => Number.parseInt(h, 16))

// TP MissionPlannerTests/Utilities/AdsbPredictionTests.cs
describe('AdsbPredictionTests', () => {
  it('MovesAlongItsTrackAtItsGroundSpeed', () => {
    const p = plane(), to = predict(p, Measured + 2000)
    expect(distanceOf(p, to)).toBeCloseTo(200, -0.5)
    expect(Math.abs(bearingOf(p, to) - 90)).toBeLessThan(0.5)
    expect(to.alt).toBeCloseTo(1000, 6)
  })
  it('ClimbsAtItsVerticalRate', () => { expect(predict(plane({ verticalSpeed: 5 }), Measured + 3000).alt).toBeCloseTo(1015, 6) })
  it('StopsCarryingForwardAfterTheLimit', () => { expect(Math.abs(distanceOf(plane(), predict(plane(), Measured + 60_000)) - 1000)).toBeLessThan(2) })
  it('StaysPutWithoutAUsableTrackOrSpeed', () => {
    for (const p of [plane({ trackKnown: false }), plane({ onGround: true }), plane({ speed: 0 })]) expect(distanceOf(p, predict(p, Measured + 5000))).toBe(0)
  })
  it('NeverMovesBackwards', () => { expect(distanceOf(plane(), predict(plane(), Measured - 1000))).toBe(0) })
  it('WithoutAPositionTimeUsesTheTimeReceived', () => {
    const p = plane({ positionTime: 0 })
    expect(Math.abs(distanceOf(p, predict(p, Measured + 3000)) - 100)).toBeLessThan(1)
  })
  it('OnlyThePreviousDefaultServerIsMigrated', () => {
    expect(migrateServer('https://api.adsb.lol')).toBe(DEFAULT_SERVER)
    expect(migrateServer('https://api.adsb.lol/')).toBe(DEFAULT_SERVER)
    expect(migrateServer('https://example.com/adsb')).toBe('https://example.com/adsb')
    expect(migrateServer('192.168.1.10')).toBe('192.168.1.10')
    expect(migrateServer(null)).toBeNull()
  })
})

describe('web services', () => {
  it('are asked at the pace they allow', () => {
    expect(apiFor('https://opendata.adsb.fi', 51.5, -0.1, 100)).toEqual({ url: 'https://opendata.adsb.fi/api/v3/lat/51.5/lon/-0.1/dist/100', delay: 1100 })
    expect(apiFor('https://opendata.adsb.fi/api/', 51.5, -0.1, 100).url).toBe('https://opendata.adsb.fi/api/v3/lat/51.5/lon/-0.1/dist/100')
    expect(apiFor('https://api.adsb.lol', 51.5, -0.1, 110)).toEqual({ url: 'https://api.adsb.lol/v2/point/51.5/-0.1/110', delay: 3000 })
    expect([nextDelay(1100, 1100, 429, '30'), nextDelay(1100, 1100, 429, '999'), nextDelay(1100, 1100, 429), nextDelay(1100, 8000, 503), nextDelay(1100, 8000, 200)]).toEqual([30_000, 60_000, 2200, 10_000, 1100])
  })
  it('give planes in SI units, where they were when measured', () => {
    const now = 1_790_000_000_000
    const [a, b, ...rest] = readApi({ now: now / 1000 - 1, ac: [
      { hex: '4ca7b5', flight: 'EIN123  ', lat: 53.4, lon: -6.2, alt_baro: 3280, gs: 100, track: 271.5, baro_rate: 1968, squawk: '1200', category: 'A3', t: 'A320', seen_pos: 2.5 },
      { hex: '~2c0001', lat: 53, lon: -6, alt_baro: 'ground', gs: 12 }, { hex: 'abcdef' }, { lat: 1, lon: 2 },
    ] }, now)
    expect(rest).toEqual([])
    expect(a).toMatchObject({ id: '4CA7B5', callsign: 'EIN123', heading: 271.5, trackKnown: true, squawk: 1200, type: 'A320', positionTime: now - 3500 })
    expect([a!.alt, a!.speed, a!.verticalSpeed].map((v) => Math.round(v! * 100) / 100)).toEqual([1000, 51.44, 10])
    expect(b).toMatchObject({ id: '2C0001', onGround: true, trackKnown: false, alt: 0 })
    expect(readApi('nonsense', now)).toEqual([])
  })
})

// The messages and their values are those of "The 1090 Megahertz Riddle" (mode-s.org), chapters 4 to 7
const even = '8D40621D58C382D690C8AC2863A7', odd = '8D40621D58C386435CC412692AD6'
describe('Mode S', () => {
  it('checks the parity', () => {
    expect(crc24(hex(even))).toBe(0)
    const bad = hex(even)
    bad[6]! ^= 1
    expect(new ModeS().read(bad, 0)).toBeUndefined()
  })
  it('finds a position from an even and an odd message', () => {
    const m = new ModeS()
    expect(m.read(hex(odd), 1000)).toBeUndefined()
    const p = m.read(hex(even), 2000)!
    expect([p.id, p.lat!.toFixed(4), p.lng!.toFixed(4), Math.round(p.alt! / 0.3048)]).toEqual(['40621D', '52.2572', '3.9194', 38000])
    expect(new ModeS().read(hex(even), 1000)).toBeUndefined()
    // the newer one is odd; and two that are too far apart say nothing
    const n = new ModeS()
    n.read(hex(even), 1000)
    expect(n.read(hex(odd), 2000)!.lat!.toFixed(4)).toBe('52.2658')
    const late = new ModeS()
    late.read(hex(even), 1000)
    expect(late.read(hex(odd), 40_000)).toBeUndefined()
  })
  it('reads velocity and identity', () => {
    const v = new ModeS().read(hex('8D485020994409940838175B284F'), 0)!
    expect([v.id, (v.speed! / 0.51444).toFixed(1), v.heading!.toFixed(2), Math.round((v.verticalSpeed! / 0.3048) * 60)]).toEqual(['485020', '159.2', '182.88', -832])
    expect(new ModeS().read(hex('8DA05F219B06B6AF189400CBC33F'), 0)!.heading!.toFixed(2)).toBe('243.98')
    expect(new ModeS().read(hex('8D4840D6202CC371C32CE0576098'), 0)).toMatchObject({ id: '4840D6', callsign: 'KLM1023' })
  })
  it('reads altitudes in Gillham code', () => {
    expect(altitude12(0)).toBeUndefined()
    // D4 B1 and C4: Mode C code 0244's neighbors climb in hundreds
    const all = Array.from({ length: 4096 }, (_, i) => i).filter((i) => !(i & 0x10)).flatMap((i) => altitude12(i) ?? [])
    expect(new Set(all).size).toBe(all.length)
    expect(Math.min(...all)).toBe(-1200)
    expect(Math.max(...all)).toBe(126_700)
    // a Gray code: one step up changes one pulse
    const codes = new Map(Array.from({ length: 4096 }, (_, i) => i).filter((i) => !(i & 0x10)).map((i) => [altitude12(i), i] as const))
    for (let ft = -1200; ft < 126_700; ft += 100) expect((codes.get(ft)! ^ codes.get(ft + 100)!).toString(2).replaceAll('0', '')).toBe('1')
  })
})

describe('a receiver’s port', () => {
  const beast = (type: string, message: Uint8Array) => [0x1a, type.charCodeAt(0), ...[1, 2, 3, 0x1a, 5, 6, 0x1a, ...message].flatMap((b) => (b === 0x1a ? [b, b] : [b]))]
  const read = (bytes: number[] | Uint8Array, size: number) => {
    const s = new AdsbStream(), out: PlaneUpdate[] = []
    for (let i = 0; i < bytes.length; i += size) out.push(...s.push(Uint8Array.from(bytes.slice(i, i + size)), 1000))
    return out
  }
  const text = (s: string) => [...new TextEncoder().encode(s)]

  it('is Beast, with escapes, however it is cut up', () => {
    const bytes = [...beast('3', hex(odd)), ...beast('1', hex('1a1a')), ...beast('2', hex('5d4ca2d15c1a3f')), ...beast('3', hex(even))]
    for (const size of [1, 2, 7, 1000]) {
      const [p, ...more] = read(bytes, size)
      expect(more).toEqual([])
      expect(p!.lat!.toFixed(4)).toBe('52.2572')
    }
    // a frame cut short doesn't take the next one with it
    expect(read([...beast('3', hex(odd)), ...beast('3', hex(odd)).slice(0, 9), ...beast('3', hex(even))], 5)).toHaveLength(1)
  })
  it('is AVR', () => { expect(read(text(`*${odd};\r\n*${even};\n`), 3)[0]!.lng!.toFixed(4)).toBe('3.9194') })
  it('is BaseStation', () => {
    const lines = 'MSG,1,111,11111,4CA2D6,111111,2026/12/17,09:00:00.000,2026/12/17,09:00:00.000,EIN9XX  ,,,,,,,,,,,0\r\n'
      + 'MSG,3,111,11111,4CA2D6,111111,2026/12/17,09:00:00.000,2026/12/17,09:00:00.000,,37000,,,51.45735,-1.02826,,,0,0,0,0\r\n'
      + 'MSG,4,111,11111,4CA2D6,111111,2026/12/17,09:00:00.000,2026/12/17,09:00:00.000,,,420.0,179.0,,,-64,,,,,\r\n'
    const [a, b, c] = read(text(lines), 11)
    expect(a).toEqual({ id: '4CA2D6', callsign: 'EIN9XX' })
    expect(b).toMatchObject({ lat: 51.45735, lng: -1.02826, onGround: false })
    expect(b!.alt).toBeCloseTo(11277.6, 1)
    expect(c).toMatchObject({ heading: 179, trackKnown: true })
    expect(readSbs('MSG,3,1,1,4CA2D6,1,,,,,,1000,,,0,0,,,,,,', 0)).toBeUndefined()
  })
})

describe('the traffic', () => {
  const message = { ICAO_address: 0xa1234, lat: 510000000, lon: 70000000, altitude: 500_000, heading: 18000, hor_velocity: 5000, ver_velocity: -100, flags: 0xff, squawk: 7000, altitude_type: 1, callsign: 'GABCD', emitter_type: 1, tslc: 2 }
  it('keeps what came before the position, and drops a plane after 30 s', () => {
    const t = new Traffic()
    t.apply({ id: '4CA2D6', callsign: 'EIN9XX' }, 'receiver', 0)
    expect(t.list()).toEqual([])
    t.apply({ id: '4CA2D6', lat: 1, lng: 2, positionTime: 1000 }, 'receiver', 1000)
    t.apply({ id: '4CA2D6', speed: 100 }, 'receiver', 2000)
    expect(t.list()).toMatchObject([{ callsign: 'EIN9XX', lat: 1, speed: 100, time: 2000 }])
    t.expire(31_000)
    expect(t.list()).toHaveLength(1)
    t.expire(32_001)
    expect(t.list()).toEqual([])
  })
  it('knows one plane by one address whoever tells of it, and the own receiver goes first', () => {
    const t = new Traffic()
    t.vehicle(message, 5000)
    t.apply(readApi({ ac: [{ hex: '0a1234', lat: 40, lon: 7 }] }, 6000)[0]!, 'api', 6000)
    expect(t.list()).toMatchObject([{ id: '0A1234', lat: 51, alt: 500, heading: 180, speed: 50, verticalSpeed: -1, category: 'A1', source: 'vehicle', positionTime: 3000 }])
  })
  it('has the threat COLLISION told, also when the plane is heard again', () => {
    const t = new Traffic()
    t.vehicle(message, 0)
    t.collision(0xa1234, 2, 100)
    t.vehicle(message, 1000)
    expect(t.list()[0]!.threat).toBe(2)
    t.vehicle(message, 40_000)
    t.expire(40_000)
    expect(t.list()[0]!.threat).toBe(0)
  })
  it('has the vehicle’s obstacles as circles, for 10 s', () => {
    const t = new Traffic()
    t.vehicle({ ...message, callsign: 'OA_DB', emitter_type: 255, squawk: 350 }, 0)
    expect(t.list()[0]!.obstacle).toBe(3.5)
    expect(t.toVehicle({ lat: 51, lng: 7 }, 0)).toEqual([])
    t.expire(10_001)
    expect(t.list()).toEqual([])
  })
  it('tells the vehicle of the nearest ten within 10 km that it hasn’t heard itself', () => {
    const t = new Traffic()
    t.vehicle(message, 0)
    for (let i = 0; i < 12; i++) t.apply({ id: `10000${i.toString(16).toUpperCase()}`, lat: 51 + 0.005 * (12 - i), lng: 7, positionTime: 0 }, 'api', 0)
    t.apply({ id: '200000', lat: 52, lng: 7 }, 'api', 0)
    expect(t.toVehicle({ lat: 51, lng: 7 }, 0).map((p) => p.id)).toEqual(['b', 'a', '9', '8', '7', '6', '5', '4', '3', '2'].map((d) => `10000${d}`.toUpperCase()))
  })
  it('makes ADSB_VEHICLE of one', () => {
    expect(adsbMessage(plane({ speed: 0, time: 2000, positionTime: 2000 }), 3000)).toEqual({
      ICAO_address: 0xabc123, lat: 510000000, lon: 70000000, altitude: 1_000_000, heading: 9000, hor_velocity: 0, ver_velocity: 0, flags: 63, squawk: 1200, altitude_type: 1, callsign: 'TEST', emitter_type: 3, tslc: 1,
    })
  })
})
