import type { Started } from './app.ts'
import { expect, test } from './app.ts'

/** Five minutes of a flying made-up vehicle: with every plugin TP runs, and with none, to tell theirs from the rest. TPN_LONG=1 runs it. */
test.use({ query: 'fake=1' })
async function minutes({ app, page }: Started): Promise<number[]> {
  await page.getByRole('button', { name: 'FLY' }).first().waitFor()
  // the renderer's own memory, which its workers are part of
  const mb = async () => Math.round((await app.evaluate(({ app: a }) => a.getAppMetrics().filter((m) => m.type === 'Tab').reduce((s, m) => s + m.memory.workingSetSize, 0))) / 1024)
  const samples: number[] = []
  for (let minute = 0; minute <= 5; minute++) {
    if (minute) await page.waitForTimeout(60_000)
    samples.push(await mb())
  }
  return samples
}
let none: number[] = []
test.describe.configure({ mode: 'serial' })
test.describe('with none', () => {
  test.use({ settings: { DisabledPlugins: 'watch-button;generator;hud-items;leds;mass;positions;shortcuts;fix-mission' } })
  test('the window without plugins', async ({ started }) => {
    test.skip(!process.env['TPN_LONG'], 'takes six minutes: TPN_LONG=1')
    test.setTimeout(8 * 60_000)
    none = await minutes(started)
    console.log(`without plugins, MB each minute: ${none.join(', ')}`)
  })
})
test('the plugins do not make the window grow', async ({ started }) => {
  test.skip(!process.env['TPN_LONG'], 'takes six minutes: TPN_LONG=1')
  test.setTimeout(8 * 60_000)
  const all = await minutes(started)
  console.log(`with plugins, MB each minute: ${all.join(', ')}`)
  // after the first two minutes, in which the map and the 3D view fill up
  const growth = (s: number[]) => s.at(-1)! - Math.min(...s.slice(2))
  expect(growth(all)).toBeLessThan(growth(none) + 15)
})
