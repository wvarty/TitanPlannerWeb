/** Plans drawn on the PLAN screen, written, and flown in AUTO. */
import type { Page } from '@playwright/test'
import { arm, chooseMode, connect, expect, test } from './sitl.ts'
import { shot } from './app.ts'

test.setTimeout(420_000)
// an armed copter that stays on the ground disarms after 10 s of its time, 2 s of ours
test.use({ vehicle: { vehicle: 'copter', speedup: 5, params: { DISARM_DELAY: 0 } } })

const height = async (page: Page) => Number(/^(-?\d+(\.\d+)?) m above home$/.exec(await page.getByText(/m above home$/).last().innerText())?.[1] ?? NaN)
const flown = async (page: Page) => Number(await page.getByRole('progressbar', { name: 'Mission progress' }).getAttribute('aria-valuenow'))
/** Opens PLAN over home, and gives what clicks and picks from its menu at an offset from the middle. */
async function openPlan(page: Page) {
  await page.getByRole('button', { name: 'PLAN', exact: true }).click()
  await expect(page.getByText(/ASL$/).first()).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Zoom to' }).click()
  await page.getByRole('menuitem', { name: 'Zoom to Home' }).click()
  await page.waitForTimeout(800)
  const box = (await page.getByRole('application', { name: 'Plan map' }).boundingBox())!
  const at = (dx: number, dy: number) => [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy] as const
  return {
    click: async (dx: number, dy: number) => {
      await page.mouse.click(...at(dx, dy))
      await page.waitForTimeout(100)
    },
    insert: async (...names: string[]) => {
      await page.mouse.click(...at(0, 90), { button: 'right' })
      for (const name of ['Insert', ...names]) await page.getByRole('menuitem', { name, exact: true }).click()
    },
    write: async () => {
      await page.getByRole('button', { name: 'Write', exact: true }).click()
      await expect(page.getByText('The mission was written')).toBeVisible({ timeout: 60_000 })
      await page.getByRole('button', { name: 'FLY', exact: true }).click()
    },
  }
}

test('a copter takes off, flies a drawn mission and comes home by itself', async ({ page, sitl }) => {
  await connect(page, sitl)
  await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
  const plan = await openPlan(page)
  await plan.insert('Takeoff')
  await page.getByRole('dialog').getByRole('textbox').fill('25')
  await page.keyboard.press('Enter')
  for (const [x, y] of [[-70, -50], [60, -60], [80, 30]] as const) await plan.click(x, y)
  await plan.insert('RTL')
  await expect(page.locator('.plan-row')).toHaveCount(5)
  await shot(page, 'mission-plan')
  await plan.write()

  await chooseMode(page, 'Loiter')
  await arm(page)
  await page.getByRole('tab', { name: 'Actions', exact: true }).click()
  await chooseMode(page, 'Auto')
  // on the ground AUTO waits for the throttle or this
  await page.getByRole('combobox', { name: /^Action/ }).or(page.getByRole('button', { name: /^Action/ })).first().click()
  await page.getByRole('option', { name: 'Mission Start' }).click()
  await page.getByRole('button', { name: 'Do Action' }).click()
  await page.getByRole('button', { name: 'Mission Start', exact: true }).click()
  await page.waitForTimeout(1000)
  await shot(page, 'mission-start')
  await expect.poll(() => height(page), { timeout: 60_000 }).toBeGreaterThan(20)
  const started = await flown(page)
  await expect.poll(() => flown(page), { timeout: 120_000 }).toBeGreaterThan(started + 50)
  await shot(page, 'mission-flying')
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible({ timeout: 240_000 })
  expect(Math.abs(await height(page))).toBeLessThan(1.5)
})

test.describe('plane', () => {
  test.use({ vehicle: { vehicle: 'plane', speedup: 5 } })
  test('a plane flies a drawn mission from takeoff to its last waypoint', async ({ page, sitl }) => {
    await connect(page, sitl)
    await expect(page.getByRole('button', { name: /above home/ })).toBeVisible({ timeout: 60_000 })
    const plan = await openPlan(page)
    await plan.insert('Takeoff')
    for (const value of ['60', '15']) {
      await page.getByRole('dialog').getByRole('textbox').fill(value)
      await page.keyboard.press('Enter')
    }
    for (const [x, y] of [[-250, -130], [250, -130], [250, 60]] as const) await plan.click(x, y)
    await plan.insert('Loiter', 'Forever')
    await expect(page.locator('.plan-row')).toHaveCount(5)
    await plan.write()

    await arm(page)
    await chooseMode(page, 'Auto')
    await expect.poll(() => height(page), { timeout: 90_000 }).toBeGreaterThan(50)
    const total = Number(await page.getByRole('progressbar', { name: 'Mission progress' }).getAttribute('aria-valuemax'))
    await expect.poll(() => flown(page), { timeout: 240_000 }).toBeGreaterThan(total * 0.6)
    await shot(page, 'mission-plane')
  })
})
