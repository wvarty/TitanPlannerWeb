/** The transfers the PLAN screen adds to mission.read and mission.write: Write Fast, the mission files, and fences from before ArduPilot 4.0. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writeMissionFast } from '../../src/link/mission-fast.ts'
import { packMission, unpackMission } from '../../src/link/mission-ftp.ts'
import { isLegacy, readLegacy, writeLegacy } from '../../src/link/mission-legacy.ts'
import { MAV_CMD, type MavMessages } from '../../src/mavlink/index.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { openLink } from './fake.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const GCS = { target_system: 255, target_component: 190 }
const wp = (lat: number, values: Partial<MissionItem> = {}): MissionItem => ({ command: MAV_CMD.WAYPOINT, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng: -118, alt: 100, ...values })
type Item = MavMessages['MISSION_ITEM_INT']

/** ArduPilot's MissionItemProtocol: takes the item it wants, refuses the others, and acknowledges the whole. */
function vehicle(o: { lose?: number[]; refuse?: number; result?: number; silentAfter?: number } = {}) {
  const l = openLink()
  l.heartbeat()
  const got: Item[] = []
  const lose = new Set(o.lose)
  let count = -1, want = 0, most = 0
  const ask = () => setTimeout(() => l.say('MISSION_REQUEST', { seq: want, ...GCS }), 20)
  const ack = (type: number) => setTimeout(() => l.say('MISSION_ACK', { type, ...GCS }), 20)
  l.t.onSend = (f) => {
    if (f.is('MISSION_COUNT')) {
      count = f.data.count
      want = 0
      got.length = 0
      if (count === 0) ack(0)
      else ask()
    } else if (f.is('MISSION_ITEM_INT')) {
      const d = f.as('MISSION_ITEM_INT')
      most = Math.max(most, d.seq - want)
      if (lose.delete(d.seq) || (o.silentAfter !== undefined && want > o.silentAfter)) return
      if (d.seq !== want) ack(13)
      else if (d.seq === o.refuse) ack(o.result ?? 5)
      else {
        got.push(d)
        if (++want === count) ack(0)
        else ask()
      }
    }
  }
  return { ...l, got, count: () => count, ahead: () => most }
}
const many = (n: number) => Array.from({ length: n }, (_, i) => wp(34 + i / 1000, { frame: i % 2 ? 3 : 10 }))

describe('Write Fast', () => {
  it('sends ten ahead of what is asked for, each in its own frame, and ends with the acknowledgement', async () => {
    const l = vehicle()
    const seen: number[] = []
    const items = many(57)
    let ended = false
    const r = writeMissionFast(l.link, l.vehicle(), items, undefined, (n) => seen.push(n)).then(() => { ended = true })
    await vi.advanceTimersByTimeAsync(25)
    expect(l.t.of('MISSION_ITEM_INT')).toHaveLength(10)
    expect(ended).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    await r
    expect(l.got.map((g) => g.seq)).toEqual(items.map((_, i) => i))
    expect(l.got.slice(0, 3).map((g) => [g.frame, g.x])).toEqual([[10, 340000000], [3, 340010000], [10, 340020000]])
    expect(seen.at(-1)).toBe(57)
    expect(l.vehicle().mission.size).toBe(57)
  })
  it('goes on from the one the vehicle wants when some are lost', async () => {
    const l = vehicle({ lose: [0, 4, 33, 56] })
    const r = writeMissionFast(l.link, l.vehicle(), many(57))
    await vi.advanceTimersByTimeAsync(20_000)
    await r
    expect(l.got.map((g) => g.seq)).toEqual(Array.from({ length: 57 }, (_, i) => i))
  })
  it.each([[5, 'bad option, wp 12'], [4, 'reduce the number']])('says why when the vehicle refuses an item with %i', async (result, text) => {
    const l = vehicle({ refuse: 12, result })
    const r = writeMissionFast(l.link, l.vehicle(), many(20))
    r.catch(() => {})
    await vi.advanceTimersByTimeAsync(5000)
    await expect(r).rejects.toThrow(text)
  })
  it('gives up on a vehicle that stops asking', async () => {
    const l = vehicle({ silentAfter: 5 })
    const r = writeMissionFast(l.link, l.vehicle(), many(20))
    r.catch(() => {})
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(r).rejects.toThrow('stopped asking for waypoints at wp 6')
  })
  it('leaves the vehicle without a mission, not with a part of one, when it is cancelled', async () => {
    const l = vehicle({ silentAfter: 5 })
    const stop = new AbortController()
    const r = writeMissionFast(l.link, l.vehicle(), many(20), stop.signal)
    r.catch(() => {})
    await vi.advanceTimersByTimeAsync(500)
    stop.abort()
    await vi.advanceTimersByTimeAsync(500)
    await expect(r).rejects.toMatchObject({ name: 'AbortError' })
    expect(l.count()).toBe(0)
    expect(l.vehicle().mission.size).toBe(0)
  })
})

describe('mission files', () => {
  it('reads back what it packs', () => {
    const items = [wp(34.1234567), wp(-35.5, { command: MAV_CMD.LOITER_TURNS, p1: 3, p3: -80, p4: 1, frame: 10 }), wp(0, { command: MAV_CMD.DO_JUMP, lng: 0, p1: 1, p2: -1, alt: 0 })]
    const data = packMission(items, 0)
    expect(data).toHaveLength(10 + 3 * 38)
    expect([...data.subarray(0, 10)]).toEqual([0x3d, 0x76, 0, 0, 0, 0, 0, 0, 3, 0])
    expect(unpackMission(data)).toEqual({ items, type: 0, start: 0 })
  })
  it('refuses anything else', () => {
    expect(() => unpackMission(new Uint8Array(3))).toThrow('too short')
    expect(() => unpackMission(new Uint8Array(10))).toThrow('Invalid Magic 0')
    expect(() => unpackMission(packMission([wp(1), wp(2)], 1).subarray(0, 60))).toThrow('Bad Item count 2 vs 1')
  })
})

describe('a vehicle from before ArduPilot 4.0', () => {
  const corner = (lat: number, lng: number): MissionItem => ({ ...wp(lat, { command: MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, p1: 3, alt: 0 }), lng })
  const back = { ...corner(0.2, 0.2), command: MAV_CMD.FENCE_RETURN_POINT, p1: 0 }
  const fence = [back, corner(0, 0), corner(0, 1), corner(1, 0)]
  function old() {
    const l = openLink()
    l.heartbeat()
    const v = l.vehicle()
    const points = new Map<string, Record<string, unknown>>()
    const writes: [string, number][] = []
    for (const [name, value] of [['FENCE_TOTAL', 0], ['FENCE_ACTION', 1], ['RALLY_TOTAL', 0]] as const) v.params.set({ name, value, type: 4 })
    l.t.onSend = (f) => {
      setTimeout(() => {
        if (f.is('PARAM_SET')) {
          writes.push([f.data.param_id, f.data.param_value])
          l.say('PARAM_VALUE', { param_id: f.data.param_id, param_value: f.data.param_value, param_type: 4 })
        }
        if (f.is('FENCE_POINT')) points.set(`FENCE_POINT${f.data.idx}`, { ...f.data })
        if (f.is('RALLY_POINT')) points.set(`RALLY_POINT${f.data.idx}`, { ...f.data })
        if (f.is('FENCE_FETCH_POINT')) l.say('FENCE_POINT', { ...points.get(`FENCE_POINT${f.data.idx}`), ...GCS })
        if (f.is('RALLY_FETCH_POINT')) l.say('RALLY_POINT', { ...points.get(`RALLY_POINT${f.data.idx}`), ...GCS })
      }, 5)
    }
    return { ...l, v, writes, points }
  }
  it('is told apart by what it says it can do, and by its parameters', () => {
    const { v } = old()
    expect([isLegacy(v, 0), isLegacy(v, 1), isLegacy(v, 2)]).toEqual([false, true, true])
  })
  it('gets its fence a point at a time, switched off meanwhile, and reads it back', async () => {
    const l = old()
    const w = writeLegacy(l.link, l.v, 1, fence)
    await vi.advanceTimersByTimeAsync(2000)
    await w
    expect(l.writes).toEqual([['FENCE_ACTION', 0], ['FENCE_TOTAL', 5], ['FENCE_ACTION', 1]])
    // the first corner closes it
    expect(l.points.get('FENCE_POINT4')).toMatchObject({ lat: 0, lng: 0, count: 5 })
    const r = readLegacy(l.link, l.v, 1)
    await vi.advanceTimersByTimeAsync(2000)
    expect((await r).map((i) => [i.command, i.p1, Number(i.lat.toFixed(5)), Number(i.lng.toFixed(5))])).toEqual(fence.map((i) => [i.command, i.p1, i.lat, i.lng]))
  })
  it.each([
    ['No return location set', fence.slice(1)],
    ['outside the polygon', [{ ...back, lat: 2 }, ...fence.slice(1)]],
    ['one inclusion polygon', [...fence, { ...back, command: MAV_CMD.FENCE_CIRCLE_EXCLUSION, p1: 50 }]],
  ])('refuses a fence it cannot hold before changing anything: %s', async (text, items) => {
    const l = old()
    await expect(writeLegacy(l.link, l.v, 1, items)).rejects.toThrow(text)
    expect(l.t.sent).toEqual([])
  })
  it('gets its rally points', async () => {
    const l = old()
    const items = [wp(34.5, { command: MAV_CMD.RALLY_POINT, alt: 60 }), wp(34.6, { command: MAV_CMD.RALLY_POINT, alt: 70 })]
    const w = writeLegacy(l.link, l.v, 2, items)
    await vi.advanceTimersByTimeAsync(2000)
    await w
    const r = readLegacy(l.link, l.v, 2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await r).toEqual(items)
  })
})
