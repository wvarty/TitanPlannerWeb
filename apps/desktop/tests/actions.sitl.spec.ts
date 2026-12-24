import type { Page } from '@playwright/test'
import { shot } from './app.ts'
import { chooseMode, connect, expect, test } from './sitl.ts'

test.setTimeout(300_000)
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click()
const height = async (page: Page) => Number(/^(-?\d+(\.\d+)?) m above home$/.exec(await page.getByText(/m above home$/).last().innerText())?.[1] ?? NaN)

test('a copter is flown from the Actions tab, and its log is played afterwards', async ({ page, sitl }) => {
  await connect(page, sitl)
  await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
  await chooseMode(page, 'Guided')
  await tab(page, 'Actions')
  const set = (name: string) => page.getByRole('tabpanel', { name: 'Actions' }).getByRole('button', { name, exact: true })

  await expect(async () => {
    await set('Arm').click()
    await page.getByRole('alertdialog', { name: 'Arm Vehicle' }).getByRole('button', { name: 'Arm', exact: true }).click()
    const refused = page.getByRole('heading', { name: 'Arm failed' })
    await expect(set('Disarm').or(refused)).toBeVisible({ timeout: 8000 })
    if (!(await refused.isVisible())) return
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1500)
    throw new Error('Refused to arm')
  }).toPass({ timeout: 90_000 })
  const map = page.getByRole('application', { name: 'Map' })
  await map.click({ button: 'right', position: { x: 300, y: 200 } })
  // a copter's, in Misc
  await page.getByRole('menuitem', { name: 'Misc', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Takeoff', exact: true }).click()
  await page.getByRole('textbox', { name: /Takeoff Alt/ }).fill('15')
  await page.getByRole('button', { name: 'Takeoff', exact: true }).click()
  await expect.poll(() => height(page), { timeout: 90_000 }).toBeGreaterThan(13)

  const alt = page.getByRole('spinbutton', { name: 'Altitude', exact: true })
  await alt.fill('30')
  await set('Set Altitude').click()
  await expect.poll(() => height(page), { timeout: 60_000 }).toBeGreaterThan(28)
  await set('Set Speed').click()
  await expect(page.getByText(/accepted/i).first()).toBeVisible({ timeout: 10_000 })

  // the servo's button lights when the vehicle says its output is there
  const servo = page.getByRole('group', { name: 'Servo 9', exact: true })
  await servo.getByRole('button', { name: 'High', exact: true }).click()
  await expect(servo.getByRole('button', { name: 'High', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await shot(page, 'sitl-actions')

  // refused in the air, and said so
  await set('Reboot').click()
  await page.getByRole('alertdialog', { name: 'Reboot' }).getByRole('button', { name: 'Reboot' }).click()
  await expect(page.getByText(/^The vehicle refused it/)).toBeVisible({ timeout: 30_000 })
  await page.keyboard.press('Escape')

  await set('Loiter').click()
  await expect(page.getByRole('button', { name: 'Flight mode: Loiter' })).toBeVisible({ timeout: 15_000 })
  await chooseMode(page, 'RTL')
  await tab(page, 'Logs')
  await page.getByRole('button', { name: 'Telemetry Logs' }).or(page.getByRole('radio', { name: 'Telemetry Logs' })).first().click()
  await expect(page.getByText("Telemetry logs can't be played while the vehicle is connected and armed.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible({ timeout: 180_000 })

  await page.getByRole('button', { name: /^Connection/ }).click()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await page.getByRole('treeitem', { level: 2 }).first().dblclick()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  // the vehicle of the log is the one shown
  await expect(page.getByRole('button', { name: /^Flight mode: (?!unknown)/ })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await shot(page, 'sitl-tlog-playing')
})
