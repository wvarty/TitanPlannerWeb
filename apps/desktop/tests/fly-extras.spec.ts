/** PreFlight, Live Data, Multi Plot, Gauges, Transponder, the Warning Manager and the flight summary, of a made-up quad. */
import { expect, go, resize, shot, test } from './app.ts'
import type { Page } from '@playwright/test'

test.use({ query: 'fake=1&flown=1' })
const tab = async (page: Page, name: string) => {
  await page.getByRole('tab', { name: 'Dashboard' }).waitFor()
  const t = page.getByRole('tab', { name, exact: true })
  if (await t.isVisible().catch(() => false)) return t.click()
  await page.getByRole('button', { name: 'Add a tab' }).last().click()
  await page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('menuitemcheckbox', { name, exact: true })).first().click()
}

test('PreFlight: its checks follow the vehicle, and its editor changes them', async ({ started: { page } }) => {
  await tab(page, 'PreFlight')
  const pane = page.getByRole('tabpanel', { name: 'PreFlight' })
  await expect(pane.getByText(/GPS Sat Count/).first()).toBeVisible()
  await shot(page, 'preflight')
  await pane.getByRole('button', { name: /^Edit/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Preflight Checklist' })
  const names = dialog.getByRole('textbox', { name: 'Check', exact: true })
  await expect(names).toHaveCount(12)
  await names.nth(1).fill('Enough satellites')
  await shot(page, 'checklist')
  await dialog.getByRole('button', { name: 'Delete the check' }).nth(2).click()
  await expect(names).toHaveCount(11)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(pane).toContainText('Enough satellites')
  await expect(pane).not.toContainText('Telemetry Signal')
  // one that has no reading is ticked by hand
  const byHand = pane.getByRole('checkbox', { name: /Tail and wings/ })
  const clear = pane.getByRole('button', { name: 'Clear Ticks' })
  await expect(clear).toBeDisabled()
  await pane.getByText('Tail and wings secured?').click()
  await expect(byHand).toBeChecked()
  // those that go by a reading stay as they are
  const read = pane.getByRole('listitem', { name: /: ticked/ }), many = await read.count()
  await clear.click()
  await expect(byHand).not.toBeChecked()
  await expect(clear).toBeDisabled()
  expect(await read.count()).toBe(many)
})

test('Live Data: graphs what is chosen, and keeps it', async ({ started: { page } }) => {
  await tab(page, 'Live Data')
  await expect(page.getByText('low / high / mean')).toBeVisible()
  await page.getByRole('button', { name: 'Choose Values…' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Choose Values' })
  await dialog.getByRole('textbox', { name: 'Search the values' }).fill('groundspeed')
  await dialog.getByRole('checkbox', { name: 'groundspeed', exact: true }).click()
  await shot(page, 'choose-values')
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.livedata').getByText('groundspeed')).toBeVisible()
  await page.waitForTimeout(3000)
  await page.locator('.livedata').getByRole('button', { name: 'Best fit' }).click()
  await expect(page.locator('.livedata canvas').first()).toBeVisible()
  await shot(page, 'livedata')
})

test('Multi Plot: adds a Status value and a MAVLink field, and removes all', async ({ started: { page } }) => {
  await tab(page, 'Live Data')
  await page.getByRole('button', { name: 'Multi Plot' }).click()
  const win = page.getByRole('dialog', { name: 'Multi Plot' })
  await expect(win.getByText('No data yet')).toBeVisible()
  for (const search of ['status: alt ', 'attitude roll rad', 'verticalspeed']) {
    await win.getByRole('button', { name: 'Add Data' }).click()
    const picker = page.getByRole('dialog', { name: 'Add Data' })
    await picker.getByRole('textbox').fill(search)
    await expect(picker.getByRole('option').first()).toBeVisible()
    await picker.getByRole('textbox').press('Enter')
    await expect(picker).toBeHidden()
  }
  await expect(win.locator('section.tile')).toHaveCount(3)
  await expect(win.locator('section.tile').nth(1)).toContainText('ATTITUDE.roll')
  await expect(win.locator('section.tile').nth(1)).toContainText('Highest')
  await page.waitForTimeout(2000)
  await shot(page, 'multiplot')
  await win.getByRole('button', { name: 'Remove All' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).last().click()
  await expect(win.getByText('No data yet')).toBeVisible()
})

test('Gauges: show the speed, and its scale can be set', async ({ started: { page } }) => {
  await tab(page, 'Gauges')
  const speed = page.getByRole('img', { name: /^Speed: \d/ })
  await expect(speed).toBeVisible()
  await expect(page.getByRole('img', { name: /^Heading/ })).toBeVisible()
  await speed.dblclick()
  await page.getByRole('dialog').getByRole('textbox').fill('20')
  await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
  await expect(speed.getByText('20', { exact: true })).toBeVisible()
  await shot(page, 'gauges')
})

test('Transponder: connects when asked, and shows what its status says', async ({ started: { page } }) => {
  await tab(page, 'Transponder')
  await expect(page.getByRole('button', { name: 'STBY' })).toBeDisabled()
  await page.getByRole('button', { name: 'Connect to Transponder' }).click()
  await expect(page.getByRole('button', { name: 'Transponder Connected!' })).toBeDisabled()
  const now = page.getByRole('region', { name: 'Now' })
  await expect(now).toContainText('ALT')
  await page.getByRole('button', { name: 'STBY' }).click()
  await expect(now).toContainText('STBY')
  const squawk = page.getByRole('textbox', { name: 'Squawk' })
  await squawk.fill('1280')
  await squawk.press('Enter')
  await expect(now).toContainText('1200')
  await squawk.fill('7000')
  await squawk.press('Enter')
  await expect(now).toContainText('7000')
  await shot(page, 'transponder')
})

test('Warning Manager: opened from Tools, a warning made there colors its reading', async ({ started: { page } }) => {
  await go(page, 'TOOLS')
  await page.getByRole('button', { name: 'Open: Warning Manager' }).click()
  const win = page.getByRole('dialog', { name: 'Warning Manager' })
  await win.getByRole('button', { name: /^Add/ }).click()
  await win.getByRole('combobox', { name: 'Reading' }).fill('groundspeed')
  await page.getByRole('option', { name: /^GroundSpeed \(/ }).click()
  await win.getByRole('combobox', { name: 'Comparison' }).click()
  await page.getByRole('option', { name: 'is above' }).click()
  await win.getByRole('combobox', { name: 'Then' }).click()
  await page.getByRole('option', { name: /color/i }).click()
  await shot(page, 'warnings')
  await expect(page.locator('.dash .tile.warned')).toHaveCount(1)
})

test.describe('with a warning', () => {
  test.use({ settings: { 'warnings.xml': '<?xml version="1.0" encoding="utf-8"?><ArrayOfCustomWarning><CustomWarning><ConditionType>GT</ConditionType><Warning>1</Warning><Text>high</Text><Name>alt</Name><type>Coloring</type><color>Red</color><RepeatTime>10</RepeatTime></CustomWarning></ArrayOfCustomWarning>' } })
  test('the reading it is about is colored', async ({ started: { page } }) => {
    await expect(page.locator('.dash .tile.warned')).toHaveCount(1)
    await shot(page, 'warned')
  })
})

test('the summary comes after a flight, until it is told not to', async ({ started: { page } }) => {
  const flight = async (arm: boolean) => {
    await page.getByRole('button', { name: arm ? 'Disarmed' : 'Armed', exact: true }).first().click()
    const yes = page.getByRole('alertdialog').getByRole('button', { name: /^(Arm|Disarm|Yes|OK)$/ }).first()
    if (await yes.waitFor({ timeout: 1000 }).then(() => true, () => false)) await yes.click()
  }
  await flight(false)
  const summary = page.getByRole('dialog', { name: /summary/i })
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('mAh/km')
  await expect(summary).toContainText('Mission completed')
  await page.waitForTimeout(500)
  await shot(page, 'summary')
  await summary.getByRole('checkbox', { name: 'Show me again' }).click()
  await summary.getByRole('button', { name: 'OK' }).click()
  await expect(summary).toBeHidden()
  await flight(true)
  await flight(false)
  await page.waitForTimeout(1000)
  await expect(summary).toBeHidden()
})

test('in a narrow window, and in light', async ({ started: { page } }) => {
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  for (const [name, file] of [['PreFlight', 'preflight-light'], ['Live Data', 'livedata-light'], ['Gauges', 'gauges-light'], ['Transponder', 'transponder-light']] as const) {
    await tab(page, name)
    await page.waitForTimeout(400)
    await shot(page, file)
  }
  await resize(page, 1024, 700)
  await page.waitForTimeout(400)
  await shot(page, 'transponder-narrow')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test.describe('the distance to home', () => {
  test.use({ query: 'fake=1', settings: { CHK_disttohomeflightdata: 'True' } })
  test('stays beside the vehicle, wherever the pointer is', async ({ started: { page } }) => {
    const map = page.getByRole('application', { name: 'Map', exact: true }), tip = map.getByText(/^Dist to Home: \d+ m$/)
    await expect(tip).toBeVisible()
    await page.waitForTimeout(800)
    const box = (await map.boundingBox())!
    // Follow keeps the vehicle in the middle
    const near = async () => {
      const b = (await tip.boundingBox())!
      return Math.hypot(b.x - box.x - box.width / 2, b.y + b.height / 2 - box.y - box.height / 2)
    }
    expect(await near()).toBeLessThan(90)
    await page.mouse.move(box.x + 60, box.y + box.height - 200)
    await page.waitForTimeout(300)
    await expect(tip).toHaveCount(1)
    expect(await near()).toBeLessThan(90)
    await shot(page, 'fly-home-distance')
  })
})
