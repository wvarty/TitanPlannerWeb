/** The host's calibration feature against a scripted vehicle. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defaultLinkConfig } from '../../src/link/index.ts'
import { calibration } from '../../src/host/calibration.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { MAV_CMD } from '../../src/mavlink/index.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setup() {
  const l = openLink()
  l.heartbeat()
  const v = l.vehicle()
  const events: unknown[] = []
  const linkHooks: ((link: typeof l.link) => void)[] = []
  const ctx = { config: defaultLinkConfig(), at: () => [l.link, v], emit: (_: string, d: unknown) => events.push(d), onLink: (cb: never) => void linkHooks.push(cb) } as unknown as HostContext
  const h = calibration(ctx).handlers
  linkHooks.forEach((cb) => cb(l.link))
  l.t.sent.length = 0
  const param = (name: string, value: number) => l.say('PARAM_VALUE', { param_id: name, param_value: value, param_type: 9, param_count: 10, param_index: 0 })
  const steps: unknown[] = []
  const abort = new AbortController()
  const call = { signal: abort.signal, progress: (p: unknown) => void steps.push(p) } as never
  const ack = (command: number, result = 0) => l.say('COMMAND_ACK', { command, result })
  return { ...l, v, h, ctx: call, events, param, steps, abort, ack, vehicle: v.key, commands: () => l.t.of('COMMAND_LONG').map((c) => [c.command, c.param1, c.param2, c.param3, c.param4, c.param5]) }
}

it('spins a motor once, though nothing answers', async () => {
  const s = setup()
  const r = s.h['motor.test']({ vehicle: s.vehicle, motor: 2, throttle: 5, seconds: 2, count: 0 }, s.ctx)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await r).toMatchObject({ outcome: 'timeout' })
  expect(s.commands()).toEqual([[MAV_CMD.DO_MOTOR_TEST, 2, 0, 5, 2, 0]])
})
it('says why a motor was not spun, in the vehicle’s words', async () => {
  const s = setup()
  const r = s.h['motor.test']({ vehicle: s.vehicle, motor: 1, throttle: 5, seconds: 2, count: 0 }, s.ctx)
  await vi.advanceTimersByTimeAsync(0)
  s.ack(MAV_CMD.DO_MOTOR_TEST, 4)
  s.say('STATUSTEXT', { severity: 2, text: 'Motor Test: Safety switch' })
  await vi.advanceTimersByTimeAsync(1500)
  expect(await r).toMatchObject({ outcome: 'rejected', text: 'Motor Test: Safety switch' })
})
it('does not start a motor after they were stopped', async () => {
  const s = setup()
  const spin = (motor: number) => s.h['motor.test']({ vehicle: s.vehicle, motor, throttle: 5, seconds: 2, count: 0 }, s.ctx)
  const tests = [spin(1), spin(2)]
  await vi.advanceTimersByTimeAsync(0)
  void s.h['motor.stop']({ vehicle: s.vehicle, motors: 4 }, s.ctx)
  for (let i = 0; i < 3; i++) s.ack(MAV_CMD.DO_MOTOR_TEST)
  await vi.advanceTimersByTimeAsync(2000)
  expect((await Promise.all(tests)).map((r) => r.outcome)).toEqual(['accepted', 'rejected'])
  expect(s.commands().filter((c) => c[3] === 5)).toEqual([[MAV_CMD.DO_MOTOR_TEST, 1, 0, 5, 2, 0]])
})
it('stops every motor at once, also while a test waits for its answer, until it is heard', async () => {
  const s = setup()
  void s.h['motor.test']({ vehicle: s.vehicle, motor: 1, throttle: 5, seconds: 2, count: 0 }, s.ctx)
  await vi.advanceTimersByTimeAsync(0)
  const stop = s.h['motor.stop']({ vehicle: s.vehicle, motors: 4 }, s.ctx)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.commands().slice(1)).toEqual([1, 2, 3, 4].map((m) => [MAV_CMD.DO_MOTOR_TEST, m, 0, 0, 0, 0]))
  await vi.advanceTimersByTimeAsync(1100)
  expect(s.commands()).toHaveLength(9)
  // the test's answer, then the stop's
  s.ack(MAV_CMD.DO_MOTOR_TEST, 4)
  s.ack(MAV_CMD.DO_MOTOR_TEST)
  await vi.advanceTimersByTimeAsync(0)
  expect(await stop).toMatchObject({ outcome: 'accepted' })
})

/** answers what driving an output sends */
function obliging(s: ReturnType<typeof setup>) {
  s.t.onSend = (f) => {
    if (f.is('PARAM_SET')) queueMicrotask(() => s.param(f.data.param_id, f.data.param_value))
    if (f.is('COMMAND_LONG')) queueMicrotask(() => s.ack(f.data.command))
  }
}
const order = (s: ReturnType<typeof setup>) => s.t.sent.flatMap((f): string[] => f.is('PARAM_SET') ? [`${f.data.param_id}=${f.data.param_value}`] : f.is('COMMAND_LONG') ? [`${f.data.param1}:${f.data.param2}`] : [])
it('borrows an output for a test, drives it and sets its function back', async () => {
  const s = setup()
  s.param('SERVO3_FUNCTION', 4)
  obliging(s)
  const r = s.h['outputs.drive']({ vehicle: s.vehicle, outputs: [{ servo: 3, path: [[0, 1900], [3000, 1900]] }] }, s.ctx)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await r).toEqual({ how: 'done', error: undefined, left: [] })
  const sent = order(s)
  expect(sent[0]).toBe('SERVO3_FUNCTION=0')
  expect(sent.slice(1, -1)).toEqual(['3:1900', '3:1900', '3:1900'])
  expect(sent.at(-1)).toBe('SERVO3_FUNCTION=4')
})
it('sets an output back when it is stopped, the caller goes away or the vehicle is armed', async () => {
  for (const how of ['stopped', 'gone', 'armed'] as const) {
    const s = setup()
    s.param('SERVO3_FUNCTION', 70)
    obliging(s)
    const r = s.h['outputs.drive']({ vehicle: s.vehicle, outputs: [{ servo: 3, path: [[0, 1050], [30_000, 1050]], rest: 1000 }] }, s.ctx)
    await vi.advanceTimersByTimeAsync(500)
    if (how === 'stopped') void s.h['outputs.stop']({ vehicle: s.vehicle }, s.ctx)
    if (how === 'gone') s.abort.abort()
    if (how === 'armed') s.heartbeat(2, {}) // disarmed still
    if (how === 'armed') s.say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81 | 128, system_status: 4, mavlink_version: 3 })
    await vi.advanceTimersByTimeAsync(500)
    expect(await r).toMatchObject({ how: how === 'armed' ? 'armed' : 'stopped', left: [] })
    // the zero throttle first, in case the function doesn't go back; not to an armed one
    expect(order(s).slice(-2)).toEqual(how === 'armed' ? ['3:1050', 'SERVO3_FUNCTION=70'] : ['3:1000', 'SERVO3_FUNCTION=70'])
  }
})
it('says which output it could not set back, and when the autopilot refuses', async () => {
  const s = setup()
  s.param('SERVO3_FUNCTION', 4)
  let refuse = false
  s.t.onSend = (f) => {
    if (f.is('PARAM_SET') && !refuse) queueMicrotask(() => s.param(f.data.param_id, f.data.param_value))
    if (f.is('COMMAND_LONG')) queueMicrotask(() => s.ack(f.data.command, 4))
    if (f.is('COMMAND_LONG')) refuse = true
  }
  const r = s.h['outputs.drive']({ vehicle: s.vehicle, outputs: [{ servo: 3, path: [[0, 1900], [3000, 1900]] }] }, s.ctx)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(await r).toEqual({ how: 'failed', error: 'the autopilot refused to drive Servo 3', left: [[3, 4]] })
})

it('follows the six positions', async () => {
  const s = setup()
  const r = s.h['accel.calibrate']({ vehicle: s.vehicle }, s.ctx)
  await vi.advanceTimersByTimeAsync(0)
  expect(s.commands()).toEqual([[MAV_CMD.PREFLIGHT_CALIBRATION, 0, 0, 0, 0, 1]])
  for (let pos = 1; pos <= 6; pos++) {
    s.say('COMMAND_LONG', { command: MAV_CMD.ACCELCAL_VEHICLE_POS, param1: pos, target_system: 255, target_component: 190 })
    await s.h['accel.confirm']({ vehicle: s.vehicle }, s.ctx)
    // pressed twice
    await s.h['accel.confirm']({ vehicle: s.vehicle }, s.ctx)
  }
  expect(s.commands().slice(1)).toEqual([1, 2, 3, 4, 5, 6].map((p) => [MAV_CMD.ACCELCAL_VEHICLE_POS, p, 0, 0, 0, 0]))
  s.say('STATUSTEXT', { severity: 2, text: 'Calibration successful' })
  expect(await r).toMatchObject({ ok: true })
  expect(s.steps.slice(0, 2)).toEqual([{ pos: 1, ready: true }, { pos: 1, ready: false }])
})
it('says that the vehicle did not start calibrating', async () => {
  const s = setup()
  const r = s.h['accel.calibrate']({ vehicle: s.vehicle }, s.ctx)
  await vi.advanceTimersByTimeAsync(0)
  s.ack(MAV_CMD.PREFLIGHT_CALIBRATION, 4)
  expect(await r).toMatchObject({ ok: false })
})
it('tells how the compasses get on, also when it was started elsewhere', async () => {
  const s = setup()
  expect(await s.h['compass.state']({ vehicle: s.vehicle }, s.ctx)).toMatchObject({ waiting: false })
  expect(s.t.sent).toEqual([])
  s.say('MAG_CAL_PROGRESS', { compass_id: 1, completion_pct: 30, attempt: 1 })
  s.say('MAG_CAL_REPORT', { compass_id: 1, cal_status: 4, autosaved: 1 })
  s.say('MAG_CAL_REPORT', { compass_id: 1, cal_status: 4, autosaved: 1 })
  expect(s.events).toHaveLength(2)
})
it('knows that the vehicle started again', () => {
  const s = setup()
  for (const time_boot_ms of [60_000, 59_900, 61_000, 300]) s.say('ATTITUDE', { time_boot_ms })
  expect(s.events).toEqual([expect.objectContaining({ state: expect.any(Object) as unknown }), { key: s.vehicle }])
})
it('reads names the vehicle does not list, and gives up on those it doesn’t have', async () => {
  const s = setup()
  s.t.onSend = (f) => void (f.is('PARAM_REQUEST_READ') && f.data.param_id === 'ADSB_LIST_MAX' && queueMicrotask(() => s.param('ADSB_LIST_MAX', 25)))
  const r = s.h['params.readNames']({ vehicle: s.vehicle, names: ['ADSB_LIST_MAX', 'ADSB_NOPE'] }, s.ctx)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await r).toEqual(['ADSB_LIST_MAX'])
})
it('saves a flight ID in a transponder and reads it back', async () => {
  const s = setup()
  s.t.onSend = (f) => void (f.is('UAVIONIX_ADSB_GET') && queueMicrotask(() => s.say('UAVIONIX_ADSB_OUT_CFG_FLIGHTID', { flight_id: 'N123    \0' }, { compid: 156 })))
  const r = s.h['transponder.save']({ vehicle: s.vehicle, what: 'flightId', id: 'N123' }, s.ctx)
  await vi.advanceTimersByTimeAsync(1000)
  expect(await r).toEqual({ has: 'N123' })
  expect(s.t.names()).toEqual(['UAVIONIX_ADSB_OUT_CFG_FLIGHTID', 'UAVIONIX_ADSB_OUT_CFG_FLIGHTID', 'UAVIONIX_ADSB_GET'])
})
