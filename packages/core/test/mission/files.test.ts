import { describe, expect, it } from 'vitest'
import { MAV_CMD } from '../../src/mavlink/generated/enums.ts'
import { formatDouble, formatFixed, formatFloat, formatRoundTrip, shortFloat, tryParseDouble } from '../../src/mission/dotnet.ts'
import { readFence, readMissionFile, readMissionJson, readRally, readWaypoints, writeFence, writeMissionJson, writeRally, writeWaypoints } from '../../src/mission/files.ts'
import { newItem } from '../../src/mission/items.ts'

const f = Math.fround
const home = { lat: 34.98405441, lng: -117.86342031, alt: 702.5 }
const items = [
  newItem(MAV_CMD.TAKEOFF, { alt: 60, p1: 15 }),
  newItem(MAV_CMD.WAYPOINT, { lat: -34.984054412, lng: 117.863420312, alt: f(100.1), p1: f(0.1), frame: 10 }),
  newItem(MAV_CMD.DO_CHANGE_SPEED, { p1: 1, p2: f(123456.78), p3: -1, frame: 0 }),
]

describe('numbers as .NET writes them', () => {
  it('in full', () => {
    expect([0, -0, 1, 0.1, 0.0001, 0.00001, 1e15, 1e14, 123456789012345680, NaN, -Infinity].map(formatDouble))
      .toEqual(['0', '0', '1', '0.1', '0.0001', '1E-05', '1E+15', '100000000000000', '1.23456789012346E+17', 'NaN', '-Infinity'])
    expect([f(0.1), 1e7, 12345678, 1234567].map(formatFloat)).toEqual(['0.1', '1E+07', '1.234568E+07', '1234567'])
    expect([0.1, f(0.1), 1 / 3].map(formatRoundTrip)).toEqual(['0.1', '0.10000000149011612', '0.33333333333333331'])
    expect([f(0.1), f(123456.78), 5].map(shortFloat)).toEqual([0.1, 123456.78, 5])
  })
  it('in so many decimals, halves away from zero', () => {
    expect([[0.125, 2], [-0.125, 2], [2.5, 0], [0.004, 2], [-0.004, 2], [1.005, 2], [999.995, 2]].map(([x, d]) => formatFixed(x!, d!)))
      .toEqual(['0.13', '-0.13', '3', '0.00', '0.00', '1.01', '1000.00'])
    expect(formatFixed(1.5, 4, 3)).toBe('1.5')
    expect(formatFixed(1234567.891, 2, 0, true)).toBe('1,234,567.89')
  })
  it('are read as it reads them', () => {
    expect(['1', ' -1.5 ', '1e3', '.5', '1,234.5', '', 'x', '1.2.3', '0x10'].map(tryParseDouble)).toEqual([1, -1.5, 1000, 0.5, 1234.5, undefined, undefined, undefined, undefined])
  })
})

describe('.waypoints', () => {
  const text = writeWaypoints(home, items)
  it('is written as TP writes it', () => {
    expect(text).toBe([
      'QGC WPL 110',
      '0\t1\t0\t16\t0\t0\t0\t0\t34.9840544\t-117.8634203\t702.500000\t1',
      '1\t0\t3\t22\t15.00000000\t0.00000000\t0.00000000\t0.00000000\t0.00000000\t0.00000000\t60.000000\t1',
      '2\t0\t10\t16\t0.10000000\t0.00000000\t0.00000000\t0.00000000\t-34.98405441\t117.86342031\t100.100000\t1',
      '3\t0\t0\t178\t1.00000000\t123456.78000000\t-1.00000000\t0.00000000\t0.00000000\t0.00000000\t0.000000\t1',
      '',
    ].join('\r\n'))
    expect(writeWaypoints(undefined, [])).toBe('QGC WPL 110\r\n0\t1\t0\t0\t0\t0\t0\t0\t0\t0\t0\t1\r\n')
  })
  it('comes back the same', () => {
    const back = readMissionFile(text)
    expect(back.errors).toEqual([])
    expect(back.home).toMatchObject({ command: 16, frame: 0, lat: 34.9840544, alt: 702.5 })
    expect(back.items.map((i) => ({ ...i, lat: 0, lng: 0 }))).toEqual(items.map((i) => ({ ...i, lat: 0, lng: 0 })))
    expect(writeWaypoints(home, back.items)).toBe(text)
  })
  it('is read as TP reads it', () => {
    const back = readWaypoints('\uFEFFQGC WPL 110\n# note\n1 0 3 WAYPOINT 0 0 0 0 10 20 30 1\n2,0,3,99,0,0,0,0,1,2,3,1\nshort line\n3 0 3 16 x 0 0 0 1 2 3 1\n')
    expect(back.home).toEqual(newItem(0, { frame: 0 }))
    expect(back.items).toEqual([newItem(16, { lat: 10, lng: 20, alt: 30 }), newItem(0, { lat: 1, lng: 2, alt: 3 })])
    expect(back.errors).toEqual(['Line invalid\n3 0 3 16 x 0 0 0 1 2 3 1'])
    expect(() => readWaypoints('hello')).toThrow('Invalid Waypoint file')
    expect(() => readWaypoints('')).toThrow()
  })
})

describe('.mission', () => {
  const text = writeMissionJson(home, items)
  it('is laid out as TP\'s', () => {
    expect(text.startsWith('{\r\n  "fileType": null,\r\n  "geoFence": null,\r\n  "groundStation": "MissionPlanner",\r\n  "mission": {\r\n    "cruiseSpeed": 0,\r\n    "firmwareType": 0,\r\n    "hoverSpeed": 0,\r\n    "items": [\r\n      {\r\n        "autoContinue": false,\r\n        "command": 22,\r\n        "doJumpId": 0,\r\n        "frame": 3,\r\n        "params": [\r\n          15.0,\r\n          0.0,')).toBe(true)
    expect(text.endsWith('    "plannedHomePosition": [\r\n      34.98405441,\r\n      -117.86342031,\r\n      702.5\r\n    ],\r\n    "vehicleType": 0,\r\n    "version": 0\r\n  },\r\n  "rallyPoints": null,\r\n  "version": 1\r\n}')).toBe(true)
    expect(text).toContain('          0.10000000149011612,\r\n')
    expect(writeMissionJson(undefined, [])).toContain('"items": [],')
  })
  it('comes back the same', () => {
    const back = readMissionFile(text)
    expect(back.items).toEqual(items)
    expect(back.home).toMatchObject(home)
    expect(writeMissionJson(back.home, back.items)).toBe(text)
  })
  it('takes QGroundControl\'s plans, with what is in their complex items', () => {
    const item = (command: number, type: string | undefined, params: (number | null)[]) => ({ command, type, params, frame: 3 })
    const back = readMissionJson(JSON.stringify({
      fileType: 'Plan', mission: {
        cruiseSpeed: 15.5, plannedHomePosition: [1, 2, 3],
        items: [
          item(22, 'SimpleItem', [null, 0, 0, null, 4, 5, 6]),
          { type: 'ComplexItem', complexItemType: 'survey', TransectStyleComplexItem: { Items: [item(16, 'SimpleItem', [0, 0, 0, 0, 7, 8, 9])] } },
          { type: 'ComplexItem', complexItemType: 'fwLandingPattern' }, { type: 'Other' }, item(20, undefined, []),
        ],
      },
    }))
    expect(back.home).toMatchObject({ lat: 1, lng: 2, alt: 3 })
    expect(back.items.map((i) => [i.command, i.p1, i.lat, i.alt])).toEqual([[22, 0, 4, 6], [16, 0, 7, 9], [20, 0, 0, 0]])
    expect(() => readMissionJson('{}')).toThrow()
    expect(() => readMissionJson('{"mission":')).toThrow()
  })
})

describe('.fen and .ral', () => {
  it('come back the same', () => {
    const corners = [{ lat: 1.5, lng: 2 }, { lat: 1, lng: 3 }, { lat: 2.123456789, lng: 3 }]
    const fence = writeFence({ lat: 1.2, lng: 2.5 }, corners, '1.3.83')
    expect(fence).toBe('#saved by APM Planner 1.3.83\r\n1.2 2.5\r\n1.5 2\r\n1 3\r\n2.123456789 3\r\n1.5 2\r\n')
    expect(readFence(fence)).toEqual({ returnPoint: { lat: 1.2, lng: 2.5 }, corners })
    expect(() => readFence('# nothing')).toThrow()
    const points = [newItem(MAV_CMD.RALLY_POINT, { lat: -35.1234567, lng: 149.7654321, alt: 40 })]
    const rally = writeRally(points, '1.3.83')
    expect(rally).toBe('#saved by Mission Planner 1.3.83\r\nRALLY\t-35.1234567\t149.7654321\t40\t0\t0\t0\r\n')
    expect(readRally(rally)).toEqual(points)
  })
})
