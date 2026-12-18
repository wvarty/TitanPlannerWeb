/** The app beside a flying day: connected for as long as TPN_LONG says, in minutes. The memory of each of its processes must come to rest, and nothing may fail. */
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { connect, expect, test } from './sitl.ts'

const minutes = Number(process.env['TPN_LONG'] ?? 0)
test.skip(!minutes, 'TPN_LONG=25 for twenty-five minutes')
test.use({ vehicle: { vehicle: 'copter', speedup: 1 }, args: ['--js-flags=--expose-gc'] })

test('memory stays flat, and nothing fails', async ({ page, sitl, started: { app } }) => {
  test.setTimeout((minutes + 5) * 60_000)
  const errors: string[] = []
  // without the internet every map tile that isn't kept answers 404, and the browser writes each down
  page.on('console', (m) => m.type() === 'error' && !m.location().url.startsWith('tile://') && errors.push(`${m.text()} ${m.location().url}`))
  await connect(page, sitl)
  // MB each process has for itself, after a collection in the page and its workers: those do so little that they leave their garbage for a long time
  const cdp = await page.context().newCDPSession(page)
  const measure = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    for (const w of page.workers()) await w.evaluate(() => { (globalThis as unknown as { gc(): void }).gc() }).catch(() => undefined) // one may just have ended
    await page.waitForTimeout(1000)
    const { usedSize } = await cdp.send('Runtime.getHeapUsage')
    const all = await app.evaluate(({ app: a }) => a.getAppMetrics().map((m) => ({ name: m.name ?? m.type, mb: Math.round(m.memory.workingSetSize / 1024) })))
    return { heap: Math.round(usedSize / 1e5) / 10, ...Object.fromEntries(all.map((p) => [p.name, p.mb])) } as Record<string, number>
  }
  const file = join(import.meta.dirname, '..', 'test-results', 'longrun.txt')
  await mkdir(join(file, '..'), { recursive: true })
  const samples: Record<string, number>[] = []
  const screens = ['PLAN', 'CONFIG', 'SETUP', 'FLY', 'FLY']
  for (let i = 0; i < minutes; i++) {
    await page.getByRole('button', { name: screens[i % screens.length]!, exact: true }).click()
    await page.waitForTimeout(55_000)
    await page.getByRole('button', { name: 'FLY', exact: true }).click()
    await page.waitForTimeout(5000)
    samples.push(await measure())
    await appendFile(file, `${i + 1} ${JSON.stringify(samples.at(-1))}\n`)
  }
  expect(errors).toEqual([])
  await expect(page.getByRole('button', { name: /^Flight mode: (?!unknown)/ })).toBeVisible()
  // the first minutes fill caches; after them, the last third against the middle one
  const mean = (from: number, to: number, name: string) => samples.slice(from, to).reduce((sum, s) => sum + (s[name] ?? 0), 0) / (to - from)
  const third = Math.floor(minutes / 3)
  for (const name of Object.keys(samples.at(-1)!)) {
    const [before, after] = [mean(third, 2 * third, name), mean(2 * third, minutes, name)]
    expect.soft(after, `${name}: ${before.toFixed(0)} MB, then ${after.toFixed(0)} MB`).toBeLessThan(before * 1.1 + 5)
  }
})
