import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { go, resize, shot } from './app.ts'
import { connect, expect, test } from './sitl.ts'

const config = async (page: Page, name: string) => {
  await go(page, 'CONFIG')
  await page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}
const type = async (page: Page, name: string, value: string) => {
  const field = page.getByRole('spinbutton', { name, exact: true })
  await field.fill(value)
  await field.press('Enter')
}

test('a copter: tuned, fenced, and its files', async ({ page, sitl, started }) => {
  test.setTimeout(300_000)
  await connect(page, sitl)
  await resize(page, 1440, 900)

  await test.step('Extended Tuning waits for Write Params, with roll and pitch locked', async () => {
    await config(page, 'Extended Tuning')
    const write = page.getByRole('button', { name: 'Write Params', exact: true })
    await expect(write).toBeDisabled()
    await expect(page.getByRole('checkbox', { name: 'Lock pitch and roll' })).toBeChecked()
    await type(page, 'Rate roll P', '0.15')
    await expect(page.getByRole('spinbutton', { name: 'Rate pitch P', exact: true })).toHaveValue('0.15')
    await expect(page.getByRole('status').filter({ hasText: '2' })).toBeVisible()
    await shot(page, 'config-tuning')
    await write.click()
    await expect(write).toBeDisabled({ timeout: 20_000 })
    // Refresh asks the vehicle again
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled({ timeout: 60_000 })
    await expect(page.getByRole('spinbutton', { name: 'Rate pitch P', exact: true })).toHaveValue('0.15')
  })
  await test.step('a value more than doubled is asked about before anything is sent', async () => {
    await page.getByRole('checkbox', { name: 'Lock pitch and roll' }).click()
    await type(page, 'Rate yaw P', '0.9')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.getByText('ATC_RAT_YAW_P has more than doubled the last input. Are you sure?')).toBeVisible()
    await page.getByRole('button', { name: 'No', exact: true }).click()
    await expect(page.getByRole('spinbutton', { name: 'Rate yaw P', exact: true })).not.toHaveValue('0.9')
  })
  await test.step('GeoFence writes as it is changed, and reads what comes with the fence', async () => {
    await config(page, 'GeoFence')
    const on = page.getByRole('switch', { name: 'Use the fence' })
    if (!(await on.isChecked())) await on.click()
    const highest = page.getByRole('checkbox', { name: 'No higher than', exact: true })
    await expect(highest).toBeVisible({ timeout: 15_000 })
    if (!(await highest.isChecked())) await highest.click()
    await type(page, 'No higher than, limit', '90')
    await page.waitForTimeout(1500)
    await shot(page, 'config-fence')
    await on.click()
    await expect(on).not.toBeChecked()
    await config(page, 'Extended Tuning')
    await config(page, 'GeoFence')
    await expect(page.getByRole('spinbutton', { name: 'No higher than, limit' })).toHaveValue('90')
  })
  await test.step('MAVFtp: a folder, an upload, its name, its checksum, a download and deletion', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tgcs-ftp-'))
    try {
      const data = Buffer.alloc(40_000, 'titan')
      writeFileSync(join(dir, 'a.txt'), data)
      await started.app.evaluate(({ dialog }, to) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [to] }) }, dir)
      await config(page, 'MAVFtp')
      const row = (name: string) => page.getByRole('option', { name: new RegExp(`^${name}`) })
      const answer = async (text: string, action: string) => {
        await page.getByRole('dialog').getByRole('textbox').fill(text)
        await page.getByRole('dialog').getByRole('button', { name: action, exact: true }).click()
      }
      await expect(row('@SYS')).toBeVisible({ timeout: 20_000 })
      await page.getByRole('button', { name: 'New Folder', exact: true }).click()
      await answer('tgcs', 'Make')
      await row('tgcs').dblclick()
      await expect(page.getByText('Empty folder', { exact: true })).toBeVisible()
      await page.getByLabel('Files to upload').setInputFiles(join(dir, 'a.txt'))
      await expect(row('a.txt')).toContainText('40.0 kB', { timeout: 30_000 })
      expect(readFileSync(join(sitl.dir, 'tgcs/a.txt')).equals(data)).toBe(true)
      await page.getByRole('button', { name: 'Rename', exact: true }).click()
      await answer('b.txt', 'Rename')
      await expect(row('b.txt')).toBeVisible()
      await shot(page, 'config-ftp')
      await page.getByRole('button', { name: 'Checksum', exact: true }).click()
      await expect(page.getByText(/^b\.txt: 0x[0-9A-F]{8}$/)).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Download', exact: true }).click()
      await expect(page.getByText(/^Downloaded to /)).toBeVisible({ timeout: 30_000 })
      expect(readFileSync(join(dir, 'b.txt')).equals(data)).toBe(true)
      await page.getByRole('button', { name: 'Up a folder' }).click()
      await row('tgcs').click()
      await page.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(page.getByText("Delete the folder tgcs and everything in it from the vehicle? This can't be undone.")).toBeVisible()
      await page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(row('tgcs')).toHaveCount(0)
      expect(existsSync(join(sitl.dir, 'tgcs'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

test.describe('a plane with an OSD', () => {
  test.use({ vehicle: { vehicle: 'plane', speedup: 5, params: { OSD_TYPE: 2, OSD1_ENABLE: 1, Q_ENABLE: 1 } } })
  test('its screen is laid out, and Write sends it', async ({ page, sitl }) => {
    test.setTimeout(240_000)
    await connect(page, sitl)
    await resize(page, 1440, 900)
    await config(page, 'Onboard OSD')
    // its settings are the first tab, and each screen one after it
    await page.getByRole('tab', { name: 'Screen 1' }).click()
    const items = page.getByRole('listbox', { name: 'Screen 1 items' })
    await expect(items).toBeVisible()
    const altitude = items.getByRole('option').filter({ hasText: 'ALTITUDE' }).first(), place = altitude.getByRole('textbox')
    await altitude.locator('.osd-what').click()
    const view = page.getByRole('application')
    await view.focus()
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowUp')
    const moved = await place.inputValue()
    const write = page.getByRole('button', { name: /^Write/ }).first()
    await expect(write).toHaveText('Write2')
    // dragged: the picked item is on top, and altitude's digits start two columns right of its place
    await view.scrollIntoViewIfNeeded()
    const box = (await view.boundingBox())!, [x, y] = moved.split(', ').map(Number) as [number, number]
    const at = (cx: number, cy: number) => [box.x + ((cx + 0.5) * box.width) / 30, box.y + ((cy + 0.5) * box.height) / 16] as const
    await page.mouse.move(...at(x + 2, y))
    await page.mouse.down()
    await page.mouse.move(...at(x - 1, y + 2), { steps: 4 })
    await page.mouse.up()
    await expect(place).toHaveValue(`${x - 3}, ${y + 2}`)
    await shot(page, 'config-osd')
    await write.click()
    await expect(page.getByRole('button', { name: 'Discard Changes' })).toBeDisabled({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 90_000 })
    await expect(place).toHaveValue(`${x - 3}, ${y + 2}`)
    // live: a change goes by itself, and the vehicle has it when it is asked
    await page.getByRole('checkbox', { name: 'Write changes live' }).click()
    await view.focus()
    await page.keyboard.press('ArrowRight')
    await expect(place).toHaveValue(`${x - 2}, ${y + 2}`)
    await expect(page.getByRole('button', { name: 'Discard Changes' })).toBeDisabled({ timeout: 20_000 })
    await page.getByRole('checkbox', { name: 'Write changes live' }).click()
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 90_000 })
    await expect(place).toHaveValue(`${x - 2}, ${y + 2}`)
    await resize(page, 900, 700)
    await shot(page, 'config-osd-narrow')
    await resize(page, 1440, 900)
    await config(page, 'VTOL Tuning')
    await expect(page.getByRole('spinbutton', { name: 'Rate roll P', exact: true })).toBeVisible()
    await config(page, 'Basic Tuning')
    await shot(page, 'config-plane')
  })
})
