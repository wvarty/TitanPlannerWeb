/** A ship a vehicle tells of with AIS_VESSEL is on the FLY map, with TP's tooltip. TP ExtLibs/ArduPilot/AIS.cs, FlightData.cs "draw AIS". */
import { createServer, type Socket } from 'node:net'
import { encodeV2 } from '@tpn/core/mavlink/frame.ts'
import type { MavMessageName, MavMessages } from '@tpn/core/mavlink/generated/messages.ts'
import { closedPort, expect, shot, test } from './app.ts'

test.use({ query: '' })
const LAT = -35.363261, LNG = 149.16523

test('a ship from AIS_VESSEL shows on the FLY map, with its tooltip', async ({ started: { page } }) => {
  const sockets = new Set<Socket>()
  let seq = 0
  const frame = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>) => Buffer.from(encodeV2(name, d, { sysid: 1, compid: 1, seq: seq++ & 255 }))
  const server = createServer((s) => { sockets.add(s); s.on('error', () => undefined).on('close', () => sockets.delete(s)) })
  const timer = setInterval(() => sockets.forEach((s) => {
    s.write(frame('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }))
    s.write(frame('GPS_RAW_INT', { fix_type: 3, lat: LAT * 1e7, lon: LNG * 1e7, satellites_visible: 12, eph: 80 }))
    s.write(frame('GLOBAL_POSITION_INT', { lat: LAT * 1e7, lon: LNG * 1e7, alt: 584_000, relative_alt: 0, hdg: 0 }))
    // some 50 m north-east of the vehicle, at 5.99 m/s
    s.write(frame('AIS_VESSEL', { MMSI: 503123456, lat: Math.round((LAT + 0.0004) * 1e7), lon: Math.round((LNG + 0.0004) * 1e7), heading: 4500, COG: 4500, velocity: 599, turn_rate: 50, name: 'TEST', callsign: '' }))
  }), 200)
  const port = await closedPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  try {
    await page.locator('.top .chip.conn').click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await page.getByLabel('TCP host and port').fill(`127.0.0.1:${port}`)
    await page.getByRole('button', { name: 'Connect by TCP', exact: true }).click()
    await expect(page.locator('.lcard').getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 15_000 })
    await page.getByRole('complementary', { name: 'Connection' }).getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('.top .chip.conn')).not.toContainText('Not connected')
    const ship = page.getByRole('img', { name: 'AIS vessel 503123456' })
    await expect(ship).toBeVisible({ timeout: 15_000 })
    await ship.hover()
    await expect(page.getByRole('tooltip').filter({ hasText: 'MMSI: 503123456' })).toHaveText(/MMSI: 503123456\s*Speed: 6 m\/s\s*TurnRate: 1/)
    await shot(page, 'ais-vessel')
  } finally {
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    server.close()
  }
})
