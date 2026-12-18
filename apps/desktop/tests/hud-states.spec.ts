/** What the HUD draws when something is wrong, and in its three shapes, in both themes. The marks' places: packages/ui/src/fly/hud/hud.test.ts. */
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
    test('each state, each shape, both themes', async ({ started: { page } }) => {
      const hud = page.locator('.hud').first()
      await expect(hud.locator('canvas, svg').first()).toBeVisible()
      for (const theme of ['dark', 'light']) {
        await page.evaluate((t) => { document.documentElement.dataset['theme'] = t }, theme)
        for (const [name, state] of Object.entries(states)) {
          await be(page, state)
          await hud.screenshot({ path: `${PICTURE}/${craft}-${theme}-${name}.png` })
        }
      }
      await be(page, states.failsafe)
      for (const shape of ['4:3', '16:9', 'Freeform']) {
        await hud.click({ button: 'right', position: { x: 200, y: 200 } })
        await page.getByRole('menuitem', { name: 'Aspect Ratio' }).hover()
        await page.getByRole('menuitemradio', { name: shape }).or(page.getByRole('menuitemcheckbox', { name: shape })).or(page.getByRole('menuitem', { name: shape })).first().click()
        await page.waitForTimeout(400)
        const box = (await hud.boundingBox())!
        if (shape !== 'Freeform') expect(box.width / box.height).toBeCloseTo(shape === '4:3' ? 4 / 3 : 16 / 9, 1)
        await hud.screenshot({ path: `${PICTURE}/${craft}-shape-${shape.replace(':', 'x')}.png` })
      }
    })
  })
}
