/** The real app, its real link process and ArduPilot's own simulator: what the interface does is checked on the vehicle. */
import { startSitl, sitlMissing, type Sitl, type SitlOptions } from '../../../packages/transports/test/sitl.ts'
import type { Page } from '@playwright/test'
import { expect, test as base } from './app.ts'

export const test = base.extend<{ vehicle: SitlOptions; sitl: Sitl; page: Page }>({
  vehicle: [{ vehicle: 'copter', speedup: 5 }, { option: true }],
  query: '',
  sitl: async ({ vehicle }, use) => {
    const missing = await sitlMissing(vehicle.vehicle)
    test.skip(missing !== undefined, missing)
    const sitl = await startSitl(vehicle)
    await use(sitl)
    await sitl.stop()
  },
  page: async ({ started }, use) => { await use(started.page) },
})
export { expect }

/** Connects through the connection panel, as a person does, and waits for the parameters. */
export async function connect(page: Page, { port }: Sitl): Promise<void> {
  await page.getByRole('button', { name: 'Connection', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Connection' })
  await panel.getByRole('textbox', { name: 'TCP host and port' }).fill(`127.0.0.1:${port}`)
  await panel.getByRole('button', { name: 'Connect by TCP', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Flight mode: (?!unknown)/ })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 120_000 })
  if (await panel.isVisible()) await page.getByRole('button', { name: /^Connection: / }).click()
}
export async function chooseMode(page: Page, mode: string): Promise<void> {
  await page.getByRole('button', { name: /^Flight mode:/ }).click()
  await page.getByRole('combobox', { name: 'Search modes' }).fill(mode)
  await page.getByRole('option', { name: new RegExp(`^${mode}`) }).first().click()
  await expect(page.getByRole('button', { name: `Flight mode: ${mode}` })).toBeVisible({ timeout: 15_000 })
}
/** Arms by the button once the vehicle is ready; a refusal before then is closed and tried again. */
export async function arm(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole('button', { name: 'Disarmed', exact: true }).click()
    await page.getByRole('button', { name: 'Arm', exact: true }).click()
    const armed = page.getByRole('button', { name: 'Armed', exact: true })
    const refused = page.getByRole('heading', { name: 'Arm failed' })
    await expect(armed.or(refused)).toBeVisible({ timeout: 8000 })
    if (await refused.isVisible()) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(1500)
      throw new Error('Refused to arm')
    }
  }).toPass({ timeout: 90_000 })
}
