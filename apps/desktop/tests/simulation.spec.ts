import { cp, mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, go, shot, test } from './app.ts'

const open = (page: Page) => go(page, 'SITL')
const map = (page: Page) => page.getByRole('application', { name: 'Home location' })
const tile = (page: Page, name: string) => page.getByRole('button', { name: `Start ${name}`, exact: true })

test.describe('one that will not start', () => {
  // Node in its place: it does not know a simulator's arguments, says so and ends
  test.use({ query: '', env: { TPN_SITL_DIR: process.execPath } })
  test('what it printed is in the map’s place, with the rest off, until it is closed', async ({ started: { page } }) => {
    await open(page)
    await expect(map(page)).toBeVisible()
    await tile(page, 'Multirotor').click()
    await expect(page.getByRole('alertdialog', { name: 'Error' })).toContainText('SITL did not start')
    await page.getByRole('alertdialog', { name: 'Error' }).getByRole('button', { name: 'OK' }).click()
    const text = page.getByRole('log', { name: 'Simulator output' })
    await expect(text).toContainText('bad option')
    await expect(text).toContainText('Exited, code 9')
    await expect(map(page)).toBeHidden()
    await expect(tile(page, 'Multirotor')).toBeDisabled()
    await expect(page.getByRole('spinbutton', { name: 'Simulation speed' })).toBeDisabled()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(map(page)).toBeVisible()
    await expect(text).toHaveCount(0)
    await expect(tile(page, 'Multirotor')).toBeEnabled()
  })
})

// a folder that simulators were downloaded to: Documents/TitanPlanner/sitl
const downloads = process.env['TPN_SITL_DOWNLOADS']
test.describe('a swarm of simulators', () => {
  test.skip(!downloads, 'TPN_SITL_DOWNLOADS names no folder of downloaded simulators')
  test.use({ query: '', settings: { sitl_download_version: '3', loadwpsonconnect: 'False' } })
  test('each has a tab with what it prints, and Stop brings the map back', async ({ started: { page, userData } }) => {
    test.setTimeout(120_000)
    const to = join(userData, 'TitanPlanner', 'sitl')
    await mkdir(to, { recursive: true })
    for (const f of await readdir(downloads!)) if (/^ArduCopter|\.dll$/.test(f)) await cp(join(downloads!, f), join(to, f))
    await open(page)
    const count = page.getByRole('spinbutton', { name: 'Count' })
    await count.fill('2')
    await count.press('Enter')
    await page.getByRole('button', { name: 'Copters, a link each' }).click()
    await expect(page.getByRole('main', { name: 'FLY' })).toBeVisible({ timeout: 60_000 })
    await open(page)
    const first = page.getByRole('log', { name: 'Vehicle 1' }), second = page.getByRole('log', { name: 'Vehicle 2' })
    await expect(first).toContainText('SERIAL0 on TCP port')
    await expect(first).toContainText('-s1')
    await expect(map(page)).toBeHidden()
    await shot(page, 'simulation-terminals')
    await page.getByRole('tab', { name: 'Vehicle 2' }).click()
    await expect(second).toContainText('SERIAL0 on TCP port')
    await expect(first).toHaveCount(0)
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(map(page)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('tab')).toHaveCount(0)
    await expect(page.locator('.vcard')).toHaveCount(0)
  })
})
