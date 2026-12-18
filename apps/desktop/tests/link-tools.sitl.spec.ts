import { connect, expect, test } from './sitl.ts'
import { call, shot } from './app.ts'

const popOut = (view: string) => ['desktop', 'window.popOut', { view, title: view, width: 900, height: 700 }] as const

test.setTimeout(180_000)

test('messages, the clock, the height offset, what is sent, and tabs in windows of their own', async ({ page, sitl, started: { app } }) => {
  await connect(page, sitl)

  // the connection panel's Link Stats is TP's ConnectionStats window, graph and all (MainV2.cs ShowConnectionStatsForm)
  await page.getByRole('button', { name: /^Connection/ }).click()
  await page.getByRole('button', { name: 'Link Stats', exact: true }).click()
  const panelStats = page.getByRole('dialog', { name: 'Link Stats' })
  for (const text of ['From the vehicle', 'To the vehicle', 'quality', 'packets/s', 'Longest gap between packets', 'Bytes a second']) await expect(panelStats.getByText(text, { exact: true }).first()).toBeVisible()
  await expect(panelStats.getByRole('checkbox', { name: 'MAVLink 2' })).toBeVisible()
  await expect(panelStats.getByRole('img', { name: 'Bytes a second from and to the vehicle' }).or(panelStats.locator('.plot-frame canvas')).first()).toBeVisible()
  await expect(panelStats.getByText(/^\d+%$/).first()).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(5000)
  await shot(page, 'link-stats')
  // its Pop Out moves it into a window of its own
  const ownStats = app.waitForEvent('window')
  await panelStats.getByRole('button', { name: 'Pop Out' }).click()
  const popped = await ownStats
  await expect(panelStats).toHaveCount(0)
  await expect(popped.getByText('Bytes a second', { exact: true })).toBeVisible()
  await expect(popped.getByText(/^\d+%$/).first()).toBeVisible({ timeout: 10_000 })
  await shot(popped, 'link-stats-popped')
  await popped.close()

  const mode = await page.getByRole('button', { name: /^Flight mode: / }).boundingBox()
  expect(mode!.width).toBeLessThan(220)

  await page.getByRole('tab', { name: 'Actions', exact: true }).click()
  await page.getByRole('button', { name: 'Message', exact: true }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Gate 4 passed')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await shot(page, 'link-tools')
  const own = app.waitForEvent('window')
  await page.evaluate(call, popOut('window:inspector'))
  const inspector = await own
  await inspector.getByRole('switch', { name: 'GCS traffic' }).click()
  await expect(inspector.getByText(/^Sent by the planner: Vehicle 255/)).toBeVisible()
  await inspector.getByText(/^Sent by the planner/).click()
  await expect(inspector.getByText(/^HEARTBEAT \(#0\)/)).not.toHaveCount(0)
  await expect(inspector.getByText(/^STATUSTEXT \(#253\)/)).not.toHaveCount(0)
  await shot(inspector, 'link-tools-inspector')

  // a tab of FLY as a window of its own fills it
  const tab = app.waitForEvent('window')
  await page.evaluate(call, popOut('fly:tabStatus'))
  const status = await tab
  await expect.poll(async () => (await status.locator('.popped > *').first().boundingBox())?.width ?? 0).toBeGreaterThan(800)
  await shot(status, 'link-tools-status')

  const stats = app.waitForEvent('window')
  await page.evaluate(call, popOut('window:linkstats'))
  const linkstats = await stats
  await expect(linkstats.getByRole('checkbox', { name: 'MAVLink 2' })).toBeChecked()
  await expect(linkstats.getByText(/^\d+ ms$/)).toBeVisible()
  await shot(linkstats, 'link-tools-stats')
})
