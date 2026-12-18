import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cubeid } from '../../src/host/cubeid.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { crc32 } from '../../src/firmware/crc.ts'
import { noise } from '../firmware/image.ts'
import { openLink } from '../link/fake.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function start(compid = 236) {
  const o = openLink()
  o.heartbeat(2, { compid })
  const v = o.link.vehicle(1, compid)
  const { handlers } = cubeid({ emit: () => undefined, at: () => [o.link, v] } as unknown as HostContext)
  const stop = new AbortController()
  const seen: string[] = []
  const run = (data: Uint8Array, slow = false) => handlers['cubeid.update']({ vehicle: v.key, data, slow }, { signal: stop.signal, progress: (p) => void seen.push(p.text) } as never) as Promise<void>
  return { ...o, run, stop, seen }
}
/** A CubeID: after the start it asks for each piece by its place, and loses every seventh. */
function device(o: ReturnType<typeof start>, size: number) {
  const got = new Uint8Array(size)
  let [offset, n, started] = [0, 0, false]
  const answer = () => o.say('CUBEPILOT_FIRMWARE_UPDATE_RESP', { offset, target_system: 255, target_component: 190 }, { compid: 236 })
  o.t.onSend = (f) => {
    if (f.is('CUBEPILOT_FIRMWARE_UPDATE_START') && !started) {
      started = true
      answer()
    }
    if (!f.is('ENCAPSULATED_DATA') || f.data.seqnr !== offset / 252 || ++n % 7 === 0) return
    got.set(f.data.data.slice(0, Math.min(252, size - offset)), offset)
    offset = Math.min(size, offset + 252)
    // not from within the sending
    setTimeout(answer, 1)
  }
  return got
}
it('gives the CubeID every piece it asks for', async () => {
  const o = start()
  const data = noise(5_000)
  const got = device(o, data.length)
  const done = o.run(data)
  await vi.advanceTimersByTimeAsync(20_000)
  await done
  expect(got).toEqual(data)
  expect(o.t.of('CUBEPILOT_FIRMWARE_UPDATE_START')[0]).toEqual({ target_system: 1, target_component: 236, size: 5000, crc: crc32(data) })
  expect(o.seen.at(-1)).toBe('Updating 5000 of 5000')
})
it('keeps asking while nothing answers, until it is canceled', async () => {
  const o = start()
  const done = o.run(noise(100)).catch((e: Error) => e.message)
  await vi.advanceTimersByTimeAsync(3_500)
  expect(o.t.of('CUBEPILOT_FIRMWARE_UPDATE_START')).toHaveLength(4)
  expect(o.t.of('ENCAPSULATED_DATA')).toHaveLength(0)
  o.stop.abort()
  expect(await done).toContain('Canceled')
  await vi.advanceTimersByTimeAsync(3_000)
  expect(o.t.of('CUBEPILOT_FIRMWARE_UPDATE_START')).toHaveLength(4)
})
it('is for the Remote ID component only', async () => {
  await expect(start(1).run(noise(100))).rejects.toThrow("isn't a CubeID")
})
