import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { compassmot } from '../../src/host/compassmot.ts'
import { openLink } from '../link/fake.ts'

describe('compass/motor calibration', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }))
  afterEach(() => vi.useRealTimers())
  const begin = () => {
    const o = openLink()
    o.heartbeat()
    const feature = compassmot({ at: () => [o.link, o.vehicle()] } as unknown as HostContext), abort = new AbortController(), seen: unknown[] = []
    const run = Promise.resolve(feature.handlers['compassmot.run']({ vehicle: 'a' }, { signal: abort.signal, progress: (p: unknown) => void seen.push(p) } as never))
    const acks = () => o.t.of('COMMAND_ACK').length
    return { ...o, feature, abort, seen, run, acks, asked: () => o.t.of('COMMAND_LONG').map((c) => [c.command, c.param6]) }
  }
  it('asks once, shows what is measured, and ends when it is told to', async () => {
    const c = begin()
    expect(c.asked()).toEqual([[241, 1]])
    c.say('COMMAND_ACK', { command: 241, result: 0 })
    c.say('COMPASSMOT_STATUS', { throttle: 505, current: 12, interference: 8, CompensationX: 1, CompensationY: 2, CompensationZ: 3 })
    expect(c.seen).toEqual(['started', { throttle: 50.5, current: 12, interference: 8, x: 1, y: 2, z: 3 }])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(c.asked()).toHaveLength(1)
    void c.feature.handlers['compassmot.finish']({ vehicle: 'a' }, undefined as never)
    c.say('STATUSTEXT', { severity: 6, text: 'Calibration successful' })
    expect(await c.run).toEqual({ ok: true, text: 'Calibration successful' })
    await vi.advanceTimersByTimeAsync(50)
    expect(c.acks()).toBe(2)
  })
  it('says why the vehicle refuses', async () => {
    const c = begin()
    c.say('STATUSTEXT', { severity: 2, text: 'Throttle not zero' })
    c.say('COMMAND_ACK', { command: 241, result: 4 })
    expect(await c.run).toEqual({ ok: false, text: 'Throttle not zero' })
  })
  it('stops the motors when it is cancelled, and when nothing is heard', async () => {
    const a = begin()
    a.abort.abort()
    expect(await a.run).toEqual({ ok: false, text: 'Canceled' })
    await vi.advanceTimersByTimeAsync(50)
    expect(a.acks()).toBe(2)
    const b = begin()
    await vi.advanceTimersByTimeAsync(6100)
    expect(await b.run).toEqual({ ok: false, text: 'No answer from the vehicle' })
    expect([b.asked().length, b.acks()]).toEqual([3, 2])
  })
})
