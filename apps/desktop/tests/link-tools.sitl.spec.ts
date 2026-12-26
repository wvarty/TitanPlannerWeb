import { connect, expect, test } from './sitl.ts'
import { call, shot } from './app.ts'

const popOut = (view: string) => ['desktop', 'window.popOut', { view, title: view, width: 900, height: 700 }] as const

test.setTimeout(180_000)

test('messages, the clock, the height offset, what is sent, and tabs in windows of their own', async ({ page, sitl, started: { app } }) => {
  await connect(page, sitl)

  // the connection panel's Link Stats is TP's ConnectionStats window, graph and all (MainV2.cs ShowConnectionStatsForm)
  await page.getByRole('button', { name: /^Connection/ }).click()
  await page.getByRole('button', { name: 'Link Stats', exact: true }).click()
  // in the page, and in a window of its own once its button is pressed
  const stats = app.waitForEvent('window')
  await page.getByRole('dialog', { name: 'Link Stats' }).getByRole('button', { name: /pop out/i }).click()
  const panelStats = await stats
  for (const text of ['Download', 'Upload', 'Bytes/s', 'Packets/s', 'Pkts Lost', 'Quality', 'Total Bytes', 'Max time between packets (ms)']) await expect(panelStats.getByText(text, { exact: true }).first()).toBeVisible()
  await expect(panelStats.getByRole('checkbox', { name: 'MAVLink 2' })).toBeVisible()
  await expect(panelStats.getByRole('img', { name: 'Bytes a second, Download and Upload' })).toBeVisible()
  await expect(panelStats.getByText(/^\d+%$/).first()).toBeVisible({ timeout: 10_000 })
  // each line of the graph says its least, most and mean, as TP's
  await expect(panelStats.getByText(/^Download \(Min: /)).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(5000)
  await shot(panelStats, 'link-stats')
  // it has left the page
  await expect(page.getByRole('dialog', { name: 'Link Stats' })).toHaveCount(0)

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

  await expect(panelStats.getByRole('checkbox', { name: 'MAVLink 2' })).toBeChecked()
  await shot(panelStats, 'link-tools-stats')
  await panelStats.close()
})
