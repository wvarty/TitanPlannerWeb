import { arm, chooseMode, connect, expect, test } from './sitl.ts'
import type { Page } from '@playwright/test'
import { shot } from './app.ts'

test.setTimeout(300_000)
/** The map's readout, its own element: beside the longitude the two would read as one number. */
const readHeight = async (page: Page) => Number(/^(-?\d+(\.\d+)?) m above home$/.exec(await page.getByText(/m above home$/).last().innerText())?.[1] ?? NaN)

test('a copter is armed, takes off, is sent across the map, comes back and lands', async ({ page, sitl }) => {
  await connect(page, sitl)
  const where = page.getByRole('button', { name: /above home/ })
  await expect(where).toBeVisible({ timeout: 60_000 })
  await chooseMode(page, 'Guided')
  await arm(page)

  const map = page.getByRole('application', { name: 'Map' })
  const box = (await map.boundingBox())!
  await map.click({ button: 'right', position: { x: box.width * 0.6, y: box.height * 0.6 } })
  // a copter's, in Misc
  await page.getByRole('menuitem', { name: 'Misc', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Takeoff', exact: true }).click()
  await page.getByRole('textbox', { name: /Takeoff Alt/ }).fill('20')
  await page.getByRole('button', { name: 'Takeoff', exact: true }).click()
  await expect.poll(() => readHeight(page), { timeout: 90_000 }).toBeGreaterThan(18)
  await shot(page, 'sitl-copter-up')

  // Fly To Here at an altitude of its own: it climbs and goes there
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  const before = await where.textContent()
  await map.dblclick({ position: { x: box.width * 0.7, y: box.height * 0.35 } })
  const alt = page.getByRole('dialog', { name: 'Enter Guided Mode Alt' })
  if (await alt.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
    await alt.getByRole('textbox', { name: 'Altitude' }).fill('30')
    await alt.getByRole('button', { name: 'OK' }).click()
  }
  await expect(page.getByRole('img', { name: 'Guided target' })).toBeVisible({ timeout: 10_000 })
  await expect.poll(() => readHeight(page), { timeout: 60_000 }).toBeGreaterThan(28)
  expect(await where.textContent()).not.toBe(before)
  await shot(page, 'sitl-copter-guided')

  await chooseMode(page, 'RTL')
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible({ timeout: 180_000 })
  expect(Math.abs(await readHeight(page))).toBeLessThan(1.5)
})
