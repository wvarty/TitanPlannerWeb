/**
 * A vehicle whose link is lost, as when its cable is pulled: the link says why, and the vehicle's link quality falls to
 * 0 within 10 s as TP's does (CurrentState.cs 5000-5010, MainV2.cs 3250-3263) instead of keeping what it last was.
 */
import { createServer, type Socket } from 'node:net'
import { encodeV2 } from '@tpn/core/mavlink/frame.ts'
import { closedPort, expect, shot, test, SMOKE } from './app.ts'

test.use({ query: '' })
test.setTimeout(60_000)

test('a lost link shows as lost, and its vehicle’s link quality falls to 0', SMOKE, async ({ started: { page } }) => {
  const sockets = new Set<Socket>()
  let seq = 0
  const server = createServer((s) => { sockets.add(s); s.on('error', () => undefined).on('close', () => sockets.delete(s)) })
  const timer = setInterval(() => sockets.forEach((s) => {
    s.write(Buffer.from(encodeV2('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 81, custom_mode: 5, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: seq++ & 255 })))
    s.write(Buffer.from(encodeV2('GLOBAL_POSITION_INT', { lat: -353632610, lon: 1491652300, alt: 626_000, relative_alt: 42_000, hdg: 9000 }, { sysid: 1, compid: 1, seq: seq++ & 255 })))
  }), 100)
  const port = await closedPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  try {
    const chip = page.locator('.top .chip.conn')
    await chip.click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await page.getByLabel('TCP host and port').fill(`127.0.0.1:${port}`)
    await page.getByRole('button', { name: 'Connect by TCP', exact: true }).click()
    const card = page.locator('.vcard')
    await expect(card).toContainText('100%', { timeout: 15_000 })
    await expect(chip.locator('.dot')).toHaveClass(/\bgn\b/)
    const height = page.locator('.tile').filter({ hasText: 'Altitude' })
    await expect(height).toContainText('42')

    // the cable pulled
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    server.close()
    const link = page.locator('.lcard')
    await expect(link.getByRole('button', { name: 'Dismiss' })).toBeVisible({ timeout: 10_000 })
    await expect(link).toContainText('0%quality')
    await expect(link).toContainText('Carried ')
    await expect(card.getByText('Link lost')).toBeVisible()
    await expect(chip.locator('.dot')).toHaveClass(/\brd\b/)
    // falling: below what it was within 2 s, and 0 once 10 s have passed
    await expect(card).not.toContainText('Link100%', { timeout: 3_000 })
    await expect(card).toContainText('Link0%', { timeout: 15_000 })
    await expect(chip).toContainText('0%')
    // the last of what came is kept, dimmed, as TP's (QuickView.IsConnected, HUD connected)
    await expect(height).toContainText('42')
    await expect(height).toHaveClass(/\bdim\b/)
    await shot(page, 'link-lost')
  } finally {
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    server.close()
  }
})
