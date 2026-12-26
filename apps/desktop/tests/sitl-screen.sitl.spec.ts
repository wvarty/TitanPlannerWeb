import type { Page } from '@playwright/test'
import { sitlMissing } from '../../../packages/transports/test/sitl.ts'
import { expect, go, resize, shot, test } from './app.ts'

test.use({ query: '' })
const open = async (page: Page) => {
  await go(page, 'SITL')
  await expect(page.getByRole('main', { name: 'SITL' })).toBeVisible()
}

test('locations are kept, chosen and removed, and a swarm has its count and spacing', async ({ started: { page } }) => {
  await open(page)
  const screen = page.getByRole('main', { name: 'SITL' })
  const where = screen.locator('.sitl-where .pill')
  await expect(where).toHaveText('34.17442 -118.48099')
  await screen.getByRole('application').click({ position: { x: 200, y: 200 } })
  await expect(where).not.toHaveText('34.17442 -118.48099')
  const moved = (await where.textContent())!
  await expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
  await screen.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('textbox', { name: 'Enter a name for this location:' }).fill('Field')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('textbox', { name: 'Enter the heading (0-360):' }).fill('90')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const location = screen.getByRole('combobox', { name: 'Location' })
  await expect(location).toHaveText('Field')
  await expect(screen.getByRole('spinbutton', { name: 'Heading' })).toHaveValue('90')
  await location.click()
  await page.getByRole('option', { name: 'Apollo XI Field' }).click()
  await expect(where).toHaveText('34.17442 -118.48099')
  await location.click()
  await page.getByRole('option', { name: 'Field', exact: true }).click()
  await expect(where).toHaveText(moved)
  await screen.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(location).toHaveText('Apollo XI Field')
  await expect(screen.getByRole('spinbutton', { name: 'Count' })).toHaveValue('10')
  await expect(screen.getByRole('spinbutton', { name: 'Spacing' })).toHaveValue('10')
  await expect(screen.getByRole('checkbox', { name: 'Logging' })).toBeChecked()
  await shot(page, 'sitl-screen')
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await shot(page, 'sitl-screen-light')
  await resize(page, 1024, 700)
  await shot(page, 'sitl-screen-1024')
})

test('a tile starts its vehicle, which is connected and shown on FLY, and it can be stopped', async ({ started: { page } }) => {
  test.setTimeout(180_000)
  const missing = await sitlMissing('plane')
  test.skip(missing !== undefined, missing)
  await open(page)
  await page.getByRole('button', { name: 'Start Plane', exact: true }).click()
  await expect(page.getByRole('main', { name: 'FLY' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Connection: Fixed wing' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 120_000 })
  await shot(page, 'sitl-connected')
  await open(page)
  await expect(page.getByText(/is running$/)).toBeVisible()
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connection', exact: true })).toContainText('Not connected')
  // one that was stopped leaves nothing behind, and the next can be started
  await expect(page.getByText(/is running$|^The simulator ended$/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start Plane', exact: true })).toBeEnabled()
})
