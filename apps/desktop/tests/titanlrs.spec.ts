/**
 * TitanLRS's TX and receiver beside a vehicle on one link: the Connection panel shows them with the link, not among the
 * vehicles, the plane is the one chosen though they are heard first, and a person can choose one for its parameters. The radios answer as
 * TitanLRS's MavParamServer: HEARTBEAT with MAV_AUTOPILOT_INVALID and "TLRS" as its custom_mode, PARAM_VALUE for each.
 */
import { createSocket, type RemoteInfo } from 'node:dgram'
import { encodeV2, FrameParser, type MavMessageName, type MavMessages } from '@tpn/core/mavlink/index.ts'
import { closedPort, expect, shot, test } from './app.ts'

const TLRS = 0x544c5253
test.use({ query: '' })

test('a TitanLRS TX and receiver are shown with their link, and chosen from it for their parameters', async ({ started: { page } }) => {
  test.setTimeout(120_000)
  const port = await closedPort()
  const s = createSocket('udp4')
  let seq = 0, app: RemoteInfo | undefined
  const send = <N extends MavMessageName>(name: N, d: Partial<MavMessages[N]>, compid: number) =>
    s.send(Buffer.from(encodeV2(name, d, { sysid: 1, compid, seq: seq++ & 255 })), port, '127.0.0.1', () => undefined)
  const radios: Record<number, Record<string, number>> = { 241: { TX_POWER: 25, TX_PKT_RATE: 11, TX_ANT_MODE: 0 }, 68: { RX_SYSID: 255, RX_BAUD: 460800 } }
  const value = (compid: number, name: string) => {
    const all = radios[compid]!
    send('PARAM_VALUE', { param_id: name, param_value: all[name]!, param_type: 9, param_count: Object.keys(all).length, param_index: Object.keys(all).indexOf(name) }, compid)
  }
  const sets: { compid: number; name: string; value: number }[] = []
  const asked: number[] = []
  const parser = new FrameParser()
  s.on('message', (m, from) => {
    app = from
    for (const f of parser.push(new Uint8Array(m))) {
      const to = f.targetComponent ?? -1
      if (f.is('PARAM_REQUEST_LIST')) asked.push(to)
      if (!radios[to]) continue
      if (f.is('PARAM_REQUEST_LIST')) for (const n of Object.keys(radios[to]!)) value(to, n)
      if (f.is('PARAM_REQUEST_READ') && f.data.param_id in radios[to]!) value(to, f.data.param_id)
      if (f.is('PARAM_SET')) {
        sets.push({ compid: to, name: f.data.param_id, value: f.data.param_value })
        radios[to]![f.data.param_id] = f.data.param_value
        value(to, f.data.param_id)
      }
    }
  })
  await new Promise<void>((done) => s.bind(0, '127.0.0.1', done))
  let armed = false
  const timer = setInterval(() => {
    send('HEARTBEAT', { type: 0, autopilot: 8, custom_mode: TLRS, system_status: 4, mavlink_version: 3 }, 241)
    send('HEARTBEAT', { type: 0, autopilot: 8, custom_mode: TLRS, system_status: 4, mavlink_version: 3 }, 68)
    send('HEARTBEAT', { type: 1, autopilot: 3, base_mode: armed ? 81 | 128 : 81, custom_mode: 0, system_status: armed ? 4 : 3, mavlink_version: 3 }, 1)
  }, 250)
  try {
    await page.locator('.top .chip.conn').click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await page.getByLabel('UDP port to listen on').fill(String(port))
    await page.getByLabel('UDP port to listen on').press('Enter')
    const panel = page.getByRole('complementary', { name: 'Connection' })
    const card = panel.locator('.lcard').filter({ hasText: `UDP ${port}` })
    await expect(card.getByLabel('TitanLRS TX')).toBeVisible({ timeout: 20_000 })
    await expect(card.getByLabel('TitanLRS receiver')).toBeVisible()
    // one vehicle: the plane, chosen; the radios are the link's, not among the vehicles
    await expect(card).toContainText('Carries Fixed wing 1')
    await expect(panel.locator('.vcard')).toHaveCount(1)
    await expect(panel.locator('.vcard')).toContainText('Fixed wing')
    await expect(panel).toContainText('Commands go to Fixed wing')
    await shot(page, 'titanlrs-connection')

    // chosen from the link, for its parameters, as TP's vehicles are
    await card.getByLabel('TitanLRS TX').getByRole('button', { name: 'Switch To' }).click()
    await expect(panel).toContainText('Commands go to TitanLRS TX')
    await expect(card.getByLabel('TitanLRS TX')).toContainText('Active')
    await page.getByRole('button', { name: 'Close', exact: true }).first().click()
    // FLY's Params: CONFIG's Full Parameter List shows once a component's parameters have come, as in TP
    await page.getByRole('tab', { name: 'Params', exact: true }).click()
    // read on Switch To, with no Refresh
    const list = page.locator('.param-list.embedded')
    const grid = list.getByRole('grid', { name: 'Parameters' })
    await expect(grid.getByText('TX_POWER')).toBeVisible({ timeout: 15_000 })
    await expect(grid.getByText('RX_SYSID')).toHaveCount(0)
    expect(asked).toEqual([241])
    await shot(page, 'titanlrs-tx')

    await grid.getByText('TX_ANT_MODE').click()
    await page.keyboard.press('Enter')
    await page.keyboard.type('1')
    await page.keyboard.press('Enter')
    await list.getByRole('button', { name: 'Write Params' }).click()
    await expect.poll(() => sets, { timeout: 15_000 }).toEqual([{ compid: 241, name: 'TX_ANT_MODE', value: 1 }])
    expect(app).toBeDefined()

    // with the plane armed, a radio's settings may drop the link: asked first, and nothing sent when turned down
    armed = true
    await page.locator('.top .chip.conn').click()
    await expect(panel.locator('.vcard')).toContainText('Armed', { timeout: 10_000 })
    await page.getByRole('button', { name: 'Close', exact: true }).first().click()
    await grid.getByText('TX_POWER').click()
    await page.keyboard.press('Enter')
    await page.keyboard.type('50')
    await page.keyboard.press('Enter')
    await list.getByRole('button', { name: 'Write Params' }).click()
    const ask = page.getByRole('alertdialog', { name: 'Write Params' })
    await expect(ask).toContainText("Fixed wing on this link is armed. Writing the TitanLRS TX's parameters can drop the link.")
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(500)
    expect(sets).toHaveLength(1)
  } finally {
    clearInterval(timer)
    s.close()
  }
})
