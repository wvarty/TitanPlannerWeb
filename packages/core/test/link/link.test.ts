/** The link's packet handling. Names in quotes are TP's tests in Sysid32Tests.cs and MissionAnswersTests.cs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeV2, FrameParser, MAV_CMD, MAV_RESULT, Signer } from '../../src/mavlink/index.ts'
import {
  arm, clearMission, doCommand, doCommandInt, getHome, guidedTo, loadParams, readMission, readParam, setMode, TlogFile, tlogRecord, TlogPlayer,
  writeMission, writeParam, recordTlog, Link,
} from '../../src/link/index.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { TITANLRS_HEARTBEAT_MARKER } from '../../src/link/vehicle.ts'
import { openLink, FakeTransport } from './fake.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const wp = (lat: number, command: number = MAV_CMD.WAYPOINT): MissionItem => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng: -118, alt: 100 })
const GCS = { target_system: 255, target_component: 190 }

describe('Sysid32Tests on a link', () => {
  it('VehicleAndInspectorKeysDoNotAlias, LiveLinkReadsFragmentedFramesAndTargetsWithoutAliasing', () => {
    const { t, link, heartbeat, say } = openLink()
    const ids = [1, 257, 0xffffff01, 0xffffffff]
    let wide = 0
    let narrow = 0
    link.subscribe('HEARTBEAT', link.vehicle(0xffffff01, 1), () => wide++)
    link.subscribe('HEARTBEAT', link.vehicle(1, 1), () => narrow++)
    const feed = t.feed.bind(t)
    t.feed = (b) => { for (const x of b) feed(Uint8Array.of(x)) }
    for (const sysid of ids) heartbeat(2, { sysid })
    expect([wide, narrow]).toEqual([1, 1])
    expect(link.visibleVehicles.map((v) => v.sysid).sort()).toEqual([...ids].sort())
    // addressed to another station
    say('COMMAND_LONG', { command: 300 }, { sysid: 0xffffff01, targetSystem: 0xfffffffe, targetComponent: 190 })
    expect(link.packetsIn).toBe(4)
    link.command(link.vehicle(0xffffffff, 1), 300)
    expect(t.sent.at(-1)).toMatchObject({ sysid: 255, targetSystem: 0xffffffff })
  })

  it('NonlocalTargetsAreLoggedWithoutProcessing', () => {
    const { link, say, heartbeat } = openLink()
    heartbeat()
    const log: Uint8Array[] = []
    recordTlog(link, (r) => log.push(r))
    let calls = 0
    link.subscribe('COMMAND_LONG', link.vehicle(1, 1), () => calls++)
    say('COMMAND_LONG', { command: 300, target_system: 9, target_component: 1 })
    expect(calls).toBe(0)
    expect(log).toHaveLength(1)
    expect(new FrameParser().push(log[0]!.subarray(8))[0]!.name).toBe('COMMAND_LONG')
  })

  it('SignedLiveFramesVerifyAndWideGcsUsesWideHeaders', () => {
    const { t, link, heartbeat } = openLink()
    link.config.gcsSysid = 0x80000001
    const key = new Uint8Array(32).fill(42)
    const v = link.vehicle(0xffffffff, 1)
    v.setSigningKey(key)
    heartbeat(2, { sysid: 0xffffffff, signer: new Signer(key) })
    expect(link.packetsIn).toBe(1)
    heartbeat(2, { sysid: 0xffffffff, signer: new Signer(new Uint8Array(32)) })
    expect(link.packetsIn).toBe(1)
    link.send('HEARTBEAT', { mavlink_version: 3 }, v)
    const sent = t.sent.at(-1)!
    expect(sent.sysid).toBe(0x80000001)
    expect(sent.headerTarget).toBeUndefined()
    expect(sent.verify(key)).toBe(true)
  })

  it('learns a key it was given from the first packet signed with it', () => {
    const { t, link, heartbeat } = openLink()
    const key = new Uint8Array(32).fill(7)
    heartbeat(2, { signer: new Signer(key) })
    expect(link.packetsIn).toBe(0)
    link.config.authKeys = [key]
    heartbeat(2, { signer: new Signer(key) })
    expect(link.packetsIn).toBe(1)
    link.command(link.vehicle(1, 1), 300)
    expect(t.sent.at(-1)!.verify(key)).toBe(true)
  })

  it('talks MAVLink 1 until the vehicle talks MAVLink 2', () => {
    const { t, link, heartbeat } = openLink()
    link.command(link.vehicle(1, 1), 300)
    expect(t.sent.at(-1)!.v2).toBe(false)
    heartbeat()
    link.command(link.vehicle(1, 1), 300)
    expect(t.sent.at(-1)!.v2).toBe(true)
  })

  it('a read-only link sends only requests for what it shows', () => {
    const { t, link, heartbeat } = openLink({ readOnly: true })
    heartbeat()
    const v = link.vehicle(1, 1)
    expect(link.command(v, 300)).toBe(false)
    expect(link.send('HEARTBEAT', {}, v)).toBe(false)
    expect(link.send('PARAM_REQUEST_LIST', { target_system: 1 }, v)).toBe(true)
    expect(t.names()).toEqual(['PARAM_REQUEST_LIST'])
  })
})

describe('link quality (readPacketAsync)', () => {
  it('counts gaps, and takes back a packet that was only late', () => {
    const { link, heartbeat } = openLink()
    const v = link.vehicle(1, 1)
    heartbeat(2, { seq: 10 })
    const before = v.packetsLost
    for (const seq of [11, 14]) heartbeat(2, { seq })
    expect(v.packetsLost - before).toBe(2)
    heartbeat(2, { seq: 12 })
    expect(v.packetsLost - before).toBe(1)
    heartbeat(2, { seq: 12 }) // its bit is set: a duplicate, or 254 lost
    heartbeat(2, { seq: 15 })
    expect(v.packetsNotLost).toBe(6)
  })
  it('is back to 100% two seconds after a vehicle restarted, not minutes later as in TP', async () => {
    const { link, heartbeat } = openLink()
    const v = link.vehicle(1, 1)
    let seq = 0
    const second = async (n = 20) => {
      for (let i = 0; i < n; i++) {
        heartbeat(2, { seq: seq++ & 255 })
        await vi.advanceTimersByTimeAsync(1000 / n)
      }
    }
    await second()
    // the vehicle restarts: its sequence starts again, which reads as 236 lost
    seq = 0
    await second()
    v.state.update(link.now(), true)
    expect(v.state.linkqualitygcs).toBeLessThan(20)
    expect(link.info.quality).toBeLessThan(20)
    await second()
    await second()
    v.state.update(link.now(), true)
    expect(v.state.linkqualitygcs).toBe(100)
    expect(link.info.quality).toBe(100)
  })
})

describe('commands', () => {
  it('asks again after 2 s with a higher confirmation, three times, then says so', async () => {
    const { t, link, heartbeat, vehicle } = openLink()
    heartbeat()
    const r = doCommand(link, vehicle(), MAV_CMD.DO_SET_SERVO, [9, 1500])
    await vi.advanceTimersByTimeAsync(8100)
    expect(await r).toMatchObject({ outcome: 'timeout' })
    expect(t.of('COMMAND_LONG').map((c) => c.confirmation)).toEqual([0, 1, 2, 3])
  })
  it('IN_PROGRESS stops the retries and waits', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = doCommand(link, vehicle(), MAV_CMD.DO_SET_SERVO)
    say('COMMAND_ACK', { command: 999, result: 4 })
    say('COMMAND_ACK', { command: MAV_CMD.DO_SET_SERVO, result: MAV_RESULT.IN_PROGRESS })
    await vi.advanceTimersByTimeAsync(1900)
    say('COMMAND_ACK', { command: MAV_CMD.DO_SET_SERVO, result: MAV_RESULT.DENIED })
    expect(await r).toEqual({ outcome: 'rejected', result: 2, text: 'DENIED' })
    expect(t.of('COMMAND_LONG')).toHaveLength(1)
  })
  it('arms with 10 s a try, and forces with TP\'s numbers', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = arm(link, vehicle(), true, true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(t.of('COMMAND_LONG')).toHaveLength(1)
    say('COMMAND_ACK', { command: 400, result: 0 })
    expect((await r).outcome).toBe('accepted')
    expect(t.of('COMMAND_LONG')[0]).toMatchObject({ command: 400, param1: 1, param2: 2989 })
    void arm(link, vehicle(), false, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(t.of('COMMAND_LONG')[1]).toMatchObject({ param1: 0, param2: 21196 })
  })
  it('a disarm does not wait for a mission transfer', async () => {
    const { t, link, heartbeat, vehicle } = openLink()
    heartbeat()
    void readMission(link, vehicle(), 0).catch(() => {})
    void arm(link, vehicle(), false)
    await vi.advanceTimersByTimeAsync(0)
    expect(t.names()).toEqual(['COMMAND_LONG', 'MISSION_REQUEST_LIST'])
  })
  it('a reboot goes twice and no answer is not a failure', async () => {
    const { t, link, heartbeat, vehicle } = openLink()
    heartbeat()
    const r = doCommand(link, vehicle(), MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [1])
    await vi.advanceTimersByTimeAsync(1100)
    expect((await r).outcome).toBe('sent')
    expect(t.of('COMMAND_LONG')).toHaveLength(2)
  })
  it('sets a mode as TP does and reports the answer', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = setMode(link, vehicle(), 'Loiter')
    await vi.advanceTimersByTimeAsync(20)
    expect(t.names()).toEqual(['COMMAND_LONG', 'SET_MODE', 'SET_MODE'])
    expect(t.of('COMMAND_LONG')[0]).toMatchObject({ command: 176, param1: 1, param2: 5 })
    expect(t.of('SET_MODE')[0]).toEqual({ target_system: 1, base_mode: 1, custom_mode: 5 })
    say('COMMAND_ACK', { command: 176, result: 4 })
    expect(await r).toMatchObject({ outcome: 'rejected', text: 'FAILED' })
    await expect(setMode(link, vehicle(), 'Nonsense')).rejects.toThrow('No mode')
  })
  it('COMMAND_INT carries its position', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = doCommandInt(link, vehicle(), { command: 192, frame: 6, params: [-1, 1], x: 341234567, y: -1180000000, z: 30 })
    await vi.advanceTimersByTimeAsync(0)
    expect(t.of('COMMAND_INT')[0]).toMatchObject({ x: 341234567, y: -1180000000, z: 30, frame: 6, param1: -1 })
    say('COMMAND_ACK', { command: 192, result: 0 })
    expect((await r).outcome).toBe('accepted')
  })
  it('flies to a point: GUIDED first, then a position target for a copter', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = guidedTo(link, vehicle(), { lat: 34.5, lng: -118.25, alt: 20, frame: 3 })
    await vi.advanceTimersByTimeAsync(20)
    say('COMMAND_ACK', { command: 176, result: 0 })
    await r
    expect(t.of('SET_POSITION_TARGET_GLOBAL_INT')[0]).toMatchObject({ lat_int: 345000000, lon_int: -1182500000, alt: 20, type_mask: 0xfdf8 })
    expect(vehicle().guided).toMatchObject({ lat: 34.5, alt: 20 })
  })
  it('fails at once when the link closes', async () => {
    const { t, link, heartbeat, vehicle } = openLink()
    heartbeat()
    const r = doCommand(link, vehicle(), 183)
    for (let i = 0; i < 5; i++) await Promise.resolve() // until it has been sent
    t.fail('unplugged')
    await expect(r).rejects.toThrow('closed')
    expect(link.error).toBe('unplugged')
  })
})

describe('connect', () => {
  it('waits for two heartbeats from compid 1 and then introduces itself', async () => {
    const t = new FakeTransport()
    const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
    const c = link.connect()
    await vi.advanceTimersByTimeAsync(10)
    const beat = (compid: number, seq: number) => t.feed(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, mavlink_version: 3 }, { sysid: 1, compid, seq }))
    beat(1, 0)
    expect(link.state).toBe('connecting')
    beat(1, 1)
    const v = await c
    expect([v.sysid, v.compid, link.state]).toEqual([1, 1, 'open'])
    expect(t.names()).toEqual(expect.arrayContaining(['HEARTBEAT', 'STATUSTEXT', 'AUTOPILOT_VERSION_REQUEST']))
    t.sent.length = 0
    await vi.advanceTimersByTimeAsync(3000)
    expect(t.of('HEARTBEAT')).toHaveLength(3)
    expect(t.of('HEARTBEAT')[0]).toMatchObject({ type: 6, autopilot: 8 })
    // each stream twice
    expect(t.of('REQUEST_DATA_STREAM')).toHaveLength(14)
    await link.close()
  })
  it('knows a TitanLRS TX and receiver by the "TLRS" of their heartbeats, and nothing else that is no autopilot', async () => {
    const t = new FakeTransport()
    const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
    const c = link.connect()
    await vi.advanceTimersByTimeAsync(10)
    let seq = 0
    const beat = (compid: number, autopilot: number, custom_mode = 0) =>
      t.feed(encodeV2('HEARTBEAT', { type: compid === 1 ? 2 : 0, autopilot, custom_mode, mavlink_version: 3 }, { sysid: 1, compid, seq: seq++ }))
    beat(1, 3)
    beat(1, 3)
    await c
    // TitanLRS's MavParamServer: MAV_TYPE_GENERIC, MAV_AUTOPILOT_INVALID, custom_mode 0x544C5253, as the TX (UART bridge) and the receiver (telemetry radio)
    beat(241, 8, TITANLRS_HEARTBEAT_MARKER)
    beat(68, 8, TITANLRS_HEARTBEAT_MARKER)
    beat(42, 8)
    expect([241, 68, 42, 1].map((compid) => link.vehicle(1, compid).firmware)).toEqual(['TitanLRS', 'TitanLRS', 'ArduCopter2', 'ArduCopter2'])
    expect(TITANLRS_HEARTBEAT_MARKER).toBe([...'TLRS'].reduce((n, ch) => n * 256 + ch.charCodeAt(0), 0))
    await link.close()
  })
  describe("TitanLRS's TX and receiver are part of the link: listed, but not chosen over the aircraft", () => {
    const beats = (t: FakeTransport) => {
      let seq = 0
      return (compid: number, autopilot: number, custom_mode = 0) =>
        t.feed(encodeV2('HEARTBEAT', { type: compid === 1 ? 1 : 0, autopilot, custom_mode, mavlink_version: 3 }, { sysid: 1, compid, seq: seq++ & 255 }))
    }
    it('lists them, marked as radios, and leaves the aircraft chosen', async () => {
      const t = new FakeTransport()
      const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
      const told: string[] = []
      link.onVehicle((v) => told.push(`${v.compid}${v.radio ? ' radio' : ''}`))
      const c = link.connect()
      await vi.advanceTimersByTimeAsync(10)
      const beat = beats(t)
      beat(1, 3)
      beat(1, 3)
      expect((await c).compid).toBe(1)
      beat(241, 8, TITANLRS_HEARTBEAT_MARKER)
      beat(68, 8, TITANLRS_HEARTBEAT_MARKER)
      expect(link.visibleVehicles.map((v) => [v.compid, v.radio])).toEqual([[1, undefined], [241, 'TX'], [68, 'RX']])
      expect(link.selected?.compid).toBe(1)
      expect(link.info.vehicles).toEqual(['L/1/1', 'L/1/241', 'L/1/68'])
      expect(link.vehicle(1, 68).info).toMatchObject({ key: 'L/1/68', radio: 'RX', firmware: 'TitanLRS' })
      expect(link.vehicle(1, 1).info.radio).toBeUndefined()
      expect(told).toContain('241 radio')
      await link.close()
    })
    it('does not choose a radio that is heard before the aircraft, outside a connect', async () => {
      const { t, link } = openLink()
      const beat = beats(t)
      beat(68, 8, TITANLRS_HEARTBEAT_MARKER)
      expect(link.selected).toBeUndefined()
      beat(1, 3)
      expect(link.selected?.compid).toBe(1)
      await link.close()
    })
    it('connects to the vehicle even when its radios are heard first', async () => {
      const t = new FakeTransport()
      const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
      const c = link.connect()
      await vi.advanceTimersByTimeAsync(10)
      const beat = beats(t)
      beat(1, 3)
      for (let i = 0; i < 6; i++) beat(241, 8, TITANLRS_HEARTBEAT_MARKER)
      let done = false
      void c.then(() => (done = true))
      await vi.advanceTimersByTimeAsync(10)
      expect(done).toBe(false)
      beat(1, 3)
      const v = await c
      expect([v.compid, link.selected?.compid]).toEqual([1, 1])
      await link.close()
    })
    it('opens with a radio alone, as on the bench, and chooses it', async () => {
      const t = new FakeTransport()
      const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
      const c = link.connect()
      await vi.advanceTimersByTimeAsync(10)
      const beat = beats(t)
      for (let i = 0; i < 4; i++) beat(241, 8, TITANLRS_HEARTBEAT_MARKER)
      const v = await c
      expect(v.radio).toBe('TX')
      expect(link.state).toBe('open')
      expect(link.selected?.compid).toBe(241)
      await link.close()
    })
  })
  it('gives up after 30 s and shows what the board printed', async () => {
    const t = new FakeTransport()
    const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
    const c = link.connect()
    c.catch(() => {})
    await vi.advanceTimersByTimeAsync(10)
    t.feed(new TextEncoder().encode('ArduPilot bootloader\r\n'))
    await vi.advanceTimersByTimeAsync(31_000)
    await expect(c).rejects.toThrow(/No heartbeat.*\nArduPilot bootloader/s)
    expect(link.state).toBe('closed')
  })
  it('cancels, and reports a port that will not open', async () => {
    const t = new FakeTransport()
    const abort = new AbortController()
    const c = new Link({ id: 'L', label: 'x', kind: 'test', transport: t }).connect(abort.signal)
    c.catch(() => {})
    await vi.advanceTimersByTimeAsync(10)
    abort.abort()
    await expect(c).rejects.toThrow('Cancelled')
    t.openError = 'Access denied'
    await expect(new Link({ id: 'L', label: 'x', kind: 'test', transport: t }).connect()).rejects.toThrow('Access denied')
  })
})

describe('parameters', () => {
  const params = Array.from({ length: 40 }, (_, i) => ({ name: `P${i}`, value: i / 10 }))
  const serve = (l: ReturnType<typeof openLink>, drop: (i: number, n: number) => boolean) => {
    let n = 0
    const one = (i: number) => {
      if (!drop(i, n++)) l.say('PARAM_VALUE', { param_id: params[i]!.name, param_value: params[i]!.value, param_type: 9, param_count: 40, param_index: i })
    }
    l.t.onSend = (f) => {
      if (f.is('PARAM_REQUEST_LIST')) setTimeout(() => params.forEach((_, i) => one(i)), 5)
      if (f.is('PARAM_REQUEST_READ')) { const i = f.data.param_index; setTimeout(() => one(i), 5) }
    }
  }
  it('fetches what the list missed by index, ten at a time', async () => {
    const l = openLink()
    l.heartbeat()
    serve(l, (i, n) => n < 40 && i % 5 === 0)
    const p = loadParams(l.link, l.vehicle())
    await vi.advanceTimersByTimeAsync(6000)
    const list = await p
    expect(list).toHaveLength(40)
    expect(l.vehicle().params.value('P7')).toBe(0.7) // not 0.699999988
    expect(l.t.of('PARAM_REQUEST_READ').map((r) => r.param_index)).toEqual([0, 5, 10, 15, 20, 25, 30, 35])
  })
  it('asks for the whole list again when less than three quarters came', async () => {
    const l = openLink()
    l.heartbeat()
    serve(l, (i, n) => n < 40 && i > 5)
    const p = loadParams(l.link, l.vehicle())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await p).toHaveLength(40)
    expect(l.t.of('PARAM_REQUEST_LIST')).toHaveLength(2)
  })
  it('writes, with three tries 700 ms apart and ten seconds in all, and returns what the vehicle kept', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    say('PARAM_VALUE', { param_id: 'RTL_ALT', param_value: 1500, param_type: 4, param_count: 1, param_index: 0 })
    const r = writeParam(link, vehicle(), 'RTL_ALT', 99999)
    await vi.advanceTimersByTimeAsync(800)
    say('PARAM_VALUE', { param_id: 'RTL_ALT', param_value: 3000, param_type: 4, param_count: 1, param_index: 0 })
    expect((await r).value).toBe(3000)
    expect(t.of('PARAM_SET')).toHaveLength(2)
    expect(t.of('PARAM_SET')[0]).toMatchObject({ param_id: 'RTL_ALT', param_value: 99999, param_type: 4 })
    t.sent.length = 0
    expect((await writeParam(link, vehicle(), 'RTL_ALT', 3000)).value).toBe(3000)
    expect(t.sent).toHaveLength(0) // not modified
    const lost = writeParam(link, vehicle(), 'RTL_ALT', 1)
    lost.catch(() => {})
    await vi.advanceTimersByTimeAsync(9900)
    expect(t.of('PARAM_SET')).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(200)
    await expect(lost).rejects.toThrow('No answer')
    await expect(writeParam(link, vehicle(), 'NONE', 1)).rejects.toThrow('no parameter NONE')
  })
  it('a vehicle that is not ArduPilot sends integers as their bytes', async () => {
    const { t, link, say, vehicle } = openLink()
    say('HEARTBEAT', { type: 2, autopilot: 12, mavlink_version: 3 })
    const bits = new DataView(new ArrayBuffer(4))
    bits.setInt32(0, -70000, true)
    say('PARAM_VALUE', { param_id: 'A', param_value: bits.getFloat32(0, true), param_type: 6, param_count: 1, param_index: 0 })
    expect(vehicle().params.value('A')).toBe(-70000)
    void writeParam(link, vehicle(), 'A', 5).catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect([...t.sent.find((f) => f.name === 'PARAM_SET')!.payload.subarray(0, 4)]).toEqual([5, 0, 0, 0])
  })
  it('reads one by name', async () => {
    const { t, link, heartbeat, say, vehicle } = openLink()
    heartbeat()
    const r = readParam(link, vehicle(), 'X')
    await vi.advanceTimersByTimeAsync(0)
    expect(t.of('PARAM_REQUEST_READ')[0]).toMatchObject({ param_index: -1, param_id: 'X' })
    say('PARAM_VALUE', { param_id: 'X', param_value: 2, param_type: 9, param_count: 1, param_index: 0xffff })
    expect((await r).value).toBe(2)
  })
})

describe('missions', () => {
  const withMission = (l: ReturnType<typeof openLink>) => l.say('AUTOPILOT_VERSION', { capabilities: BigInt(4 | 2048 | 4096 | 8) })
  it('HomeIsNotARallyPointOfItsNumber, ACountIsItsOwnLists', async () => {
    const l = openLink()
    l.heartbeat()
    withMission(l)
    const r = readMission(l.link, l.vehicle(), 2)
    await vi.advanceTimersByTimeAsync(0)
    l.say('MISSION_COUNT', { count: 12, mission_type: 0, ...GCS })
    l.say('MISSION_COUNT', { count: 3, mission_type: 1, ...GCS })
    l.say('MISSION_COUNT', { count: 1, mission_type: 2, ...GCS })
    await vi.advanceTimersByTimeAsync(0)
    l.say('MISSION_ITEM_INT', { seq: 0, command: 16, x: 342000000, y: -1180000000, mission_type: 0, ...GCS })
    l.say('MISSION_ITEM_INT', { seq: 0, command: MAV_CMD.RALLY_POINT, x: 341775301, y: -1180000000, z: 100, mission_type: 2, ...GCS })
    expect(await r).toEqual([{ ...wp(34.1775301, MAV_CMD.RALLY_POINT), frame: 0 }])
    expect(l.t.names().slice(-1)).toEqual(['MISSION_ACK'])
  })

  /** A vehicle that asks for items one by one, as ArduPilot does. */
  const uploadable = (l: ReturnType<typeof openLink>, o: { dropItem?: number } = {}) => {
    const got: Record<string, unknown>[] = []
    let total = 0
    let want = 0
    let dropped = false
    const ask = () => setTimeout(() => l.say('MISSION_REQUEST_INT', { seq: want, mission_type: 0, ...GCS }), 5)
    l.t.onSend = (f) => {
      if (f.is('MISSION_COUNT')) { total = f.data.count; want = 0; ask() }
      if (f.is('MISSION_ITEM_INT')) {
        if (f.data.seq === o.dropItem && !dropped) { dropped = true; return }
        if (f.data.seq === want) { got.push({ ...f.data }); want++ }
        if (want < total) ask()
        else setTimeout(() => l.say('MISSION_ACK', { type: 0, mission_type: 0, ...GCS }), 5)
      }
    }
    return got
  }
  it('uploads, repeating an item that was lost', async () => {
    const l = openLink()
    l.heartbeat()
    withMission(l)
    const got = uploadable(l, { dropItem: 2 })
    const items = [wp(34), wp(34.1), { ...wp(0, MAV_CMD.DO_JUMP), lat: 0, lng: 0, p1: 1, p2: 3 }, wp(34.2)]
    const r = writeMission(l.link, l.vehicle(), 0, items)
    await vi.advanceTimersByTimeAsync(2000)
    await r
    expect(got.map((g) => g.seq)).toEqual([0, 1, 2, 3])
    expect(got[1]).toMatchObject({ x: 341000000, y: -1180000000, z: 100, frame: 3, autocontinue: 1 })
    expect(got[2]).toMatchObject({ x: 0, param1: 1, param2: 3 })
    expect(l.vehicle().mission.size).toBe(4)
  })
  it('uses the INT messages with ArduPilot even before it has told its capabilities, and acknowledges nothing of its own upload', async () => {
    const l = openLink()
    l.heartbeat()
    uploadable(l)
    const w = writeMission(l.link, l.vehicle(), 0, [wp(34), wp(34.1)])
    await vi.advanceTimersByTimeAsync(2000)
    await w
    expect(l.t.names()).toEqual(expect.arrayContaining(['MISSION_COUNT', 'MISSION_ITEM_INT']))
    for (const name of ['MISSION_ACK', 'MISSION_ITEM', 'MISSION_REQUEST'] as const) expect(l.t.names()).not.toContain(name)
    l.t.onSend = (f) => {
      if (f.is('MISSION_REQUEST_LIST')) setTimeout(() => l.say('MISSION_COUNT', { count: 1, ...GCS }), 1)
      if (f.is('MISSION_REQUEST_INT')) setTimeout(() => l.say('MISSION_ITEM_INT', { seq: f.data.seq, command: 16, x: 340000000, y: 0, ...GCS }), 1)
    }
    const r = readMission(l.link, l.vehicle(), 0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await r).toHaveLength(1)
    expect(l.t.names()).not.toContain('MISSION_REQUEST')
  })
  it('home, the mission, the fence and the rally points are read at the same time, each its own', async () => {
    const l = openLink()
    l.heartbeat()
    l.say('AUTOPILOT_VERSION', { capabilities: BigInt(4 | 16384 | 32768) })
    const lat = (type: number, seq: number) => (10 + type + seq / 10) * 1e7
    l.t.onSend = (f) => {
      if (f.is('MISSION_REQUEST_LIST')) { const type = f.data.mission_type; setTimeout(() => l.say('MISSION_COUNT', { count: 2 + type, mission_type: type, ...GCS }), 5) }
      if (f.is('MISSION_REQUEST_INT')) { const { seq, mission_type } = f.data; setTimeout(() => l.say('MISSION_ITEM_INT', { seq, command: 16, x: lat(mission_type, seq), mission_type, ...GCS }), 5) }
      if (f.is('COMMAND_LONG') && f.data.command === MAV_CMD.GET_HOME_POSITION) setTimeout(() => l.say('HOME_POSITION', { latitude: 340000000, longitude: -1180000000, altitude: 5000 }), 5)
    }
    const all = Promise.all([getHome(l.link, l.vehicle()), ...([0, 1, 2] as const).map((t) => readMission(l.link, l.vehicle(), t))])
    await vi.advanceTimersByTimeAsync(3000)
    const [home, ...lists] = await all
    expect(home).toEqual({ lat: 34, lng: -118, alt: 5 })
    expect((lists as MissionItem[][]).map((x) => x.map((i) => i.lat))).toEqual([[10, 10.1], [11, 11.1, 11.2], [12, 12.1, 12.2, 12.3]])
  })
  it('says why an item was refused', async () => {
    const l = openLink()
    l.heartbeat()
    withMission(l)
    l.t.onSend = (f) => {
      if (f.is('MISSION_COUNT')) setTimeout(() => l.say('MISSION_REQUEST_INT', { seq: 0, ...GCS }), 1)
      if (f.is('MISSION_ITEM_INT')) setTimeout(() => l.say('MISSION_ACK', { type: 5, ...GCS }), 1)
    }
    const r = writeMission(l.link, l.vehicle(), 0, [wp(1)])
    r.catch(() => {})
    await vi.advanceTimersByTimeAsync(100)
    await expect(r).rejects.toThrow('rejected by the vehicle')
  })
  it('fence needs a vehicle that knows fence items', async () => {
    const l = openLink()
    l.heartbeat()
    await expect(readMission(l.link, l.vehicle(), 1)).rejects.toThrow('legacy geofence')
  })
  it('clears', async () => {
    const l = openLink()
    l.heartbeat()
    l.t.onSend = (f) => { if (f.is('MISSION_CLEAR_ALL')) setTimeout(() => l.say('MISSION_ACK', { type: 0, ...GCS }), 1) }
    const r = clearMission(l.link, l.vehicle(), 0)
    await vi.advanceTimersByTimeAsync(10)
    expect(await r).toBe(0)
  })
})

describe('tlog', () => {
  const T = Date.UTC(2024, 0, 1)
  const log = () => {
    const parts: Uint8Array[] = []
    for (let i = 0; i < 10; i++) {
      parts.push(tlogRecord(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, custom_mode: 4, base_mode: 1, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: i * 2 }), T + i * 1000))
      parts.push(tlogRecord(encodeV2('ATTITUDE', { roll: i / 10 }, { sysid: 1, compid: 1, seq: i * 2 + 1 }), T + i * 1000 + 500))
    }
    return parts
  }
  const open = (parts: Uint8Array[]) => {
    const file = new TlogFile(Uint8Array.from(Buffer.concat(parts)))
    const link = new Link({ id: 'T', label: 'log', kind: 'file' })
    return { file, link, player: new TlogPlayer(file, link) }
  }
  it('TlogPlaybackUpdatesVehicleState', () => {
    const { file, link, player } = open(log())
    expect([file.start, file.end]).toEqual([T, T + 9500])
    player.advanceTo(file.end)
    expect(link.packetsIn).toBe(20)
    expect(link.vehicle(1, 1)).toMatchObject({ aptype: 2, apname: 3, packetsLost: 0 })
    expect(link.now()).toBe(T + 9500)
    expect(player.atEnd).toBe(true)
  })
  it('playback selects the vehicle, not the ground station that recorded it', () => {
    const gcs = tlogRecord(encodeV2('HEARTBEAT', { type: 6, autopilot: 8, mavlink_version: 3 }, { sysid: 255, compid: 190, seq: 0 }), T - 100)
    const { file, link, player } = open([gcs, ...log()])
    player.advanceTo(file.end)
    expect(link.selected).toMatchObject({ sysid: 1, compid: 1 })
  })
  it('LogPlaybackRecoversAfterUnknownIncompatibilityFlags and garbage', () => {
    const p = log()
    const bad = p[3]!.slice()
    bad[10]! |= 0x80
    const { file, link, player } = open([p[0]!, bad, Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9), ...p.slice(4)])
    player.advanceTo(file.end)
    expect(link.packetsIn).toBeGreaterThanOrEqual(16)
    expect(link.vehicle(1, 1).lastFrames.get(30)!.as('ATTITUDE').roll).toBeCloseTo(0.9)
  })
  it('plays at a speed, pauses and seeks', async () => {
    const { link, player } = open(log())
    player.setSpeed(2)
    player.play()
    await vi.advanceTimersByTimeAsync(1100)
    expect(link.now()).toBe(T + 2000)
    player.pause()
    await vi.advanceTimersByTimeAsync(1000)
    expect(link.now()).toBe(T + 2000)
    player.seek(T + 8200)
    player.play()
    await vi.advanceTimersByTimeAsync(2000)
    expect(player.playing).toBe(false)
    expect(link.vehicle(1, 1).lastFrames.get(30)!.as('ATTITUDE').roll).toBeCloseTo(0.9)
  })
  it('a log holds both directions, and our own packets carry the mission', () => {
    const own = encodeV2('MISSION_ITEM_INT', { seq: 3, x: 123456, command: 16, target_system: 1, target_component: 1 }, { sysid: 255, compid: 190 })
    const { file, link, player } = open([...log(), tlogRecord(own, T + 9600)])
    player.advanceTo(file.end)
    expect(link.vehicle(1, 1).mission.get(3)!.lat).toBeCloseTo(0.0123456)
    expect(link.visibleVehicles).toHaveLength(1)
  })
})
