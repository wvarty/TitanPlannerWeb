import { describe, expect, it } from 'vitest'
import { encodeV2, MAV_FRAME } from '@tgcs/core/mavlink/index.ts'
import { newpos, distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { toolList } from '../src/tools/list.ts'
import { sensorRows } from '../src/tools/sensors.ts'
import type { AppWindow } from '../src/windows/registry.ts'
import { asJson, bytesFromHex, bytesFromList, decodePacket } from '../src/windows/tools/decode.ts'
import { gimbalTarget } from '../src/windows/tools/gimbal.ts'
import { newCommand, readCommands, writeCommands } from '../src/windows/tools/mission-commands.ts'
import { arcPath, ProximityMap } from '../src/windows/tools/proximity-map.ts'
import { restoredText, restoreParams, type RestorePort } from '../src/windows/tools/restore.ts'

const View = () => null
const w = (id: string, title: string, tool?: AppWindow['tool']): AppWindow => ({ id, title, View, ...(tool ? { tool } : {}) })

describe('the Tools window', () => {
  const windows = [w('a', 'Set QNH', { group: 'Vehicle', text: "Set the barometer's ground pressure", press: 'Set' }), w('b', 'Formation', { group: 'Swarm', text: 'Fly several vehicles in formation' }), w('c', 'Tools')]
  it('lists by group what has a place there', () => {
    const { groups, all } = toolList(windows, '')
    expect(groups.map((g) => [g.group, g.rows.map((r) => r.press)])).toEqual([['Vehicle', ['Set']], ['Swarm', ['Open']]])
    expect(all).toBe(2)
  })
  it('finds a tool by every word of its section, name, description and button', () => {
    expect(toolList(windows, 'SWARM open').groups[0]!.rows[0]!.id).toBe('b')
    expect(toolList(windows, 'pressure set').shown).toBe(1)
    expect(toolList(windows, 'pressure open').shown).toBe(0)
  })
  it('shows the sensors present first, and says nothing of the health of one that is off', () => {
    const rows = sensorRows(0b1001, 0b1011, 0b0001)
    expect(rows.slice(0, 4).map((r) => [r.name, r.state])).toEqual([['Gyro', 'ok'], ['Accelerometer', 'off'], ['Barometer', 'bad'], ['Compass', 'absent']])
    expect(rows.some((r) => /extension/i.test(r.name))).toBe(false)
  })
})

describe('decoding a packet', () => {
  const bytes = encodeV2('HEARTBEAT', { type: 2, autopilot: 3, mavlink_version: 3 }, { sysid: 7 })
  const hex = Buffer.from(bytes).toString('hex')
  it('reads hex, and lists of bytes in hex or decimal', () => {
    for (const b of [bytesFromHex(hex), bytesFromHex(hex.match(/../g)!.join(' ').toUpperCase()), bytesFromList([...bytes].map((x) => `0x${x.toString(16)}`).join()), bytesFromList([...bytes].join(' '))])
      expect(decodePacket(b)?.sysid).toBe(7)
    expect(JSON.parse(asJson(decodePacket(bytes)!))).toMatchObject({ name: 'HEARTBEAT', sysid: 7, data: { type: 2, autopilot: 3 } })
  })
  it('says no to half a packet and to what is not bytes', () => {
    expect(decodePacket(bytesFromHex(hex.slice(0, -2)))).toBeUndefined()
    expect(bytesFromHex('fd0500001a0c1')).toBeUndefined()
    expect(bytesFromHex('hello!')).toBeUndefined()
    expect(bytesFromList('253, 500')).toBeUndefined()
  })
})

describe('restoring parameters', () => {
  const vehicle = (has: Record<string, number>, hidden: Record<string, Record<string, number>> = {}) => {
    const log: string[] = []
    const port: RestorePort = {
      value: () => undefined,
      read: (name) => Promise.resolve(has[name]),
      write(name, value) {
        log.push(`${name}=${value}`)
        if (name === 'LOCKED') return Promise.resolve('read only')
        has[name] = value
        if (value) Object.assign(has, hidden[name])
        return Promise.resolve(undefined)
      },
    }
    return { log, port }
  }
  const run = (values: Record<string, number>, port: RestorePort, signal = new AbortController().signal) => restoreParams(new Map(Object.entries(values)), port, () => undefined, signal)
  it('enables features first, so what they hide can be set', async () => {
    const { log, port } = vehicle({ Q_ENABLE: 0, A: 1 }, { Q_ENABLE: { Q_M_TYPE: 0 } })
    expect(await run({ A: 1, Q_M_TYPE: 4, Q_ENABLE: 1 }, port)).toEqual({ set: 2, already: 1, failed: [], canceled: false })
    expect(log).toEqual(['Q_ENABLE=1', 'Q_M_TYPE=4'])
  })
  it('sets an ID to 0 before its value', async () => {
    const { log, port } = vehicle({ COMPASS_DEV_ID: 5 })
    await run({ COMPASS_DEV_ID: 97539 }, port)
    expect(log).toEqual(['COMPASS_DEV_ID=0', 'COMPASS_DEV_ID=97539'])
  })
  it('reports what failed and why, and what was done when it is canceled', async () => {
    const { port } = vehicle({ LOCKED: 1, B: 1 })
    const done = await run({ LOCKED: 2, NONE: 3, B: 2 }, port)
    expect(restoredText(done)).toBe("Set 1 params\nAlready Set 0 params\nFailed to set 2:\nLOCKED = 2: read only\nNONE: the vehicle doesn't have it")
    expect(restoredText(await run({ B: 3 }, port, AbortSignal.abort()))).toBe('Canceled.\nSet 0 params\nAlready Set 0 params')
  })
})

describe('mission commands', () => {
  it('keeps them as TP does, with the IDs of those MAVLink has none of', () => {
    const list = [newCommand(183, 'DO_SET_SERVO'), { ...newCommand(42_999, 'MINE'), params: ['Speed', '', '', '', 'Lat', 'Long', 'Alt'] }]
    const { commands, ids } = writeCommands(list)
    expect(JSON.parse(ids)).toEqual({ MINE: 42_999 })
    expect(readCommands(commands, ids)).toEqual(list)
  })
  it("reads TP's, where a parameter with no name is null, and passes over what is broken", () => {
    expect(readCommands('{"DO_SET_SERVO":[null,"Pwm",null,null,"Lat","Long","Alt"],"LOST":["a"]}', '')).toEqual([{ id: 183, name: 'DO_SET_SERVO', params: ['', 'Pwm', '', '', 'Lat', 'Long', 'Alt'] }])
    expect(readCommands('nonsense', '{')).toEqual([])
  })
})

describe('proximity', () => {
  it('keeps the latest of a direction for 3 s, and leaves out what is out of range or looks down', () => {
    const map = new ProximityMap()
    const seen = (orientation: number, current_distance: number, t = 0) => map.distanceSensor({ id: 1, orientation, current_distance, min_distance: 20, max_distance: 4000 }, t)
    seen(2, 500)
    seen(2, 300)
    seen(0, 4000)
    seen(25, 300)
    expect(map.arcs(2999).map((a) => [a.angle, a.distance])).toEqual([[90, 300]])
    expect(map.arcs(3001)).toEqual([])
  })
  it('turns angles from north to the nose, and takes the finer increment', () => {
    const map = new ProximityMap()
    const distances = [65535, 400, 9000, 800]
    map.obstacleDistance({ sensor_type: 0, frame: MAV_FRAME.GLOBAL, increment: 5, increment_f: 2.5, angle_offset: 0, min_distance: 20, max_distance: 6000, distances }, 90, 0)
    expect(map.arcs(10).map((a) => [a.angle, a.distance])).toEqual([[272.5, 400], [277.5, 800]])
    map.obstacleDistance({ sensor_type: 0, frame: MAV_FRAME.BODY_FRD, increment: 5, increment_f: 0, angle_offset: 10, min_distance: 20, max_distance: 6000, distances: [100] }, 90, 20)
    expect(map.arcs(30).map((a) => a.angle)).toEqual([10])
  })
  it('draws an arc clockwise about its direction', () => expect(arcPath(10, 0, 180)).toBe('M-10.0 -0.0A10.0 10.0 0 0 1 10.0 -0.0'))
})

describe('where the gimbal points', () => {
  const v = { lat: -35, lng: 149, altasl: 200, yaw: 90, pitch: -45, pan: 0 }
  const flat = (h: number | null) => (points: unknown[]) => Promise.resolve(points.map(() => h))
  it('is where its line of sight meets the ground', async () => {
    const at = await gimbalTarget(v, flat(100))
    if (typeof at === 'string') throw new Error(at)
    expect(distanceOf(at, newpos(v, 90, 100))).toBeLessThan(0.1)
    expect(at.alt).toBe(100)
  })
  it('says why it has no answer', async () => {
    expect(await gimbalTarget({ ...v, pitch: 5 }, flat(100))).toMatch(/horizon/)
    expect(await gimbalTarget({ ...v, pitch: -1 }, flat(100))).toMatch(/doesn't meet the ground/)
    expect(await gimbalTarget(v, flat(null))).toMatch(/isn't known/)
  })
})
