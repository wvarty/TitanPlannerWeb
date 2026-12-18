/** What the link host does by itself once a vehicle is heard. TP MainV2.cs SerialReader, MAVLinkInterface.cs OnMAVDetected, FlightData.cs updateTransponder. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostContext, FeatureFactory } from '../../src/host/feature.ts'
import { camera } from '../../src/host/camera.ts'
import { homeOnArm } from '../../src/host/home-on-arm.ts'
import { transponder } from '../../src/host/transponder.ts'
import { defaultLinkConfig } from '../../src/link/config.ts'
import { Link, type Vehicle } from '../../src/link/index.ts'
import { encodeV2 } from '../../src/mavlink/index.ts'
import { FakeTransport, openLink } from '../link/fake.ts'

const ARMED = 81 | 128
const GCS = { target_system: 255, target_component: 190 }
let stops: (() => void)[]
beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 })
  stops = []
})
afterEach(() => {
  stops.forEach((f) => f())
  vi.useRealTimers()
})

function start(factory: FeatureFactory<never>) {
  const o = openLink()
  o.heartbeat()
  const chosen: [Link, Vehicle] = [o.link, o.vehicle()]
  const feature = factory({
    config: defaultLinkConfig(), platform: undefined as never, logDir: () => undefined, links: () => [o.link], selected: () => chosen, ftp: () => undefined as never,
    at: () => chosen, emit: (() => undefined) as HostContext['emit'], onLink: (cb) => { const off = cb(o.link); if (off) stops.push(off) },
  })
  stops.push(() => void feature.stop?.())
  const beat = (armed: boolean) => o.say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: armed ? ARMED : 81, custom_mode: 0, system_status: armed ? 4 : 3, mavlink_version: 3 })
  return { ...o, beat }
}

describe('home when it arms', () => {
  it('reads mission item 0 once as the selected vehicle arms, and takes it as home', async () => {
    const o = start(homeOnArm as never)
    await vi.advanceTimersByTimeAsync(300)
    expect(o.t.of('MISSION_REQUEST_INT')).toEqual([])
    o.beat(true)
    await vi.advanceTimersByTimeAsync(150)
    expect(o.t.of('MISSION_REQUEST_INT')).toMatchObject([{ seq: 0, mission_type: 0, target_system: 1, target_component: 1 }])
    o.say('MISSION_ITEM_INT', { ...GCS, seq: 0, command: 16, frame: 0, x: -353632610, y: 1491652300, z: 584.1, mission_type: 0 })
    await vi.advanceTimersByTimeAsync(10)
    expect(o.vehicle().state.HomeLocation).toMatchObject({ lat: -35.363261, lng: 149.16523, alt: expect.closeTo(584.1, 3) })
    // still armed: nothing more
    o.beat(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(o.t.of('MISSION_REQUEST_INT')).toHaveLength(1)
    o.beat(false)
    await vi.advanceTimersByTimeAsync(150)
    o.beat(true)
    await vi.advanceTimersByTimeAsync(150)
    expect(o.t.of('MISSION_REQUEST_INT')).toHaveLength(2)
  })
  it('says so when the vehicle does not answer, after TP retries', async () => {
    const o = start(homeOnArm as never)
    o.beat(true)
    await vi.advanceTimersByTimeAsync(20_000)
    // the first and 5 more, 2.5 s apart (TP getWPAsync)
    expect(o.t.of('MISSION_REQUEST_INT')).toHaveLength(6)
    expect(o.vehicle().state.messageHigh).toBe('Failed to update home location (1)')
  })
  it('asks nothing on a read-only link', async () => {
    const o = start(homeOnArm as never)
    Object.assign(o.link, { readOnly: true })
    o.beat(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(o.t.of('MISSION_REQUEST_INT')).toEqual([])
  })
})

describe('transponder status', () => {
  const status = (o: ReturnType<typeof start>, fault = 0) => o.say('UAVIONIX_ADSB_OUT_STATUS', { state: 16, squawk: 7000, NIC_NACp: 0xa8, boardTemp: 41, fault })
  const intervals = (o: ReturnType<typeof start>) => o.t.of('COMMAND_LONG').filter((c) => c.command === 511 && c.param1 === 10008)
  it('is asked for each second once it is heard, and again after it was lost', async () => {
    const o = start(transponder as never)
    status(o)
    await vi.advanceTimersByTimeAsync(10)
    expect(intervals(o)).toMatchObject([{ param2: 1_000_000 }])
    o.say('COMMAND_ACK', { command: 511, result: 0, ...GCS })
    for (let i = 0; i < 3; i++) {
      status(o)
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(intervals(o)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(6000)
    expect(o.vehicle().state.xpdr_status_pending).toBe(false)
    status(o)
    await vi.advanceTimersByTimeAsync(10)
    expect(intervals(o)).toHaveLength(2)
  })
  it('is not asked for while the transponder says its status is unavailable', async () => {
    const o = start(transponder as never)
    status(o, 8)
    await vi.advanceTimersByTimeAsync(10)
    expect(intervals(o)).toEqual([])
  })
})

describe('gimbals found', () => {
  it('asks a gimbal device for GIMBAL_DEVICE_INFORMATION, and has a companion computer find the gimbal manager, 2 s after', async () => {
    const o = start(camera as never)
    const requests = () => o.t.of('COMMAND_LONG').filter((c) => c.command === 512 && c.target_system === 0 && c.target_component === 0).map((c) => c.param1)
    o.t.sent.length = 0
    await vi.advanceTimersByTimeAsync(2100)
    // the autopilot, heard first: the manager
    expect(requests()).toEqual([280])
    o.t.sent.length = 0
    o.say('HEARTBEAT', { type: 26, autopilot: 8, mavlink_version: 3 }, { compid: 154 })
    o.say('HEARTBEAT', { type: 18, autopilot: 8, mavlink_version: 3 }, { compid: 191 })
    await vi.advanceTimersByTimeAsync(1900)
    expect(requests()).toEqual([])
    await vi.advanceTimersByTimeAsync(200)
    expect(requests().sort()).toEqual([280, 283])
  })
})

describe('version', () => {
  it('is asked for every 20 s only while the vehicle has given none', async () => {
    const t = new FakeTransport()
    const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
    const c = link.connect()
    await vi.advanceTimersByTimeAsync(10)
    for (const seq of [0, 1]) t.feed(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq }))
    await c
    t.sent.length = 0
    await vi.advanceTimersByTimeAsync(21_000)
    expect(t.of('AUTOPILOT_VERSION_REQUEST')).toHaveLength(1)
    // ArduPilot 4.5.0, and no capabilities
    t.feed(encodeV2('AUTOPILOT_VERSION', { capabilities: 0n, flight_sw_version: 0x04050000 }, { sysid: 1, compid: 1, seq: 2 }))
    t.sent.length = 0
    await vi.advanceTimersByTimeAsync(41_000)
    expect(t.of('AUTOPILOT_VERSION_REQUEST')).toEqual([])
    await link.close()
  })
})

describe('the link by itself', () => {
  it('introduces itself on connect, three ways, and asks for the version and the banner', async () => {
    const t = new FakeTransport()
    const link = new Link({ id: 'L', label: 'x', kind: 'test', transport: t })
    const c = link.connect()
    await vi.advanceTimersByTimeAsync(10)
    for (const seq of [0, 1]) t.feed(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq }))
    await c
    const texts = t.sent.filter((f) => f.is('STATUSTEXT'))
    expect(texts.map((f) => [f.as('STATUSTEXT').severity, f.as('STATUSTEXT').text])).toEqual([[6, 'Titan Planner Next'], [6, 'Titan Planner Next'], [6, 'Titan Planner Next']])
    // TP getVersion's three ways, then DO_SEND_BANNER
    expect(t.of('COMMAND_LONG').map((x) => [x.command, x.param1])).toEqual(expect.arrayContaining([[512, 148], [520, 0], [42428, 0]]))
    expect(t.of('AUTOPILOT_VERSION_REQUEST')).toHaveLength(1)
    await link.close()
  })
  it('answers a TIMESYNC that has no time of ours yet, and only that one', () => {
    const o = openLink()
    o.heartbeat()
    o.say('TIMESYNC', { tc1: 0n, ts1: 123_456n })
    expect(o.t.of('TIMESYNC')).toEqual([expect.objectContaining({ tc1: 1_700_000_000_000n * 1_000_000n, ts1: 123_456n })])
    o.say('TIMESYNC', { tc1: 5n, ts1: 7n })
    expect(o.t.of('TIMESYNC')).toHaveLength(1)
  })
  it('asks a CAN node it has not heard a heartbeat from for its name, once', () => {
    const o = openLink()
    o.say('UAVCAN_NODE_STATUS', { uptime_sec: 1, health: 0, mode: 0 }, { compid: 125 })
    o.say('UAVCAN_NODE_STATUS', { uptime_sec: 2, health: 0, mode: 0 }, { compid: 125 })
    expect(o.t.of('COMMAND_LONG')).toMatchObject([{ command: 5200, target_system: 1, target_component: 125 }])
  })
})

describe('AIS vessels', () => {
  it('are kept by MMSI from AIS_VESSEL, told each second, and forgotten 5 minutes after the last', async () => {
    const emitted: unknown[] = []
    const o = openLink()
    const { ais } = await import('../../src/host/ais.ts')
    const f = ais({
      config: defaultLinkConfig(), platform: undefined as never, logDir: () => undefined, links: () => [o.link], selected: () => undefined, ftp: () => undefined as never,
      at: () => undefined as never, emit: ((e: string, d: unknown) => { if (e === 'ais') emitted.push(d) }) as HostContext['emit'], onLink: (cb) => void cb(o.link),
    })
    stops.push(() => void f.stop?.())
    const boat = { MMSI: 503123456, lat: -353632610, lon: 1491652300, COG: 9000, heading: 4500, velocity: 599, turn_rate: 50, navigational_status: 0, type: 70, dimension_bow: 0, dimension_stern: 0, dimension_port: 0, dimension_starboard: 0, callsign: '', name: 'TEST', tslc: 0, flags: 0 }
    o.say('AIS_VESSEL', boat)
    o.say('AIS_VESSEL', { ...boat, heading: 9000 })
    const vessels = () => f.handlers['ais.vessels']({}, undefined as never) as unknown
    expect(vessels()).toEqual([{ mmsi: 503123456, lat: -35.363261, lng: 149.16523, heading: 90, velocity: 599, turnRate: 50 }])
    await vi.advanceTimersByTimeAsync(1000)
    expect(emitted).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(vessels()).toEqual([])
    // the last is gone, said once
    expect(emitted.at(-1)).toEqual([])
    const n = emitted.length
    await vi.advanceTimersByTimeAsync(3000)
    expect(emitted).toHaveLength(n)
  })
})
