/** The parameter pages with a made-up quad that has every parameter ArduPilot documents, some 3000. Against ArduPilot: params.sitl.spec.ts. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, resize, shot, test, SMOKE } from './app.ts'
import type { Page } from '@playwright/test'

test.use({ query: 'fake=1&params=all' })
async function open(page: Page, title = 'Full Parameter List') {
  await page.getByRole('button', { name: 'CONFIG', exact: true }).click()
  await page.getByRole('button', { name: title }).click()
  const list = page.locator(title === 'Full Parameter List' ? '.param-list:not(.embedded)' : '.friendly')
  await expect(list.getByRole('grid', { name: 'Parameters' })).toBeVisible()
  return list
}

test('3000 parameters scroll and are searched without a stall', async ({ started: { page } }) => {
  const list = await open(page)
  const grid = list.getByRole('grid')
  expect(Number(await grid.getAttribute('aria-rowcount'))).toBeGreaterThan(2500)
  // with room for them, every action is a button: no menu that holds one
  await expect(list.getByRole('button', { name: 'Reboot', exact: true })).toBeVisible()
  await expect(list.getByRole('button', { name: 'More', exact: true })).toHaveCount(0)
  await page.evaluate(() => {
    const w = window as unknown as { slow: number[] }
    w.slow = []
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.slow.push(e.duration))).observe({ entryTypes: ['longtask'] })
  })
  await grid.evaluate(async (g) => {
    for (let i = 0; i < 100; i++) {
      g.scrollTop += 1000
      await new Promise((r) => requestAnimationFrame(r))
    }
  })
  await list.getByRole('combobox', { name: 'Search parameters' }).pressSequentially('BATT_', { delay: 40 })
  await expect(page.getByRole('listbox', { name: 'Suggestions' }).getByRole('option').first()).toHaveText(/^BATT_/)
  await page.waitForTimeout(300)
  expect(Math.max(0, ...await page.evaluate(() => (window as unknown as { slow: number[] }).slow))).toBeLessThan(200)
})

test('search, groups, filters, favorites and editing in the table', async ({ started: { page, userData } }) => {
  const list = await open(page)
  const row = (name: string) => list.getByRole('row').filter({ has: page.getByText(name, { exact: true }) })
  const search = list.getByRole('combobox', { name: 'Search parameters' })
  await search.fill('BATT_CAP')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(search).toHaveValue('BATT_CAPACITY')
  // a press on the value picks the row, and the keys are the table's: F2 elsewhere opens FLY
  await row('BATT_CAPACITY').getByRole('button', { name: 'BATT_CAPACITY value' }).click()
  await expect(list.getByRole('grid')).toBeFocused()

  // typing starts editing, Escape leaves it, a sum is worked out, and text is no number
  await page.keyboard.press('7')
  const box = row('BATT_CAPACITY').getByRole('textbox')
  await expect(box).toHaveValue('7')
  await page.keyboard.press('Escape')
  await page.keyboard.press('F2')
  await box.fill('abc')
  await page.keyboard.press('Enter')
  await expect(box).toHaveAttribute('aria-invalid', 'true')
  await box.fill('5*1000')
  await page.keyboard.press('Enter')
  const write = list.getByRole('button', { name: /^Write Params/ })
  await expect(write).toHaveText('Write Params1')
  const detail = list.getByRole('complementary', { name: 'BATT_CAPACITY' })
  await detail.getByRole('button', { name: 'Back to 5200' }).click()
  await expect(write).toBeDisabled()

  // out of range asks first
  await search.fill('BATT_LOW_TIMER')
  await page.keyboard.press('Escape')
  await row('BATT_LOW_TIMER').getByText('BATT_LOW_TIMER').click()
  await page.keyboard.press('F2')
  await row('BATT_LOW_TIMER').getByRole('textbox').fill('121')
  await page.keyboard.press('Enter')
  const ask = page.getByRole('alertdialog', { name: 'Out of range' })
  await expect(ask).toContainText('BATT_LOW_TIMER value is out of range. Do you want to continue?')
  await ask.getByRole('button', { name: 'No' }).click()
  await expect(list.getByRole('grid')).toBeFocused()
  await expect(write).toBeDisabled()
  await page.keyboard.press('F2')
  await row('BATT_LOW_TIMER').getByRole('textbox').fill('121')
  await page.keyboard.press('Enter')
  await ask.getByRole('button', { name: 'Yes' }).click()
  await expect(write).toHaveText('Write Params1')

  // options by name, bits by tick
  await search.fill('BATT_MONITOR')
  await page.keyboard.press('Escape')
  await row('BATT_MONITOR').getByText('BATT_MONITOR').click()
  await row('BATT_MONITOR').getByRole('combobox').click()
  await page.getByRole('option', { name: /^Analog Voltage Only/ }).click()
  await search.fill('ACRO_OPTIONS')
  await page.keyboard.press('Escape')
  await row('ACRO_OPTIONS').getByText('ACRO_OPTIONS').click()
  await list.getByRole('complementary').getByRole('checkbox').nth(1).click()
  await expect(row('ACRO_OPTIONS').getByRole('button', { name: 'ACRO_OPTIONS value 2' })).toBeVisible()
  await expect(write).toHaveText('Write Params3')

  // the filters, then the write
  await search.fill('')
  await list.getByRole('checkbox', { name: 'Modified' }).click()
  await expect(list.getByRole('grid')).toHaveAttribute('aria-rowcount', '4')
  await page.keyboard.press('ControlOrMeta+s')
  // BATT_MONITOR needs a reboot, which isn't offered to a quad in the air
  const told = page.getByRole('dialog', { name: 'Write Params' })
  await expect(told).toContainText('Reboot to apply some of the changes.')
  await expect(told.getByRole('button', { name: 'Reboot' })).toHaveCount(0)
  await told.getByRole('button', { name: 'OK' }).click()
  await expect(write).toBeDisabled()
  await expect(list.getByText('No parameters match.')).toBeVisible()
  await list.getByRole('checkbox', { name: 'Modified' }).click()

  // a group, and favorites first; they are kept
  await list.getByRole('treeitem', { name: /^RTL/ }).first().click()
  await expect(list.getByRole('row').nth(1)).toContainText('RTL_')
  await list.getByRole('button', { name: 'Favorite RTL_SPEED' }).click()
  await expect(list.getByRole('row').nth(1)).toContainText('RTL_SPEED')
  await expect.poll(() => readFile(join(userData, 'settings.json'), 'utf8')).toContain('"fav_params": "RTL_SPEED"')
  await list.getByRole('button', { name: 'Favorite RTL_SPEED' }).first().click()
  await expect.poll(() => readFile(join(userData, 'settings.json'), 'utf8')).not.toContain('RTL_SPEED')
  await list.getByRole('button', { name: 'Hide the groups' }).click()
  await expect(list.getByRole('tree')).toHaveCount(0)
})

test('a file dropped on the list is loaded', async ({ started: { page, userData } }) => {
  const list = await open(page)
  await writeFile(join(userData, 'x.param'), '')
  const data = await page.evaluateHandle(() => {
    const d = new DataTransfer()
    d.items.add(new File(['BATT_CAPACITY,4400\n#note\nBATT_LOW_VOLT 14.1\n'], 'quad.param'))
    return d
  })
  await list.dispatchEvent('drop', { dataTransfer: data })
  await expect(list.getByRole('button', { name: /^Write Params/ })).toHaveText('Write Params2')
})

test('the Params tab of FLY has the same list, its groups folded', async ({ started: { page } }) => {
  await page.getByRole('tab', { name: 'Params', exact: true }).click()
  const list = page.locator('.param-list.embedded')
  await expect(list.getByRole('button', { name: 'Show the groups' })).toBeVisible()
  await list.getByRole('combobox', { name: 'Search parameters' }).fill('BATT_CAPACITY')
  await page.keyboard.press('Escape')
  await list.getByRole('textbox', { name: 'BATT_CAPACITY' }).fill('4800')
  await page.keyboard.press('Enter')
  const write = list.getByRole('button', { name: /^Write Params/ })
  await expect(write).toHaveText('Write Params1')
  await shot(page, 'params-tab')
  await write.click()
  await expect(write).toBeDisabled()
  await resize(page, 1000, 700)
  await expect(write).toBeInViewport({ ratio: 1 })
})

test('Standard and Advanced Params write as they are changed, and Undo puts it back', SMOKE, async ({ started: { page } }) => {
  const list = await open(page, 'Standard Params')
  await list.getByRole('textbox', { name: 'Search parameters' }).fill('capacity of mah full')
  const value = list.getByLabel('BATT_CAPACITY', { exact: true })
  await value.fill('6000')
  await value.press('Enter')
  await expect(list.getByRole('status')).toHaveText('Battery capacity written, 5200 to 6000')
  await shot(page, 'params-standard')
  await list.getByRole('button', { name: 'Undo BATT_CAPACITY' }).click()
  await expect(value).toHaveValue('5200')
  await list.getByRole('radio', { name: 'Advanced' }).click()
  await expect(page.getByRole('heading', { name: 'Advanced Params' })).toBeVisible()
})
