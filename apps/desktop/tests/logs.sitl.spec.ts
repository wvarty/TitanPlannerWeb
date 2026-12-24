/** A short flight of ArduPilot's simulator, and its log: downloaded in the app, opened, and the height it flew is on the graph. */
import { shot } from './app.ts'
import { arm, chooseMode, connect, expect, test } from './sitl.ts'

test.setTimeout(400_000)

test('a flight’s log is listed, downloaded, opened and graphed, and the logs are erased', async ({ page, sitl }) => {
  await connect(page, sitl)
  await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
  await chooseMode(page, 'Guided')
  await arm(page)
  const map = page.getByRole('application', { name: 'Map' })
  await map.click({ button: 'right', position: { x: 300, y: 300 } })
  // a copter's, in Misc
  await page.getByRole('menuitem', { name: 'Misc', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Takeoff', exact: true }).click()
  await page.getByRole('textbox', { name: /Takeoff Alt/ }).fill('20')
  await page.getByRole('button', { name: 'Takeoff', exact: true }).click()
  const height = async () => Number(/^(-?\d+(\.\d+)?) m above home$/.exec(await page.getByText(/m above home$/).last().innerText())?.[1] ?? NaN)
  await expect.poll(height, { timeout: 90_000 }).toBeGreaterThan(19)

  // in the air its logs are neither listed nor erased
  await page.getByRole('tab', { name: 'Logs', exact: true }).click()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page.getByText('Disarm the vehicle to list its logs.').first()).toBeVisible()
  await chooseMode(page, 'Land')
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible({ timeout: 180_000 })
  // the flight's summary, if it came up
  const ok = page.getByRole('dialog', { name: /flight|flew/i }).getByRole('button', { name: 'OK' })
  if (await ok.waitFor({ timeout: 5000 }).then(() => true, () => false)) await ok.click()

  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  const logs = page.getByRole('grid', { name: 'Logs on the vehicle' })
  await expect(logs.getByRole('checkbox', { name: 'Log 1', exact: true })).toBeVisible({ timeout: 60_000 })
  await logs.getByRole('row').nth(1).click()
  await expect(page.getByText(/^1 log selected, /)).toBeVisible()
  const download = page.getByRole('button', { name: /^Download( \d+)?$/ })
  // the simulator sends it in seconds: it is cancelled the moment some of it has come, faster than a click from here
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const came = [...document.querySelectorAll('[role=status]')].some((e) => /· +(0\.[1-9]|[1-9]\d*\.\d)\//.test(e.textContent))
      const cancel = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')
      if (!came || !cancel) return
      seen.disconnect()
      cancel.click()
    })
    seen.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  await download.click()
  await expect(page.getByText(/^Download stopped/)).toBeVisible({ timeout: 60_000 })
  // the list says what is on the disk: a part of it
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(logs.getByText('Started')).toBeVisible({ timeout: 60_000 })
  await shot(page, 'logs-download')
  await logs.getByRole('row').nth(1).click()
  await download.click()
  await expect(page.getByText(/^Downloaded 1 log to /)).toBeVisible({ timeout: 240_000 })
  await logs.getByRole('button', { name: 'Saved' }).click()

  const w = page.getByRole('dialog', { name: 'Log Browse' })
  await expect(w.getByText('ArduCopter V')).toBeVisible({ timeout: 30_000 })
  // whole, though it came in two parts
  await expect(w.getByText(/bytes were damaged/)).toHaveCount(0)
  await w.getByRole('textbox', { name: 'Search messages and fields' }).fill('CTUN.Alt')
  await w.getByRole('treeitem', { name: 'CTUN.Alt', exact: true }).click()
  const range = await w.locator('.lb-key').filter({ hasText: 'CTUN.Alt' }).getByText(/ to .*, mean/).innerText()
  const top = Number(/ to (-?[\d.]+),/.exec(range)![1])
  expect(top).toBeGreaterThan(19)
  expect(top).toBeLessThan(21.5)
  await shot(page, 'logs-flight')
  await w.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Erase All Logs' }).click()
  await page.getByRole('alertdialog', { name: 'Erase All Logs' }).getByRole('button', { name: 'Erase All Logs' }).click()
  await expect(page.getByText('The vehicle is erasing its logs, which takes 30 to 90 seconds.')).toBeVisible()

  // the telemetry log of the same flight, in the same browser
  await page.getByRole('radio', { name: 'Telemetry Logs' }).or(page.getByRole('button', { name: 'Telemetry Logs' })).first().click()
  const tlog = page.getByRole('tree', { name: 'Telemetry logs' }).getByRole('treeitem').filter({ hasText: '.tlog' }).first()
  await tlog.click()
  await page.getByRole('button', { name: 'Graph Log' }).click()
  await w.getByRole('textbox', { name: 'Search messages and fields' }).fill('GLOBAL_POSITION_INT.relative_alt')
  await w.getByRole('treeitem', { name: /relative_alt$/ }).first().click({ timeout: 30_000 })
  await expect(w.locator('.lb-key').filter({ hasText: 'relative_alt' })).toContainText(/ to /)
  await w.getByRole('checkbox', { name: 'Map', exact: true }).check()
  await expect(w.getByRole('button', { name: 'GLOBAL_POSITION_INT', exact: true })).toBeVisible()
  await shot(page, 'logs-telemetry')
})
