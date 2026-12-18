import { startSitl } from '../../../packages/transports/test/sitl.ts'
import { arm, chooseMode, connect, expect, test } from './sitl.ts'
import { shot } from './app.ts'

test.setTimeout(300_000)

test('two vehicles on two links: each command goes to the one chosen, and a lost one does not take the other with it', async ({ page, sitl }) => {
  const plane = await startSitl({ vehicle: 'plane', speedup: 5, params: { SYSID_THISMAV: 2, MAV_SYSID: 2 } })
  try {
    await connect(page, sitl)
    await page.getByRole('button', { name: /^Connection: / }).click()
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await panel.getByRole('button', { name: 'TCP', exact: true }).click()
    await panel.getByRole('textbox', { name: 'TCP host and port' }).fill(`127.0.0.1:${plane.port}`)
    await panel.getByRole('button', { name: 'Connect by TCP', exact: true }).click()
    await expect(page.locator('.chip.conn')).toContainText('of 2', { timeout: 60_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 120_000 })
    await shot(page, 'sitl-two-vehicles')

    // the plane is chosen, and only the plane changes
    await panel.getByRole('region', { name: 'Fixed wing' }).getByRole('button', { name: 'Switch To' }).click()
    await expect(page.getByRole('button', { name: 'Connection: Fixed wing' })).toBeVisible()
    await chooseMode(page, 'FBWA')
    await panel.getByRole('region', { name: 'Quadrotor' }).getByRole('button', { name: 'Switch To' }).click()
    await expect(page.getByRole('button', { name: 'Connection: Quadrotor' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Flight mode: (?!FBWA)/ })).toBeVisible()
    await chooseMode(page, 'Loiter')
    await arm(page)

    await plane.stop()
    // the copter still answers
    await chooseMode(page, 'Stabilize')
    await expect(page.getByRole('img', { name: /^Head-up display: armed/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Armed', exact: true })).toBeVisible()
    await shot(page, 'sitl-one-lost')
  } finally {
    await plane.stop()
  }
})
