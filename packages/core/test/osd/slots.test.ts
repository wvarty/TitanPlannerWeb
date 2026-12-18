import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { osd } from '../../src/host/osd.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { checkFrame, encodeV2 } from '../../src/mavlink/frame.ts'

type Answer = (data: { request_id: number; result: number; param_id?: string }) => void
/** A link whose vehicle answers as `answer` has it. */
function setUp(answer: (name: string, data: Record<string, unknown>, reply: Answer) => void, state: { isOpen?: boolean; playback?: boolean; readOnly?: boolean } = {}) {
  const listeners = new Map<string, Set<Answer>>()
  const sent: [string, Record<string, unknown>][] = []
  const link = {
    isOpen: true, playback: false, readOnly: false, ...state,
    subscribe: (name: string, _v: unknown, cb: Answer) => {
      const set = listeners.get(name) ?? new Set()
      listeners.set(name, set.add(cb))
      return () => set.delete(cb)
    },
    send: (name: string, data: Record<string, unknown>) => {
      sent.push([name, data])
      answer(name, data, (d) => { queueMicrotask(() => listeners.get(`${name}_REPLY`)?.forEach((cb) => { cb(d) })) })
    },
    request: (o: { send(): void; expect(done: (v: unknown) => void): (() => void)[] }) => new Promise((resolve) => {
      const off = o.expect((v) => {
        resolve(v)
        off.forEach((f) => { f() })
      })
      o.send()
    }),
  }
  const ctx = { at: () => [link, { sysid: 1, compid: 1 }] } as unknown as HostContext
  return { feature: osd(ctx), sent, call: { signal: new AbortController().signal, progress: () => {} } }
}

describe('the slots of screens 5 and 6', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('reads the name in each, "" where it has none, and asks again for one without an answer', async () => {
    let lost = true
    const { feature, sent, call } = setUp((_, d, reply) => {
      if (d['osd_screen'] === 6 && d['osd_index'] === 9 && lost) return void (lost = false)
      const empty = d['osd_index'] !== 1
      reply({ request_id: d['request_id'] as number, result: empty ? 2 : 0, param_id: empty ? '' : 'PARAM_NAME_12345' })
    })
    const reading = Promise.resolve(feature.handlers['osd.slots']({ vehicle: 'x' }, call))
    await vi.advanceTimersByTimeAsync(5000)
    const slots = await reading
    expect(slots).toHaveLength(18)
    expect(slots.filter((s) => s.name)).toEqual([{ screen: 5, index: 1, name: 'PARAM_NAME_12345' }, { screen: 6, index: 1, name: 'PARAM_NAME_12345' }])
    expect(sent).toHaveLength(19)
    expect(new Set(sent.map(([, d]) => d['request_id'])).size).toBe(19)
  })
  it('says when nothing answers', async () => {
    const { feature, call } = setUp(() => {})
    const reading = expect(Promise.resolve(feature.handlers['osd.slots']({ vehicle: 'x' }, call))).rejects.toThrow(/did not answer/)
    await vi.advanceTimersByTimeAsync(10_000)
    await reading
  })
  it.each([['a read-only link', { readOnly: true }], ['a log that is played back', { playback: true }], ['a closed link', { isOpen: false }]])('sends nothing on %s, and says so at once', async (_, state) => {
    const { feature, sent, call } = setUp(() => {}, state)
    const slots = [{ screen: 5, index: 1, name: 'RLL_RATE_P', type: 0, min: 0, max: 1, increment: 0.01 }]
    const all = [
      expect(Promise.resolve().then(() => feature.handlers['osd.setSlots']({ vehicle: 'x', slots }, call))).rejects.toThrow(/read only|Not connected/),
      expect(Promise.resolve().then(() => feature.handlers['osd.slots']({ vehicle: 'x' }, call))).rejects.toThrow(/read only|Not connected/),
    ]
    await vi.advanceTimersByTimeAsync(60_000)
    await Promise.all(all)
    expect(sent).toEqual([])
  })
  it("sends each change once and reports the vehicle's answer", async () => {
    const { feature, sent, call } = setUp((_, d, reply) => { reply({ request_id: d['request_id'] as number, result: d['osd_index'] === 1 ? 0 : 3 }) })
    const slot = { screen: 5, type: 0, min: 0, max: 1, increment: 0.01 }
    const r = await feature.handlers['osd.setSlots']({ vehicle: 'x', slots: [{ ...slot, index: 1, name: 'RLL_RATE_P' }, { ...slot, index: 2, name: 'NOPE' }] }, call)
    expect(r).toEqual([{ screen: 5, index: 1, ok: true }, { screen: 5, index: 2, ok: false, error: 'Update Failed' }])
    expect(sent[0]![1]).toMatchObject({ osd_screen: 5, osd_index: 1, param_id: 'RLL_RATE_P', config_type: 0, min_value: 0, max_value: 1, increment: 0.01 })
    expect(sent).toHaveLength(2)
  })
})

/** TP OsdTuningSlotProviderTests, whose DecodeParamId is the codec's here. */
describe('OsdTuningSlotProviderTests', () => {
  const decode = (param_id: string) =>
    checkFrame(encodeV2('OSD_PARAM_SHOW_CONFIG_REPLY', { request_id: 1, param_id, result: 0, config_type: 0, min_value: 0, max_value: 1, increment: 0.1 }, { sysid: 1, compid: 1 }), 0)!.data['param_id' as never]
  it('DecodeParamIdStopsAtNullTerminator', () => { expect(decode('SHORT_NAME')).toBe('SHORT_NAME') })
  it('DecodeParamIdUsesAllBytesForSixteenCharacterName', () => { expect(decode('PARAM_NAME_12345')).toBe('PARAM_NAME_12345') })
})
