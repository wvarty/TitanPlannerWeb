/** The whole link host: what stops when a link is let go, a window closes or the app quits, and what goes to which vehicle. docs/parity/safety.md */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { linkMethods, type LinkEvents } from '../../src/api/link.ts'
import { LinkHost, type LinkPlatform } from '../../src/host/link-host.ts'
import { craftOf, swarm } from '../../src/host/swarm.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { emptyConfig } from '../../src/joystick/config.ts'
import { encodeV2, MAV_CMD, MAV_RESULT, type MavFrame, type MavMessageName, type MavMessages } from '../../src/mavlink/index.ts'
import { createClient, type Port } from '../../src/rpc/index.ts'
import { waypointDefaults } from '../../src/swarm/waypoint-leader.ts'
import { FakeTransport, openLink } from '../link/fake.ts'

const { DO_MOTOR_TEST, PREFLIGHT_CALIBRATION, DO_DIGICAM_CONTROL, PREFLIGHT_STORAGE } = MAV_CMD
const stops: (() => unknown)[] = []
beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }))
afterEach(async () => {
  for (const f of stops.splice(0)) f()
  await vi.advanceTimersByTimeAsync(3000)
  vi.useRealTimers()
})
function ports(): [Port, Port] {
  const cbs: ((m: unknown) => void)[][] = [[], []]
  const make = (i: 0 | 1): Port => ({
    postMessage: (m) => queueMicrotask(() => cbs[1 - i]!.forEach((cb) => cb(m))),
    onMessage: (cb) => {
      cbs[i]!.push(cb)
      return () => void (cbs[i] = cbs[i]!.filter((x) => x !== cb))
    },
  })
  return [make(0), make(1)]
}
type Vehicles = Record<number, Record<string, number>>
/** Vehicles that say they are there, answer every command with ACCEPTED, and take every parameter. */
function host(sysids: Vehicles = { 1: {} }, o: { readOnly?: boolean; mute?: number[] } = {}) {
  const t = new FakeTransport()
  const say = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>, sysid = 1) => t.feed(encodeV2(name, d, { sysid, compid: 1, seq: 0 }))
  const values = (id: number, name: string) => say('PARAM_VALUE', { param_id: name, param_value: sysids[id]![name]!, param_type: 9, param_count: Object.keys(sysids[id]!).length, param_index: Object.keys(sysids[id]!).indexOf(name) }, id)
  t.onSend = (f: MavFrame) => {
    if (f.is('COMMAND_LONG') && !o.mute?.includes(f.data.command)) say('COMMAND_ACK', { command: f.data.command, result: 0 }, f.data.target_system)
    const id = f.is('PARAM_SET') || f.is('PARAM_REQUEST_READ') ? f.data.target_system : 0, of = sysids[id]
    if (!of) return
    if (f.is('PARAM_SET')) of[f.data.param_id] = f.data.param_value
    if ((f.is('PARAM_SET') || f.is('PARAM_REQUEST_READ')) && f.data.param_id in of) values(id, f.data.param_id)
  }
  const h = new LinkHost({ createTransport: () => t, listSerialPorts: async () => [], createLog: () => undefined, readFile: async () => new Uint8Array() } as LinkPlatform)
  const [a, b] = ports(), detach = h.attach(a), client = createClient<typeof linkMethods, LinkEvents>(b)
  const beat = setInterval(() => Object.keys(sysids).forEach((id) => say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, Number(id))), 500)
  stops.push(() => clearInterval(beat), () => h.stop())
  const connect = async () => {
    const v = client.call('link.connect', { transport: { kind: 'tcp', host: 'x', port: 1 } as never, getParams: false, readOnly: o.readOnly ?? false })
    await vi.advanceTimersByTimeAsync(4000)
    const linkId = (await v).linkId
    for (const id of Object.keys(sysids).map(Number)) for (const n of Object.keys(sysids[id]!)) values(id, n)
    t.sent.length = 0
    return { linkId, key: (id: number) => `${linkId}/${id}/1` }
  }
  return { t, h, say, client, detach, connect, sent: (command: number) => t.of('COMMAND_LONG').filter((c) => c.command === command) }
}
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

describe('a link that is let go while it connects', () => {
  it.each([['waits for a vehicle', {}, false], ['reads the parameters', { 1: {} }, true]] as const)('is called off, not failed, while it %s', async (_, sysids, getParams) => {
    const s = host(sysids as Vehicles)
    // heard while it connects, so it is announced; none may be left behind
    const vehicles = new Set<string>()
    s.client.on('vehicle', (v) => vehicles.add(v.key))
    s.client.on('vehicleRemoved', ({ key }) => vehicles.delete(key))
    const ended = s.client.call('link.connect', { transport: { kind: 'tcp', host: 'x', port: 1 } as never, getParams, readOnly: false }).then(() => 'connected', (e: Error) => e.name)
    await settle(3000)
    const [link] = await s.client.call('link.list', {})
    const gone = s.client.call('link.disconnect', { linkId: link!.id })
    await settle(5000)
    await gone
    expect(await ended).toBe('AbortError')
    expect([...vehicles]).toEqual([])
    expect(await s.client.call('link.list', {})).toEqual([])
  })
})

describe('a motor that is spun for long', () => {
  const start = async (seconds = 600) => {
    const s = host(), c = await s.connect()
    const r = s.client.call('motor.test', { vehicle: c.key(1), motor: 3, throttle: 5, seconds, count: 0 })
    await settle()
    expect(await r).toMatchObject({ outcome: 'accepted' })
    expect(s.sent(DO_MOTOR_TEST)).toHaveLength(1)
    return { ...s, ...c, stopped: () => s.sent(DO_MOTOR_TEST).slice(1).filter((x) => x.param3 === 0 && x.param4 === 0).map((x) => x.param1) }
  }
  it.each(['the window closes', 'the link is let go', 'the app quits'])('stops when %s', async (how) => {
    const s = await start()
    if (how === 'the window closes') s.detach()
    else void (how === 'the app quits' ? s.h.stop() : s.client.call('link.disconnect', { linkId: s.linkId }))
    await settle(1000)
    expect(s.stopped()).toEqual(expect.arrayContaining([1, 2, 3]))
  })
  it('and nothing is sent about one that is over', async () => {
    const s = await start(5)
    await settle(10_000)
    s.t.sent.length = 0
    s.detach()
    await settle(1000)
    expect(s.sent(DO_MOTOR_TEST)).toEqual([])
  })
})

describe('a link that is let go', () => {
  it('gives the joystick\'s channels back first, and takes no more of them', async () => {
    const s = host(), c = await s.connect()
    await s.client.call('vehicle.select', { vehicle: c.key(1) })
    const config = emptyConfig()
    config.channels[1] = { axis: 'X', reverse: false, expo: 0 }
    const run = s.client.call('joystick.run', { config, options: { elevons: false, manual: false }, rate: 50 } as never)
    run.catch(() => {})
    const reading = () => s.client.call('joystick.reading', { axes: { X: 65535 }, hat: -1, buttons: [] } as never)
    await settle(50)
    await reading()
    expect(s.t.of('RC_CHANNELS_OVERRIDE').map((x) => x.chan1_raw)).toEqual([2000])
    void s.client.call('link.disconnect', { linkId: c.linkId })
    for (let i = 0; i < 10; i++) {
      await settle(20)
      await reading()
    }
    expect(s.t.of('RC_CHANNELS_OVERRIDE').slice(1).map((x) => x.chan1_raw)).toEqual([0, 0, 0, 0, 0, 0])
  })
  it('sets a driven output\'s function back first', async () => {
    const params = { SERVO5_FUNCTION: 33 }, s = host({ 1: params }), c = await s.connect()
    const run = s.client.call('outputs.drive', { vehicle: c.key(1), outputs: [{ servo: 5, path: [[0, 1600], [60_000, 1600]], rest: 1000 }] })
    run.catch(() => {})
    await settle(500)
    expect(params.SERVO5_FUNCTION).toBe(0)
    void s.client.call('link.disconnect', { linkId: c.linkId })
    await settle(1000)
    expect(params.SERVO5_FUNCTION).toBe(33)
  })
  it('ends a compass/motor calibration, whose motors spin until it is told', async () => {
    const s = host(), c = await s.connect()
    s.client.call('compassmot.run', { vehicle: c.key(1) }).catch(() => {})
    await settle(100)
    expect(s.sent(PREFLIGHT_CALIBRATION)).toHaveLength(1)
    void s.client.call('link.disconnect', { linkId: c.linkId })
    await settle(500)
    expect(s.t.of('COMMAND_ACK').length).toBeGreaterThan(0)
  })
  it('is not waited for when nobody answers any more', async () => {
    const s = host({ 1: { SERVO5_FUNCTION: 33 } }), c = await s.connect()
    s.client.call('outputs.drive', { vehicle: c.key(1), outputs: [{ servo: 5, path: [[0, 1600], [60_000, 1600]] }] }).catch(() => {})
    await settle(500)
    s.t.onSend = undefined
    let gone = false
    void s.client.call('link.disconnect', { linkId: c.linkId }).then(() => (gone = true))
    await settle(2600)
    expect(gone).toBe(true)
  })
})

it('a vehicle of one run of the host is not one of the next', async () => {
  const first = (await host().connect()).key(1)
  expect((await host().connect()).key(1)).not.toBe(first)
})
it('the vehicle whose parameters were written stores them, not the one selected since', async () => {
  const s = host({ 1: { RTL_ALT: 1500 }, 2: { RTL_ALT: 1500 } }), c = await s.connect()
  await s.client.call('vehicle.select', { vehicle: c.key(1) })
  await s.client.call('params.write', { vehicle: c.key(1), values: [{ name: 'RTL_ALT', value: 2000 }] })
  await s.client.call('vehicle.select', { vehicle: c.key(2) })
  await settle(11_000)
  expect(s.sent(PREFLIGHT_STORAGE).map((x) => x.target_system)).toEqual([1])
})

describe('the camera', () => {
  const shoot = async (o: Parameters<typeof host>[1]) => {
    const s = host({ 1: {} }, o), c = await s.connect(), r = s.client.call('vehicle.triggerCamera', { vehicle: c.key(1) })
    return { ...s, r }
  }
  it('is not triggered a second time because the answer was lost', async () => {
    const s = await shoot({ mute: [DO_DIGICAM_CONTROL] })
    await settle(20_000)
    expect(await s.r).toMatchObject({ outcome: 'timeout' })
    expect([s.sent(DO_DIGICAM_CONTROL).length, s.t.of('DIGICAM_CONTROL').length]).toEqual([1, 0])
  })
  it('of a vehicle that does not take the command gets the old message', async () => {
    const s = await shoot({ mute: [DO_DIGICAM_CONTROL] })
    await settle()
    s.say('COMMAND_ACK', { command: DO_DIGICAM_CONTROL, result: MAV_RESULT.UNSUPPORTED })
    await settle()
    expect(await s.r).toEqual({ outcome: 'sent', text: 'Sent' })
    expect(s.t.of('DIGICAM_CONTROL')).toHaveLength(1)
  })
})

it('says that an origin can not be set through a link that only reads', async () => {
  const s = host({ 1: {} }, { readOnly: true }), c = await s.connect()
  const r = s.client.call('vehicle.setOrigin', { vehicle: c.key(1), lat: 1, lng: 2, alt: 3 })
  r.catch(() => {})
  await settle()
  await expect(r).rejects.toThrow('read only')
})

describe('a swarm that is stopped', () => {
  it('arms and takes off nobody else', async () => {
    const l = openLink(), stop = new AbortController(), keys = [1, 2, 3, 4].map((id) => {
      l.heartbeat(2, { sysid: id })
      l.say('GLOBAL_POSITION_INT', { lat: -353630000 + id * 100, lon: 1491650000, alt: 584000, relative_alt: 0 }, { sysid: id })
      return l.link.vehicle(id, 1).key
    })
    const way = (lng: number) => ({ command: 16, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: -35.363, lng, alt: 15 })
    ;[149.165, 149.166, 149.168].forEach((lng, i) => l.link.vehicle(2, 1).mission.set(i, way(lng)))
    const feature = swarm({ at: (key: string) => [l.link, [...l.link.vehicles.values()].find((v) => v.key === key)] } as unknown as HostContext)
    const beat = setInterval(() => [1, 2, 3, 4].forEach((id) => l.heartbeat(2, { sysid: id })), 500)
    stops.push(() => clearInterval(beat))
    l.t.onSend = (f) => void (f.is('COMMAND_LONG') && f.data.command !== MAV_CMD.COMPONENT_ARM_DISARM && l.say('COMMAND_ACK', { command: f.data.command, result: 0 }, { sysid: f.data.target_system }))
    const [ground, air, ...others] = keys as [string, string, ...string[]]
    const run = Promise.resolve(feature.handlers['swarm.run']({ kind: 'waypoint', ground, air, others, options: waypointDefaults }, { signal: stop.signal, progress: () => {} })).catch(() => 'stopped')
    const sent = (command: number) => l.t.of('COMMAND_LONG').filter((x) => x.command === command).map((x) => x.target_system)
    await settle(3000)
    expect(sent(MAV_CMD.COMPONENT_ARM_DISARM)).toEqual([2])
    stop.abort()
    await settle()
    l.say('COMMAND_ACK', { command: MAV_CMD.COMPONENT_ARM_DISARM, result: 0 }, { sysid: 2 })
    await settle(30_000)
    expect(await run).toBe('stopped')
    expect(sent(MAV_CMD.COMPONENT_ARM_DISARM)).toEqual([2])
    expect(sent(MAV_CMD.TAKEOFF)).toEqual([])
  })
  it('knows how high a vehicle is above home, also while its height above sea level is shown', () => {
    const l = openLink()
    l.heartbeat()
    l.say('GLOBAL_POSITION_INT', { lat: -353630000, lon: 1491650000, relative_alt: 30_000, alt: 630_000 })
    const v = l.vehicle()
    expect(craftOf(l.link, v).now.alt).toBeCloseTo(30)
    // Alt AMSL, with home at 600 m: followers sent this height above home would climb 600 m
    v.state.altoffsethome = -600
    expect(v.state.alt).toBeCloseTo(630)
    expect(craftOf(l.link, v).now.alt).toBeCloseTo(30)
  })
  it('sends no place to one that was still changing to Guided', async () => {
    const l = openLink(), stop = new AbortController()
    l.heartbeat()
    const r = craftOf(l.link, l.vehicle(), stop.signal).waypoint({ lat: 1, lng: 2, alt: 10 }).catch(() => 'stopped')
    await settle()
    stop.abort()
    l.say('COMMAND_ACK', { command: MAV_CMD.DO_SET_MODE, result: 0 })
    await settle(5000)
    expect(await r).toBe('stopped')
    expect(l.t.of('SET_POSITION_TARGET_GLOBAL_INT')).toEqual([])
  })
})
