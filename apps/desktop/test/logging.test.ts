import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppLog, appLogs, clearLogs, errorLogs } from '../src/main/logging.ts'

let dir: string
const left = () => readdirSync(dir).sort()
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tgcs-logs-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
function make(name: string, size: number, daysOld = 0) {
  writeFileSync(join(dir, name), Buffer.alloc(size))
  const t = Date.now() / 1000 - daysOld * 86400
  utimesSync(join(dir, name), t, t)
}

describe('clearLogs: TP DataCleanupTests.cs', () => {
  it('a log over the limit goes and one within it stays', () => {
    make('app-1.log', 1001)
    make('main-errors.log', 1000)
    clearLogs(dir, [appLogs, errorLogs], 1000)
    expect(left()).toEqual(['main-errors.log'])
  })
  it('the oldest go first', () => {
    make('app-5.log', 100)
    make('app-4.log', 400, 1)
    make('app-3.log', 400, 2)
    make('app-2.log', 400, 3)
    make('app-1.log', 10, 40) // small enough to fit, but older than one that went
    clearLogs(dir, [appLogs], 1000)
    expect(left()).toEqual(['app-3.log', 'app-4.log', 'app-5.log'])
  })
  it('a folder with none of it, or no folder, is no trouble', () => {
    clearLogs(dir, [appLogs], 0)
    clearLogs(join(dir, 'missing'), [appLogs], 0)
  })
  it('flight logs and settings are not the app\'s logs', () => {
    for (const other of ['2026-12-16 13-10-18.tlog', '00000012.BIN', 'settings.json', 'flight.log', 'profile.txt'])
      expect(appLogs.test(other) || errorLogs.test(other), other).toBe(false)
  })
})
describe('AppLog', () => {
  const files = () => left().map((f) => readFileSync(join(dir, f), 'utf8')).join('')
  it('keeps every line for the Console window, and writes warnings and errors, or all of it for a debug log', async () => {
    const log = new AppLog(dir)
    const heard: string[] = []
    log.onLine((l) => heard.push(l.text))
    log.write('link', 'info', 'quiet\n')
    expect(left()).toEqual([])
    log.write('window', 'error', 'loud')
    log.debug = true
    log.write('link', 'info', 'now this too')
    log.write('link', 'info', '\n')
    await log.close()
    expect(heard).toEqual(['quiet', 'loud', 'now this too'])
    expect(log.lines.map((l) => [l.source, l.level])).toEqual([['link', 'info'], ['window', 'error'], ['link', 'info']])
    expect(files()).toMatch(/window error: loud\n.*link info: now this too\n$/)
    expect(files()).not.toContain('quiet')
  })
  it('starts a new file every 10 MB and stays under 100 MB in all', async () => {
    for (let i = 0; i < 9; i++) make(`app-2000-${i}.log`, 10 * 1024 * 1024, 9 - i)
    const log = new AppLog(dir)
    for (let i = 0; i < 23; i++) log.write('main', 'error', 'x'.repeat(1024 * 1024))
    await log.close()
    await new Promise((done) => setTimeout(done, 100)) // the files before are closed on their own
    const size = left().reduce((n, f) => n + readFileSync(join(dir, f)).length, 0)
    expect(left().filter((f) => !f.startsWith('app-2000'))).toHaveLength(3)
    expect(size).toBeLessThanOrEqual(100 * 1024 * 1024)
    expect(left()).not.toContain('app-2000-0.log')
  })
})
