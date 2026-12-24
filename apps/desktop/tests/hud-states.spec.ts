/** What the HUD draws when something is wrong, in each of its three styles, and in its three shapes and text sizes. */
import type { Page } from '@playwright/test'
import { expect, test } from './app.ts'

const PICTURE = 'test-results/screens/hud'
const be = async (page: Page, state: object) => {
  await page.evaluate((s) => { (globalThis as { fakeState?: object }).fakeState = s }, state)
  await page.waitForTimeout(900)
}
const states = {
  failsafe: { failsafe: true, messageHigh: 'Battery 1 low voltage failsafe', messageHighSeverity: 2, battery_remaining: 8, battery_voltage: 18.4, ekfstatus: 0.9, vibex: 72, gpsstatus: 1 },
  slow: { lowairspeed: true, lowgroundspeed: true, accel_air: -4, AOA: 21, SSA: -6, crit_AOA: 20, targetairspeed: 24, targetalt: 140 },
  disarmed: { armed: false, prearmstatus: false, safetyactive: true, messageHigh: 'PreArm: Compass not calibrated', messageHighSeverity: 2 },
  ready: { armed: false, prearmstatus: true },
  two: { battery_voltage2: 24.1, current2: 3.2, battery_remaining2: 77, ekfstatus: 0.6, vibey: 40 },
}
for (const [craft, query] of [['quad', 'fake=1'], ['plane', 'fake=3']] as const) {
  test.describe(craft, () => {
    test.use({ query })
    test('each state, style, shape and text size', async ({ started: { page } }) => {
      // some sixty pictures
      test.setTimeout(360_000)
      const hud = page.locator('.hud').first()
      await expect(hud.locator('canvas, svg').first()).toBeVisible()
      const choose = async (list: string, name: string) => {
        await hud.click({ button: 'right', position: { x: 200, y: 200 } })
        await page.getByRole('menuitem', { name: list }).hover()
        await page.getByRole('menuitemcheckbox', { name, exact: true }).or(page.getByRole('menuitem', { name, exact: true })).first().click()
        // a ticked entry leaves its menu open, which would be in the picture
        for (let i = 0; i < 3 && await page.getByRole('menu').count(); i++) await page.keyboard.press('Escape')
        await expect(page.getByRole('menu')).toHaveCount(0)
        await page.waitForTimeout(400)
      }
      const take = (name: string) => hud.screenshot({ path: `${PICTURE}/${craft}-${name}.png` })
      for (const style of ['Titan', 'Snipes', 'Legacy']) {
        if (style !== 'Titan') await choose('HUD Style', style)
        for (const [name, state] of Object.entries(states)) {
          await be(page, state)
          await take(`${style}-${name}`)
        }
      }
      // only Titan's has text sizes
      await hud.click({ button: 'right', position: { x: 200, y: 200 } })
      await expect(page.getByRole('menuitem', { name: 'HUD Style' })).toBeVisible()
      await expect(page.getByRole('menuitem', { name: 'Font Size' })).toHaveCount(0)
      await page.keyboard.press('Escape')
      await choose('HUD Style', 'Titan')
      for (const size of ['Small', 'Medium', 'Large']) {
        await choose('Font Size', size)
        await take(`text-${size}`)
      }
      await be(page, states.failsafe)
      for (const shape of ['4:3', '16:9', 'Freeform']) {
        await choose('Aspect Ratio', shape)
        const box = (await hud.boundingBox())!
        if (shape !== 'Freeform') expect(box.width / box.height).toBeCloseTo(shape === '4:3' ? 4 / 3 : 16 / 9, 1)
        await take(`shape-${shape.replace(':', 'x')}`)
      }
    })
  })
}
