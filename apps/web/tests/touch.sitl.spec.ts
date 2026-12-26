/** ArduPilot flown on a phone's screen with a finger alone: armed, taken off, sent to a point, brought home, and disarmed. */
import { sitlMissing, startSitl } from '../../../packages/transports/test/sitl.ts'
import { addWebSocket, bridge, expect, shot, test } from './app.ts'
import { hold, slide } from './touch.ts'

test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true })
test('a flight with touch alone', async ({ app: { page, errors } }) => {
  const missing = await sitlMissing('copter')
  test.skip(missing !== undefined, missing)
  test.setTimeout(300_000)
  const sitl = await startSitl({ vehicle: 'copter', speedup: 3 }), b = await bridge(sitl)
  await page.addLocatorHandler(page.getByRole('dialog', { name: /^New Firmware/ }), (d) => d.getByRole('button', { name: 'OK' }).tap())
  const state = page.locator('[data-part="vehicle-state"]'), value = (name: string) => page.locator('.tvalues > div').filter({ hasText: name }).locator('b')
  const number = async (name: string) => Number(await value(name).textContent())
  try {
    await page.getByRole('button', { name: 'Not connected' }).tap()
    await addWebSocket(page, b.url)
    await page.getByRole('button', { name: 'Connect by WebSocket' }).tap()
    await expect(state).toBeVisible({ timeout: 90_000 })
    await page.getByRole('button', { name: 'FLY', exact: true }).tap()
    await shot(page, 'touch-flight-connected')

    await state.tap()
    await page.getByRole('button', { name: /^All \d+ Modes/ }).tap()
    await page.getByRole('button', { name: 'Guided', exact: true }).tap()
    await slide(page, 'Slide to Guided')
    await expect(state).toContainText('Guided')
    // the vehicle refuses until its position is known, and says why; then it is tried again, never forced
    const arm = page.getByRole('button', { name: 'Arm', exact: true }), refused = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'Arm failed' })
    await expect(async () => {
      if (await refused.isVisible()) await refused.getByRole('button', { name: 'Cancel' }).tap()
      if (!(await page.getByRole('button', { name: 'Slide to arm' }).isVisible())) await arm.tap()
      await slide(page, 'Slide to arm')
      await expect(state).toContainText('Armed', { timeout: 4000 })
    }).toPass({ timeout: 120_000 })

    const map = page.getByRole('application', { name: 'Map' })
    const at = async (x: number, y: number) => { const m = (await map.boundingBox())!; await hold(page, m.x + m.width * x, m.y + m.height * y) }
    await at(0.5, 0.35)
    await page.getByRole('group', { name: 'Commands for this point' }).getByRole('button', { name: 'More' }).tap()
    await page.getByRole('menuitem', { name: 'Misc' }).tap()
    await page.getByRole('menuitem', { name: 'Takeoff' }).tap()
    await page.getByLabel('Enter Takeoff Alt (m)').fill('20')
    await page.getByRole('button', { name: 'Takeoff', exact: true }).tap()
    await expect.poll(() => number('Altitude'), { timeout: 60_000 }).toBeGreaterThan(18)

    await at(0.62, 0.3)
    await page.getByRole('group', { name: 'Commands for this point' }).getByRole('button', { name: 'Go here' }).tap()
    await shot(page, 'touch-flight-going')
    // it starts where it flies
    await expect(page.locator('.tgoing .tnum')).toHaveText(/^(19|20|21) /)
    await slide(page, 'Slide to go here')
    await expect.poll(() => number('To Home'), { timeout: 60_000 }).toBeGreaterThan(5)
    await shot(page, 'touch-flight-there')

    await page.getByRole('button', { name: 'RTL', exact: true }).tap()
    await slide(page, 'Slide to RTL')
    await expect(state).toContainText('RTL')
    await expect(state).toContainText('Disarmed', { timeout: 120_000 })
    expect(await number('To Home')).toBeLessThan(3)
    expect(errors).toEqual([])
  } finally {
    await shot(page, 'touch-flight-end')
    b.stop()
    await sitl.stop()
  }
})
