/** The first start's offer, taken: a simulated plane in Auto with its mission, armed by the button that is pointed at. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, shot, test } from './app.ts'

test.skip(!existsSync(join(import.meta.dirname, '../resources/sitl', `${process.platform}-${process.arch}`)), 'no simulator comes with the app for this computer')
test.setTimeout(240_000)
test.use({ query: 'welcome=1' })
test('the welcome starts a plane that takes off when it is armed', async ({ started: { page } }) => {
  await expect(page.getByRole('heading', { name: 'Welcome to TitanGCS' })).toBeVisible()
  await shot(page, 'demo-welcome')
  await page.getByRole('button', { name: 'Try It Out' }).click()
  const hint = page.locator('.coach')
  await expect(hint).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('button', { name: 'Flight mode: Auto' })).toBeVisible()
  await expect(hint).toContainText('Click here to arm and takeoff', { timeout: 90_000 })
  await shot(page, 'demo-hint')
  await page.getByRole('button', { name: 'Disarmed', exact: true }).click()
  await page.getByRole('button', { name: 'Arm', exact: true }).click()
  // at once: it isn't pointed at before it can be
  await expect(page.getByRole('button', { name: 'Armed', exact: true })).toBeVisible({ timeout: 8000 })
  await expect(hint).toHaveCount(0)
  const height = async () => Number(/^(-?\d+(\.\d+)?) m above home$/.exec(await page.getByText(/m above home$/).last().innerText())?.[1] ?? NaN)
  await expect.poll(height, { timeout: 60_000 }).toBeGreaterThan(40)
  await expect.poll(async () => Number(await page.getByRole('progressbar', { name: 'Mission progress' }).getAttribute('aria-valuenow')), { timeout: 60_000 }).toBeGreaterThan(500)
  await shot(page, 'demo-flying')
  // the simulated transmitter tells of its link, as at a start from the SITL screen
  await page.getByRole('tab', { name: 'Status', exact: true }).click()
  await page.getByLabel('Search the status values').fill('mlrs_')
  await expect(page.getByRole('listitem').filter({ hasText: 'mlrs_mode' })).toContainText('200HzF', { timeout: 10_000 })
  await expect(page.getByRole('listitem').filter({ hasText: 'mlrs_rssi_up1' })).toContainText(/-\d+/)
  await shot(page, 'demo-link')
})
