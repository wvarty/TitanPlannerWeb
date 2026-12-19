import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { shot } from './app.ts'
import { connect, expect, test } from './sitl.ts'

/** The next file the app asks for, as the system's own window would answer. */
const answerDialogs = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] })
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: file })
}, path)
async function openList(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'CONFIG', exact: true }).click()
  await page.getByRole('button', { name: 'Full Parameter List' }).click()
  const list = page.locator('.param-list:not(.embedded)')
  await expect(list.getByRole('grid', { name: 'Parameters' })).toBeVisible()
  return list
}
async function find(page: Page, list: Locator, name: string): Promise<Locator> {
  await list.getByRole('combobox', { name: 'Search parameters' }).fill(name)
  await page.keyboard.press('Escape')
  const row = list.getByRole('row').filter({ has: page.getByText(name, { exact: true }) })
  await expect(row).toBeVisible()
  return row
}
async function setValue(page: Page, list: Locator, name: string, value: string): Promise<Locator> {
  const row = await find(page, list, name)
  await row.getByText(name, { exact: true }).click()
  await page.keyboard.press('F2')
  await row.getByRole('textbox', { name }).fill(value)
  await page.keyboard.press('Enter')
  await expect(row.getByRole('button', { name: `${name} value` })).toContainText(value)
  return row
}
const refresh = async (page: Page, list: Locator) => {
  await list.getByRole('button', { name: 'Refresh' }).click()
  // beside the one of an earlier read, which may still be there
  await expect(page.getByText(/^[\d,]+ parameters received$/).last()).toBeVisible({ timeout: 90_000 })
}

test('a parameter is changed in the table, written, and read back from the vehicle', async ({ page, sitl }) => {
  test.setTimeout(240_000)
  await connect(page, sitl)
  const list = await openList(page)
  const write = list.getByRole('button', { name: /^Write Params/ })
  await expect(write).toBeDisabled()
  const row = await setValue(page, list, 'WP_RADIUS_M', '3.5').catch(() => setValue(page, list, 'WPNAV_RADIUS', '350'))
  const name = (await row.locator('.id').textContent())!
  const value = name === 'WP_RADIUS_M' ? '3.5' : '350'
  await expect(write).toHaveText('Write Params1')
  await write.click()
  await expect(write).toBeDisabled({ timeout: 20_000 })
  await expect(write).toHaveText('Write Params')
  await expect(page.getByText(`${name} = ${value}`)).toBeVisible()
  await refresh(page, list)
  await expect(row.getByRole('button', { name: `${name} value ${value}` })).toBeVisible()
  await expect(row.locator('s')).toHaveCount(0)

  // Commit: ArduPilot turns it down, as it has stored them already. A restart shows that it has.
  await page.keyboard.press('ControlOrMeta+y')
  const told = page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'it stores each parameter as it is written' })
  await expect(told).toBeVisible({ timeout: 10_000 })
  await told.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('button', { name: 'FLY', exact: true }).click()
  await page.getByRole('tab', { name: 'Actions', exact: true }).click()
  await page.getByRole('tabpanel', { name: 'Actions' }).getByRole('button', { name: 'Reboot', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Reboot' }).getByRole('button', { name: 'Reboot' }).click()
  await page.waitForTimeout(4000)
  await page.getByRole('button', { name: /^Connection: / }).click()
  await page.getByRole('button', { name: /^(Disconnect|Dismiss)$/ }).first().click()
  await page.getByRole('button', { name: 'Connection', exact: true }).click()
  await connect(page, sitl)
  await expect((await find(page, await openList(page), name)).getByRole('button', { name: `${name} value ${value}` })).toBeVisible()
})

test('files: saved, compared, loaded with their three questions, and written', async ({ page, sitl, started }) => {
  test.setTimeout(300_000)
  await connect(page, sitl)
  const list = await openList(page)
  const saved = join(started.userData, 'saved.param')
  await answerDialogs(started.app, saved)
  await list.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Parameters saved')).toBeVisible()
  const lines = (await readFile(saved, 'utf8')).trim().split('\r\n')
  expect(lines.length).toBeGreaterThan(900)
  const has = new Map(lines.map((l) => l.split(',') as [string, string]))

  // nothing differs from what was just saved
  await list.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.getByText('Nothing differs')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()

  const file = join(started.userData, 'other.param')
  await writeFile(file, [...has, ['BATT_CAPACITY', '4100'], ['BATT_LOW_VOLT', '14.2']].map(([n, v]) => `${n},${v}`).join('\n'))
  await answerDialogs(started.app, file)
  await list.getByRole('button', { name: 'Compare', exact: true }).click()
  const compare = page.getByRole('dialog', { name: 'Compare Parameters' })
  await expect(compare.getByText('2 ticked')).toBeVisible()
  await compare.getByRole('checkbox', { name: 'Use BATT_LOW_VOLT' }).click()
  await compare.getByRole('button', { name: 'Continue' }).click()
  const write = list.getByRole('button', { name: /^Write Params/ })
  await expect(write).toHaveText('Write Params1')

  // a plain change, the level trim, a value out of range, an enable that is hidden until it is set, and no parameter at all
  await writeFile(file, 'BATT_LOW_MAH,500\nAHRS_TRIM_X,0.05\nBATT_LOW_TIMER,500\nATC_RAT_RLL_P,0.6\nOSD2_ENABLE,1\nNOT_A_PARAM,3\n')
  await list.getByRole('button', { name: 'Load', exact: true }).click()
  const report = page.getByRole('dialog', { name: 'Load' })
  await expect(report.getByText('1 change from other.param is ready to write.')).toBeVisible()
  await expect(report.getByRole('heading', { name: 'Calibration (1)' })).toBeVisible()
  await expect(report.getByRole('heading', { name: 'Out of range (2)' })).toBeVisible()
  await expect(report.getByRole('heading', { name: /^Not on the vehicle/ })).toBeVisible()
  await report.getByRole('button', { name: 'OK' }).click()
  await write.click()
  const done = page.getByRole('dialog', { name: 'Write Params' })
  await expect(done.getByRole('table', { name: 'Not on the vehicle' })).toContainText('NOT_A_PARAM', { timeout: 60_000 })
  // an INT8 can't be 500, and the vehicle's own number for it is said
  await expect(done.getByRole('table', { name: 'The vehicle made it another value' })).toContainText('BATT_LOW_TIMER')
  await shot(page, 'params-written')
  await done.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 90_000 })
  await expect(page.getByText(/^[\d,]+ parameters received$/)).toHaveCount(0, { timeout: 30_000 })
  await refresh(page, list)
  for (const [name, value] of [['BATT_CAPACITY', '4100'], ['BATT_LOW_MAH', '500'], ['ATC_RAT_RLL_P', '0.6']] as const)
    await expect((await find(page, list, name)).getByRole('button', { name: `${name} value ${value}` })).toBeVisible()
  // left alone: unticked, and calibration
  for (const name of ['BATT_LOW_VOLT', 'AHRS_TRIM_X'])
    await expect((await find(page, list, name)).getByRole('button', { name: `${name} value ${has.get(name)}` })).toBeVisible()
})

test('Reset puts every parameter back to its default, and only after its question', async ({ page, sitl }) => {
  test.setTimeout(300_000)
  await connect(page, sitl)
  let list = await openList(page)
  await setValue(page, list, 'BATT_CAPACITY', '4200')
  await list.getByRole('button', { name: /^Write Params/ }).click()
  await expect(page.getByText('BATT_CAPACITY = 4200')).toBeVisible({ timeout: 20_000 })
  await list.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await list.getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click()
  await expect(page.getByText(/Your board is now rebooting/)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'OK' }).click()
  await page.waitForTimeout(4000)
  await connect(page, sitl)
  list = await openList(page)
  await expect((await find(page, list, 'BATT_CAPACITY')).getByRole('button', { name: 'BATT_CAPACITY value 4200' })).toHaveCount(0)
})
