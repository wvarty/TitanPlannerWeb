import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { Chunks, vehicleLogs, type LogFile } from '../../src/host/logs.ts'
import type { DownloadedLog, VehicleLog } from '../../src/api/logs.ts'
import { openLink } from '../link/fake.ts'
import { sampleLog } from './writer.ts'

/** A vehicle with logs that sends them as AP_Logger_MAVLinkLogTransfer does: one transfer, and short at the end. */
function start(logs: Uint8Array[], lose: (n: number) => boolean = () => false) {
  const o = openLink()
  o.heartbeat()
  const v = o.vehicle()
  v.aptype = 2
  const written = new Map<string, Uint8Array>()
  const parts = new Map<string, { bytes: Uint8Array; have: Uint8Array }>()
  const files = {
    partial: async () => [...parts.keys()],
    open: async (dir: string, name: string): Promise<LogFile> => {
      const old = parts.get(name)
      let bytes = old?.bytes ?? new Uint8Array(0)
      return {
        have: old?.have ?? new Uint8Array(0),
        write(at, b) {
          if (at + b.length > bytes.length) {
            const more = new Uint8Array(at + b.length)
            more.set(bytes)
            bytes = more
          }
          bytes.set(b, at)
        },
        source: () => ({ size: bytes.length, read: (at, n) => bytes.subarray(at, at + n) }),
        finish: async (final, size) => {
          written.set(`${dir}/${final}`, bytes.slice(0, size))
          parts.delete(name)
          return `${dir}/${final}`
        },
        keep: async (have) => void (have.some((x) => x) ? parts.set(name, { bytes, have }) : parts.delete(name)),
      }
    },
  }
  const feature = vehicleLogs({ at: () => [o.link, v], logDir: () => 'logs', platform: { logFiles: files } } as unknown as HostContext)
  let sending: { id: number; at: number; left: number } | undefined
  let n = 0
  let dead = false
  let ends = 0
  const timer = setInterval(() => {
    for (let i = 0; i < 100 && sending && !dead; i++) {
      const log = logs[sending.id - 1]!
      const count = Math.max(0, Math.min(90, sending.left, log.length - sending.at))
      const data = [...log.slice(sending.at, sending.at + count)]
      const s = sending
      if (!lose(n++)) o.say('LOG_DATA', { id: s.id, ofs: s.at, count, data })
      s.at += count
      s.left -= count
      if (count < 90 || s.left === 0 || s.at >= log.length) sending = undefined
    }
  }, 20)
  o.t.onSend = (f) => {
    if (f.is('LOG_REQUEST_LIST') && !dead) {
      const { start: a, end: b } = f.data
      logs.forEach((l, i) => {
        if (i + 1 >= a && i + 1 <= b && !lose(n++)) setTimeout(() => o.say('LOG_ENTRY', { id: i + 1, num_logs: logs.length, last_log_num: logs.length, time_utc: i === 0 ? 100 : 1_700_000_000, size: l.length }), i)
      })
      if (logs.length === 0) o.say('LOG_ENTRY', { id: 0, num_logs: 0, last_log_num: 0, time_utc: 0, size: 0 })
    } else if (f.is('LOG_REQUEST_DATA')) sending = { id: f.data.id, at: f.data.ofs, left: f.data.count }
    else if (f.is('LOG_REQUEST_END')) {
      ends++
      sending = undefined
    }
  }
  const stop = new AbortController()
  const ctx = { signal: stop.signal, progress: vi.fn() }
  return {
    ...o, v, written, parts, stop, ctx, timer, ends: () => ends, die: (d: boolean) => void (dead = d),
    list: () => feature.handlers['dataflash.list']({ vehicle: v.key }, ctx as never) as Promise<VehicleLog[]>,
    download: (id: number, signal = stop.signal) => feature.handlers['dataflash.download']({ vehicle: v.key, id, size: logs[id - 1]!.length, time: null }, { ...ctx, signal } as never) as Promise<DownloadedLog>,
    erase: () => feature.handlers['dataflash.erase']({ vehicle: v.key }, ctx as never) as Promise<void>,
  }
}
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8)) & 255)

describe('the dataflash logs of a vehicle', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('lists them, asking again for the entries that were lost', async () => {
    const o = start([bytes(10), bytes(20), bytes(30)], (n) => n === 1)
    const list = o.list()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await list).toEqual([{ id: 1, size: 10, time: null }, { id: 2, size: 20, time: 1_700_000_000_000 }, { id: 3, size: 30, time: 1_700_000_000_000 }])
    expect(o.t.of('LOG_REQUEST_LIST').map((r) => [r.start, r.end])).toEqual([[0, 0xffff], [2, 3]])
  })
  it('lists none, and refuses while armed', async () => {
    const o = start([])
    expect(await o.list()).toEqual([])
    o.v.state.armed = true
    await expect(o.list()).rejects.toThrow('Disarm the vehicle to list its logs.')
    await expect(o.erase()).rejects.toThrow('Disarm')
    expect(o.t.of('LOG_ERASE')).toEqual([])
  })
  it.each([['a third of the packets lost', (n: number) => (n * 7919) % 3 === 0], ['none lost', () => false], ['the last packet lost', (n: number) => n === 110]] as const)('downloads the same bytes with %s', async (_, lose) => {
    for (const size of [10_000, 9_990 /* whole packets: none is short */, 1]) {
      const log = bytes(size)
      const o = start([log], lose)
      const done = o.download(1)
      await vi.advanceTimersByTimeAsync(60_000)
      clearInterval(o.timer)
      const r = await done
      expect(r.size).toBe(size)
      expect(o.written.get('logs/QUADROTOR/1/1 No date.bin')).toEqual(log)
      expect(o.ends()).toBe(1)
      expect(o.parts.size).toBe(0)
    }
  })
  it('names a log by its first GPS fix', async () => {
    const o = start([sampleLog().toArray()])
    const done = o.download(1)
    await vi.advanceTimersByTimeAsync(5000)
    const d = new Date('2024-02-04T00:01:22Z')
    const two = (n: number) => String(n).padStart(2, '0')
    expect((await done).path).toBe(`logs/QUADROTOR/1/${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-22.bin`)
  })
  it('keeps what came when it is stopped, and goes on from there', async () => {
    const log = bytes(400_000)
    const o = start([log], (n) => n % 50 === 3)
    const stop = new AbortController()
    const first = o.download(1, stop.signal).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(400)
    await expect(o.download(1)).rejects.toThrow('already in progress')
    stop.abort(new Error('Canceled'))
    expect(await first).toBeInstanceOf(Error)
    const had = new Chunks([...o.parts.values()][0]!.have)
    expect(had.count).toBeGreaterThan(1000)
    const asked = o.t.of('LOG_REQUEST_DATA').length
    const again = o.download(1)
    await vi.advanceTimersByTimeAsync(30_000)
    await again
    expect(o.written.get('logs/QUADROTOR/1/1 No date.bin')).toEqual(log)
    // the last it had is checked, then it goes on
    expect(o.t.of('LOG_REQUEST_DATA').slice(asked, asked + 2).map((q) => q.ofs)).toEqual([(had.first - 1) * 90, had.first * 90])
  })
  it('starts again when the number is another log\'s now', async () => {
    const logs = [bytes(400_000)]
    const o = start(logs)
    const stop = new AbortController()
    const first = o.download(1, stop.signal).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(400)
    stop.abort(new Error('Canceled'))
    await first
    logs[0] = bytes(300_000).map((b) => b ^ 7)
    const again = o.download(1)
    await vi.advanceTimersByTimeAsync(10_000)
    await again
    expect(o.written.get('logs/QUADROTOR/1/1 No date.bin')).toEqual(logs[0])
  })
  it('gives up on a vehicle that went quiet, in both halves', async () => {
    const o = start([bytes(100_000)])
    const done = o.download(1).catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(50)
    o.die(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await done).toBe("Couldn't download log 1: the vehicle stopped sending it")
    expect(o.parts.size).toBe(1)
  })
  it('erases only when asked, twice as TP does', async () => {
    const o = start([])
    expect(o.t.of('LOG_ERASE')).toEqual([])
    await o.erase()
    expect(o.t.of('LOG_ERASE')).toHaveLength(2)
  })
})
describe('Chunks', () => {
  it('finds the gaps', () => {
    const c = new Chunks()
    for (const i of [0, 1, 4, 5, 9]) c.add(i)
    expect([c.first, c.count, c.gap(10), c.gap(10, 5), c.gap(6, 5)]).toEqual([2, 5, [2, 2], [6, 3], undefined])
    expect(new Chunks(c.bits).gap(12, 6)).toEqual([6, 3])
  })
})
