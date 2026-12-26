import type { Page } from '@playwright/test'
import { expect, go, resize, shot, SMOKE, test } from './app.ts'

const open = async (page: Page) => {
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('dialog', { name: 'Search everything' })
  await expect(box.getByRole('combobox', { name: 'Search everything' })).toBeFocused()
  return box
}
test.describe('with a vehicle', () => {
test.use({ query: 'fake=1' })
test('Search finds pages, parameters, modes and tools, and opens them by the keyboard', async ({ started: { page } }) => {
  const box = await open(page)
  await page.keyboard.type('rtl')
  await expect(box.getByRole('group', { name: 'Do' }).getByRole('option').first()).toContainText('Set mode RTL')
  await expect(box.getByRole('group', { name: 'Parameters' }).getByRole('option').first()).toContainText('RTL')
  expect((await box.getByRole('listbox').boundingBox())!.height).toBeGreaterThan(400)
    await shot(page, 'search')
  // nothing is sent by looking: only Enter runs the one that is chosen
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)

  await open(page)
  await page.keyboard.type('telemetry rates')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Titan GCS Settings', level: 1 })).toBeVisible()

  await open(page)
  await page.keyboard.type('ekf status')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'EKF Status' })).toBeVisible()
  await page.keyboard.press('Escape')
})
test('a parameter is changed right in Search, by Enter and not by typing', SMOKE, async ({ started: { page } }) => {
  const box = await open(page)
  await page.keyboard.type('rtl_alt')
  const first = box.getByRole('group', { name: 'Parameters' }).getByRole('option').first()
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  const field = box.getByRole('textbox', { name: /^New value of RTL_ALT/ })
  await expect(field).toBeFocused()
  await field.fill('37')
  await expect(first).not.toContainText('37')
  await page.keyboard.press('Enter')
  await expect(first).toContainText('37')
  await expect(page.getByText('Parameter written')).toBeVisible()
})
})
test('HELP has the guides and the console, and Search the licenses', async ({ started: { page } }) => {
  await go(page, 'HELP')
  const help = page.getByRole('main', { name: 'HELP' })
  await expect(help.getByRole('heading', { name: 'Help' })).toBeVisible()
  // the guides, with what helps when something is wrong under them, and the keys
  await expect(help.locator('[data-part="card"]')).toHaveCount(2)
  await expect(help.getByRole('list', { name: 'Keyboard Shortcuts' }).getByRole('listitem').first()).toBeVisible()
  // the first guide is beside the list, and another takes its place when it is chosen
  await expect(help.getByRole('group', { name: 'ArduPilot documentation' })).toBeVisible()
  await help.getByRole('button', { name: /^Plane/ }).click()
  await expect(help.getByRole('group', { name: 'Plane', exact: true })).toBeVisible()
  await expect(help.getByRole('button', { name: /^Mission Planner guide|^Titan Planner guide/ })).toHaveCount(0)
  await expect(help.getByText('Something wrong?')).toBeVisible()
  await expect(help.getByRole('button', { name: 'Open Log Folder' })).toBeVisible()
  // updates are in CONFIG, and the keys in Search
  await expect(help.getByRole('button', { name: 'Check for Updates' })).toHaveCount(0)
  await shot(page, 'help')
  await help.getByRole('button', { name: 'Show Console' }).click()
  const log = page.getByRole('log', { name: 'Console' })
  await page.evaluate(() => { console.info('written by the test') })
  await expect(log.getByText(/written by the test/)).toBeVisible()
  await page.keyboard.press('Escape')
  await open(page)
  await page.keyboard.type('open source licenses')
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Find a package' }).fill('maplibre-gl')
  await page.getByRole('button', { name: /^maplibre-gl/ }).first().click()
  await expect(page.getByText(/Redistribution and use/).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await resize(page, 1024, 700)
  await shot(page, 'help-light-1024')
})
