/** The logs behind their API, on real files. */
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FftResult, FftSource, LogAnalysis, LogIndexEntry, LogIndexProgress, OpenLogInfo, SpectrogramResult } from '@tgcs/core/api/services-logs.ts'
import { ZipReader } from '../src/zip.ts'
import { LogIndex } from '../src/logs/log-index.ts'
import { logService } from '../src/logs/service.ts'
import { telemetryLog } from '../../core/test/logs/writer.ts'

const data = (name: string) => join(import.meta.dirname, '../../../testdata/logs', name)
const FLIGHT = data('copter-flight.bin')
let dir: string
let service: ReturnType<typeof logService>
const DOCS = `<?xml version="1.0"?><loggermessagefile><logformat name="EV"><description>Event</description><fields><field name="Id"><description>what
 it was</description></field><field name="Flags"><description>f</description><bitmask><bit name="A"><value>2</value><description>a</description></bit></bitmask></field></fields></logformat></loggermessagefile>`
const fetch = vi.fn(async () => new Response(DOCS))
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tgcs-logservice-'))
  mkdirSync(join(dir, 'logs'))
  fetch.mockClear()
  service = logService({ dataDir: join(dir, 'data'), logDir: join(dir, 'logs'), fetch, signal: new AbortController().signal, offline: () => false })
})
afterEach(() => {
  service.stop()
  rmSync(dir, { recursive: true, force: true })
})
type Converted = { files: string[]; failed: { path: string; error: string }[] }
type Name = keyof typeof service.handlers
const progress = vi.fn()
const call = <T>(name: Name, params: object, signal = new AbortController().signal): Promise<T> =>
  Promise.resolve().then(() => (service.handlers[name] as (p: object, c: object) => T)(params, { signal, progress }))

describe('work on logs', () => {
  it('analyzes an open log, and draws its spectrum', async () => {
    const { id } = await call<OpenLogInfo>('logs.open', { path: FLIGHT })
    const [source] = await call<FftSource[]>('logs.fftSources', { id })
    expect(source).toMatchObject({ id: 'batch:ACC:0', name: 'ACC1 batches' })
    expect(await call<FftResult>('logs.fft', { id, source: source!.id, size: 1024 })).toMatchObject({ size: 1024, windows: 2 })
    expect((await call<SpectrogramResult>('logs.spectrogram', { id, source: source!.id, axis: 2, size: 256 })).freq).toHaveLength(128)
    expect((await call<LogAnalysis>('logs.analyze', { id })).text).toContain('Test Results:')
  })
  it('converts logs one after another, and says which could not be', async () => {
    const tlog = join(dir, 'logs', 'b.tlog'), out = join(dir, 'out')
    writeFileSync(tlog, telemetryLog())
    const r = await call<Converted>('logs.convert', { paths: [FLIGHT, tlog, join(dir, 'gone.bin')], to: 'kmz', folder: out })
    expect(r.files.map((f) => basename(f))).toEqual(['copter-flight.kmz', 'copter-flight-fp.kmz', 'b.kmz', 'b-fp.kmz'])
    expect(r.failed).toEqual([{ path: join(dir, 'gone.bin'), error: expect.stringContaining('ENOENT') }])
    const zip = await ZipReader.open(r.files[0]!)
    expect([...zip.entries.values()].map((e) => e.name)).toEqual(['doc.kml', 'block_plane_0.dae'])
    await zip.close()
    const text = await call<Converted>('logs.convert', { paths: [FLIGHT], to: 'log', folder: out })
    expect((await call<OpenLogInfo>('logs.open', { path: text.files[0]! })).count).toBe((await call<OpenLogInfo>('logs.open', { path: FLIGHT })).count)
    expect((await call<Converted>('logs.convert', { paths: text.files, to: 'log' })).failed[0]!.error).toContain('text already')
    const mat = await call<Converted>('logs.convert', { paths: [FLIGHT], to: 'mat', folder: out })
    expect(statSync(mat.files[0]!).size).toBeGreaterThan(1_000_000)
    expect(readdirSync(out).filter((f) => f.endsWith('.part') || f.endsWith('.tmp'))).toEqual([])
  })
  it('leaves nothing of a conversion that was stopped', async () => {
    const stop = new AbortController(), out = join(dir, 'out')
    progress.mockImplementation(() => stop.abort())
    await expect(call('logs.convert', { paths: [FLIGHT], to: 'csv', folder: out }, stop.signal)).rejects.toThrow()
    progress.mockReset()
    expect(readdirSync(out)).toEqual([])
  })
})

describe('an open log', () => {
  it('answers what a screen asks', async () => {
    const log = await call<OpenLogInfo>('logs.open', { path: FLIGHT })
    expect(log).toMatchObject({ kind: 'bin', name: 'copter-flight.bin', firmware: 'ArduCopter2', skipped: 0 })
    expect(log.end).toBeGreaterThan(log.start)
    const { id } = log
    const r = await call<{ series: { x: Float64Array; y: Float64Array; unit: string; error?: string; stats: { max: number } }[] }>('logs.series', {
      id, width: 100, items: [{ type: 'BARO[0]', field: 'Alt' }, { type: 'BARO[0]', field: 'Alt', modifier: 'x100 +5' }, { expression: 'BARO[0].Alt*2' }, { type: 'BARO', field: 'Nope' }, { expression: 'BARO.Alt +' }, { type: 'BARO', field: 'Alt', modifier: '/0' }],
    })
    const [alt, scaled, twice, ...bad] = r.series
    expect(alt!.unit).toBe('m')
    expect(alt!.stats.max).toBeGreaterThan(25)
    expect(scaled!.stats.max).toBeCloseTo(alt!.stats.max * 100 + 5, 3)
    expect(twice!.stats.max).toBeCloseTo(alt!.stats.max * 2, 3)
    expect(bad.map((s) => s.error)).toEqual(['BARO has no Nope', 'Something is missing at the end', expect.stringContaining('"/0" is not something')])
    const all = await call<{ total: number; rows: { line: number }[]; fields: Record<string, string[]> }>('logs.rows', { id, types: ['EV', 'MODE'], from: 1, count: 2 })
    expect(all.rows).toHaveLength(2)
    expect(all.fields).toMatchObject({ EV: ['TimeUS', 'Id'] })
    expect((await call<{ total: number }>('logs.rows', { id, types: [], from: 0, count: 1 })).total).toBe(log.count)
    const { row } = await call<{ row: number }>('logs.rowAt', { id, types: ['ATT'], timeMs: (log.start + log.end) / 2 })
    const [at] = (await call<{ rows: { timeMs: number }[] }>('logs.rows', { id, types: ['ATT'], from: row, count: 1 })).rows
    expect(Math.abs(at!.timeMs - (log.start + log.end) / 2)).toBeLessThan(1000)
    expect(await call('logs.checkExpression', { expression: 'nope(ATT.Roll)' })).toBe('There is no function nope')
  })
  it('refuses what is no log, and can be stopped', async () => {
    const path = join(dir, 'x.log')
    writeFileSync(path, 'Started\nStopped\n')
    await expect(call('logs.open', { path })).rejects.toThrow('x.log has no log messages')
    await expect(call('logs.open', { path: FLIGHT }, AbortSignal.abort())).rejects.toThrow()
  })
  it('describes its messages from ArduPilot\'s list, kept for a week', async () => {
    const { id } = await call<OpenLogInfo>('logs.open', { path: FLIGHT })
    const want = [{ name: 'EV', description: 'Event', fields: [{ name: 'Id', description: 'what it was' }, { name: 'Flags', description: 'f', bits: [{ name: 'A', mask: 2, description: 'a' }] }] }]
    expect(await call('logs.docs', { id })).toEqual(want)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(existsSync(join(dir, 'data', 'logmessages', 'LogMessagesCopter.xml'))).toBe(true)
  })
})

describe('the log index', () => {
  const list = (signal?: AbortSignal) => call<LogIndexEntry[]>('logs.index', {}, signal)
  beforeEach(() => {
    mkdirSync(join(dir, 'logs', 'QUADROTOR', '1'), { recursive: true })
    copyFileSync(FLIGHT, join(dir, 'logs', 'QUADROTOR', '1', 'a.bin'))
    writeFileSync(join(dir, 'logs', 'b.tlog'), telemetryLog())
    writeFileSync(join(dir, 'logs', 'small.tlog'), new Uint8Array(100))
    writeFileSync(join(dir, 'logs', 'bad.bin'), new Uint8Array(9000).fill(7))
    writeFileSync(join(dir, 'logs', 'a.kmz'), 'x')
  })
  it('lists each log once, the damaged ones as such, and reads them once', async () => {
    linkSync(join(dir, 'logs', 'b.tlog'), join(dir, 'logs', 'QUADROTOR', 'same.tlog'))
    progress.mockClear()
    const logs = await list()
    expect(logs).toHaveLength(3)
    expect(logs.filter((l) => l.damaged).map((l) => l.name)).toEqual(['bad.bin'])
    const flight = logs.find((l) => l.name === 'a.bin')!
    expect(flight).toMatchObject({ folder: join('QUADROTOR', '1'), vehicle: 'ArduCopter', damaged: false })
    if (flight.damaged) throw new Error()
    expect(flight.airTime).toBeGreaterThan(20)
    expect(flight.distance).toBeGreaterThan(150)
    expect(flight.mostAway).toBeGreaterThan(80)
    expect(flight.home!.lat).toBeCloseTo(-35.363, 2)
    expect(flight.modes).toContain('Auto')
    expect(flight.track.length).toBeGreaterThan(10)
    expect(progress.mock.calls.flatMap(([p]) => (p as LogIndexProgress).logs)).toHaveLength(3)
    // another start of the app: nothing is read again
    progress.mockClear()
    const again = new LogIndex(join(dir, 'logs'), join(dir, 'data', 'logindex.json'))
    expect(await again.list({ signal: new AbortController().signal, progress })).toEqual(logs)
    expect(progress).not.toHaveBeenCalled()
    writeFileSync(join(dir, 'logs', 'bad.bin'), readFileSync(FLIGHT))
    expect((await list()).find((l) => l.name === 'bad.bin')!.damaged).toBe(false)
  })
  it('keeps what it read when stopped, and lists no half of it as damaged', async () => {
    const stop = new AbortController()
    progress.mockImplementationOnce(() => stop.abort())
    await expect(list(stop.signal)).rejects.toThrow()
    const saved = JSON.parse(readFileSync(join(dir, 'data', 'logindex.json'), 'utf8')) as { logs: LogIndexEntry[] }
    expect(saved.logs).toHaveLength(1)
    expect(await list()).toHaveLength(3)
  })
  it('deletes a log with its other files, and nothing outside the folder', async () => {
    for (const n of ['b.rlog', 'b.tlog.kmz', 'bb.txt', 'b.bin']) writeFileSync(join(dir, 'logs', n), 'x')
    await list()
    expect(await call('logs.delete', { paths: [join(dir, 'logs', 'b.tlog')] })).toEqual({ deleted: 1, failed: [] })
    expect(['b.tlog', 'b.rlog', 'b.tlog.kmz', 'bb.txt', 'b.bin'].map((n) => existsSync(join(dir, 'logs', n)))).toEqual([false, false, false, true, true])
    await expect(call('logs.delete', { paths: [FLIGHT] })).rejects.toThrow('is not a log of the log folder')
    expect(existsSync(FLIGHT)).toBe(true)
  })
  it('lists and deletes in another folder, and forgets nothing of the log folder', async () => {
    const other = join(dir, 'other'), sub = join(other, 'day')
    mkdirSync(sub, { recursive: true })
    copyFileSync(FLIGHT, join(sub, 'x.bin'))
    const before = await list()
    progress.mockClear()
    expect(await call<LogIndexEntry[]>('logs.index', { folder: other })).toEqual([expect.objectContaining({ name: 'x.bin', folder: 'day', damaged: false })])
    expect((await call<LogIndexEntry[]>('logs.index', { folder: sub })).map((e) => e.folder)).toEqual([''])
    expect(progress).toHaveBeenCalledTimes(1)
    expect(await list()).toEqual(before)
    expect(progress).toHaveBeenCalledTimes(1)
    await expect(call('logs.delete', { paths: [join(sub, 'x.bin')] })).rejects.toThrow('is not a log of the log folder')
    await expect(call('logs.delete', { paths: [before[0]!.path], folder: other })).rejects.toThrow('is not a log of the folder')
    expect(await call('logs.delete', { paths: [join(sub, 'x.bin')], folder: other })).toEqual({ deleted: 1, failed: [] })
  })
})
