/** After Abort a script's calls send nothing more: not the next try, and not the next step. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { ScriptCalls } from '../../src/scripts/calls.ts'
import { displayUnits } from '../../src/util/units.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })
const item = { command: 16, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: -35, lng: 149, alt: 20 }
const calls: [string, unknown[], type?: number][] = [
  ['arm', [true, false]], ['command', [22, [0, 0, 0, 0, 0, 0, 10], true]], ['commandInt', [192, 3, [0, 0, 0, 0], 0, 0, 10]], ['setMode', ['Loiter']],
  ['guided', [item]], ['guided', [item], 1], ['setAlt', [20]], ['setCurrent', [2]], ['setParam', ['RC5_TRIM', 1600, false]], ['readParam', ['RC5_TRIM']],
  ['params', []], ['home', []], ['count', []], ['item', [1]], ['setCount', [3]], ['setItem', [item, 1, 0]], ['rc', [3, 1500, true]],
]
// 1 is a plane, which takes other messages for some of them
it.each(calls)('%s %j', async (op, args, type = 2) => {
  const { t, link, say, heartbeat, vehicle } = openLink()
  heartbeat(type)
  say('PARAM_VALUE', { param_id: 'RC5_TRIM', param_value: 1500, param_type: 4, param_count: 1, param_index: 0 })
  const v = vehicle()!
  const scripts = new ScriptCalls({ at: () => [link, v], links: () => [link] } as unknown as HostContext, v.key, displayUnits({ distunits: null, altunits: null, speedunits: null }), () => undefined)
  const abort = new AbortController()
  const over = scripts.call(op, args, abort.signal).catch(() => undefined)
  await vi.advanceTimersByTimeAsync(15)
  const sent = t.sent.length
  expect(sent).toBeGreaterThan(0)
  abort.abort()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(t.sent.length).toBe(sent)
  await over
})
