import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { params } from '../../src/host/params.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { MAV_PARAM_ERROR } from '../../src/mavlink/generated/enums.ts'
import type { WriteOutcome } from '../../src/params/write-by-name.ts'
import { openLink } from '../link/fake.ts'

describe('params.writeByName', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  function start(autopilot = 3, readOnly = false) {
    const o = openLink({ readOnly })
    o.heartbeat()
    const v = o.vehicle()
    v.apname = autopilot
    const feature = params({ at: () => [o.link, v] } as unknown as HostContext)
    const stop = new AbortController()
    const texts: string[] = []
    const write = (values: Record<string, number>) => feature.handlers['params.writeByName'](
      { vehicle: v.key, values: Object.entries(values).map(([name, value]) => ({ name, value })) }, { signal: stop.signal, progress: (p) => void texts.push(p.text) } as never) as Promise<WriteOutcome>
    return { ...o, v, feature, write, stop, texts }
  }

  it('sends the enables first, takes the answers, and the parameters join the vehicle\'s', async () => {
    const o = start()
    const has = new Set(['OSD2_ENABLE'])
    o.t.onSend = (f) => {
      if (!f.is('PARAM_SET')) return
      const { param_id, param_value } = f.data
      if (param_id === 'STAT_RESET') return o.say('PARAM_ERROR', { param_id, error: MAV_PARAM_ERROR.READ_ONLY, target_system: 255 })
      if (!has.has(param_id)) return
      if (param_id === 'OSD2_ENABLE') has.add('OSD2_FONT')
      o.say('PARAM_VALUE', { param_id, param_value, param_type: 9, param_count: 900, param_index: 65535 })
    }
    const done = o.write({ OSD2_FONT: 1, OSD2_ENABLE: 1, STAT_RESET: 1, NOT_THERE: 5, A_NAME_OF_TOO_MANY_LETTERS: 1 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await done).toEqual({ written: ['OSD2_ENABLE', 'OSD2_FONT'], denied: ['STAT_RESET'], missing: ['NOT_THERE', 'A_NAME_OF_TOO_MANY_LETTERS'], canceled: false })
    expect(o.t.of('PARAM_SET')[0]).toMatchObject({ param_id: 'OSD2_ENABLE', param_type: 9 })
    expect(o.t.of('PARAM_SET').some((p) => 'A_NAME_OF_TOO_MANY_LETTERS'.startsWith(p.param_id))).toBe(false)
    expect(o.v.params.value('OSD2_FONT')).toBe(1)
    expect(await o.feature.handlers['params.counts']({ vehicle: o.v.key }, undefined as never)).toEqual({ reported: 900, received: 2 })
    expect(o.texts[0]).toBe('Writing 4 parameters the vehicle doesn\'t list, pass 1')
  })
  it('stops when it is canceled, and when the link goes', async () => {
    for (const end of ['cancel', 'close'] as const) {
      const o = start()
      const done = o.write(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`P${i}`, i])))
      await vi.advanceTimersByTimeAsync(100)
      const before = o.t.of('PARAM_SET').length
      expect(before).toBeLessThan(10)
      if (end === 'cancel') o.stop.abort()
      else void o.link.close('gone')
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await done).toMatchObject({ written: [], canceled: true })
      expect(o.t.of('PARAM_SET').length).toBeLessThanOrEqual(before + 1)
    }
  })
  it('is for ArduPilot, and not on a link that only reads', async () => {
    await expect(start(12).write({ A: 1 })).rejects.toThrow('Only ArduPilot')
    const o = start(3, true)
    await expect(o.write({ A: 1 })).rejects.toThrow('read only')
    expect(o.t.of('PARAM_SET')).toEqual([])
  })
})
