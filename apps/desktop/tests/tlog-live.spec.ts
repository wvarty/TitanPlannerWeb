/**
 * A telemetry log played beside a live aircraft. TP plays a log on its one connection (FlightData.BUT_playlog_Click), so
 * stopping it hands the vehicle back to the live link: here the log's vehicle gives way to the live one while it is stopped.
 */
import { createSocket } from 'node:dgram'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tlogRecord } from '@tpn/core/link/tlog.ts'
import { encodeV2 } from '@tpn/core/mavlink/index.ts'
import { closedPort, expect, shot, test } from './app.ts'

test.use({ query: '' })

test('a stopped log gives way to the live aircraft, and is shown again when played', async ({ started: { app, page, userData } }) => {
  test.setTimeout(90_000)
  // a quadcopter, a minute long
  const file = join(userData, 'quad.tlog')
  const start = Date.parse('2026-12-01T00:00:00Z')
  const records: Uint8Array[] = []
  for (let i = 0; i < 120; i++) {
    records.push(tlogRecord(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: i & 255 }), start + i * 500))
  }
  await writeFile(file, Buffer.concat(records))
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] }) }, file)

  // a plane, live
  const port = await closedPort()
  const s = createSocket('udp4')
  await new Promise<void>((done) => s.bind(0, '127.0.0.1', done))
  let seq = 0
  const timer = setInterval(() => {
    s.send(Buffer.from(encodeV2('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: seq++ & 255 })), port, '127.0.0.1', () => undefined)
  }, 250)
  try {
    await page.locator('.top .chip.conn').click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await page.getByLabel('UDP port to listen on').fill(String(port))
    await page.getByLabel('UDP port to listen on').press('Enter')
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await expect(panel.locator('.vcard')).toHaveCount(1, { timeout: 20_000 })
    await expect(panel).toContainText('Commands go to Fixed wing')

    const shut = () => panel.getByRole('button', { name: 'Close', exact: true }).first().click()
    const show = () => page.locator('.top .chip.conn').click()
    await shut()
    await page.getByRole('tab', { name: 'Logs', exact: true }).click()
    await page.getByRole('radio', { name: 'Telemetry Logs' }).or(page.getByRole('button', { name: 'Telemetry Logs' })).first().click()
    await page.getByRole('button', { name: 'Load Log' }).click()
    await show()
    await expect(panel.locator('.vcard')).toHaveCount(2)
    await expect(panel).toContainText('Commands go to Quadrotor')
    await shut()

    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await show()
    await expect(panel.locator('.vcard')).toHaveCount(1)
    await expect(panel.locator('.vcard')).toContainText('Fixed wing')
    await expect(panel).toContainText('Commands go to Fixed wing')
    // the log stays open, to be played again or closed
    await expect(panel.locator('.lcard').filter({ hasText: 'quad.tlog' })).toBeVisible()
    await shot(page, 'tlog-stopped')
    await shut()

    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await show()
    await expect(panel.locator('.vcard')).toHaveCount(2)
    await expect(panel).toContainText('Commands go to Quadrotor')
  } finally {
    clearInterval(timer)
    s.close()
  }
})
