/** Links of every kind, opened as a person does, through the real link host: made-up vehicles on this computer's own ports. */
import { createSocket } from 'node:dgram'
import { createServer, type Socket } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import { addLink, closedPort, expect, keepOutput, launch, shot, test, SMOKE } from './app.ts'

const heartbeat = (armed = false) => Buffer.from(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: armed ? 81 | 128 : 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 }))
/** A TCP vehicle that says it is there, and nothing else. */
async function vehicle(armed = false): Promise<{ port: number; heard: () => Buffer; forget(): void; drop(): void; stop(): void }> {
  const sockets = new Set<Socket>()
  let heard = Buffer.alloc(0)
  const server = createServer((s) => {
    sockets.add(s)
    s.on('data', (d: Buffer) => (heard = Buffer.concat([heard, d]))).on('error', () => undefined).on('close', () => sockets.delete(s))
  })
  const timer = setInterval(() => sockets.forEach((s) => s.write(heartbeat(armed))), 200)
  const port = await closedPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  const drop = () => sockets.forEach((s) => s.destroy())
  return { port, heard: () => heard, forget: () => void (heard = Buffer.alloc(0)), drop, stop: () => {
    clearInterval(timer)
    drop()
    server.close()
  } }
}
const chip = (page: Page) => page.locator('.top .chip.conn')
const link = (page: Page) => page.locator('.lcard')
const connected = async (page: Page) => {
  await expect(link(page).getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('progressbar', { name: /^Connecting to/ })).toHaveCount(0, { timeout: 20_000 })
}
test.use({ query: '' })

test('a link that was lost says why, and is dismissed or opened again', SMOKE, async ({ started: { page } }) => {
  const v = await vehicle()
  try {
    await chip(page).click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await shot(page, 'connection-options')
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${v.port}`)
    await connected(page)
    v.drop()
    await expect(link(page)).toContainText('closed by the other end')
    await link(page).getByRole('button', { name: 'Connect' }).click()
    await connected(page)
    v.drop()
    await link(page).getByRole('button', { name: 'Dismiss' }).click()
    await expect(link(page)).toHaveCount(0)
    // the last port again, by its key
    await page.keyboard.press('F12')
    await connected(page)
    await page.keyboard.press('F12')
    await expect(link(page)).toHaveCount(0)
  } finally {
    v.stop()
  }
})

test.describe('the command line', () => {
  test('connects, and a second start of the app opens what it was given', SMOKE, async () => {
    const v = await vehicle()
    const userData = await mkdtemp(join(tmpdir(), 'tgcs-e2e-'))
    const settings = { offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal', TCP_host: '127.0.0.1', TCP_port: String(v.port), plan_cards_open: 'True' }
    await writeFile(join(userData, 'settings.json'), JSON.stringify(settings))
    await writeFile(join(userData, 'nothing.xyz'), '')
    const started = await launch(userData, '', { args: ['-port', 'TCP', '-baud', '0'] })
    const { app, page, stop } = started
    try {
      await expect.poll(() => v.heard().length, { timeout: 15_000 }).toBeGreaterThan(0)
      await expect(page.locator('dialog')).toContainText('Connecting to TCP')
      const second = (args: string[]) => app.evaluate(({ app: a }, [x, folder]) => a.emit('second-instance', {}, [], '', { args: x, folder }), [args, userData] as const)
      await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
      await writeFile(join(userData, 'field.waypoints'), 'QGC WPL 110\n0\t1\t0\t16\t0\t0\t0\t0\t-35.36\t149.16\t584\t1\n1\t0\t3\t16\t0\t0\t0\t0\t-35.361\t149.161\t100\t1\n')
      await writeFile(join(userData, 'quad.param'), 'ATC_RAT_RLL_P,0.135\nFRAME_CLASS,1\n')
      await second(['field.waypoints'])
      await expect(page.getByRole('main', { name: 'PLAN' })).toBeVisible()
      await expect(page.getByLabel('Lat of 1')).toHaveValue('-35.361')
      await expect(page.getByRole('alertdialog')).toContainText('Reset Home')
      await page.keyboard.press('Escape')
      await second(['quad.param'])
      await expect(page.getByText('ATC_RAT_RLL_P').first()).toBeVisible()
      await second(['nothing.xyz'])
      await expect(page.locator('dialog')).toContainText('nothing.xyz')
    } catch (e) {
      await keepOutput(started, test.info())
      throw e
    } finally {
      await stop().finally(() => rm(userData, { recursive: true, force: true }))
      v.stop()
    }
  })
})

/** Web Bluetooth with one radio in the air: main hears of it as from Chromium, and the page gets a radio that is this test's. */
async function radio(app: ElectronApplication, page: Page): Promise<{ say(b: Buffer): Promise<void>; heard(): Promise<number> }> {
  await page.evaluate(() => {
    const notify = Object.assign(new EventTarget(), { value: undefined as DataView | undefined, startNotifications: () => Promise.resolve() })
    const state = { wrote: 0, choose: (_id: string) => undefined as unknown }
    const device = Object.assign(new EventTarget(), {
      id: 'radio-1', name: 'ELRS TX',
      gatt: {
        connect: () => Promise.resolve({ getPrimaryService: () => Promise.resolve({ getCharacteristic: (c: string) => Promise.resolve(c.startsWith('6e400003') ? notify : { writeValueWithResponse: (d: Uint8Array) => {
          state.wrote += d.length
          return Promise.resolve()
        } }) }) }),
        disconnect: () => device.dispatchEvent(new Event('gattserverdisconnected')),
      },
    })
    Object.defineProperty(navigator, 'bluetooth', { value: {
      getAvailability: () => Promise.resolve(true),
      requestDevice: () => new Promise((done, fail) => (state.choose = (id) => (id ? done(device) : fail(new Error('none'))))),
    } })
    Object.assign(window, { testRadio: { state, say: (b: number[]) => {
      notify.value = new DataView(Uint8Array.from(b).buffer)
      notify.dispatchEvent(new Event('characteristicvaluechanged'))
    } } })
  })
  type Test = { testRadio: { state: { wrote: number; choose(id: string): void }; say(b: number[]): void } }
  return {
    say: (b) => page.evaluate((x) => (window as unknown as Test).testRadio.say(x), [...b]),
    heard: () => page.evaluate(() => (window as unknown as Test).testRadio.state.wrote),
    ...{ app },
  }
}
test('a Bluetooth radio is found, chosen and flown through', async ({ started: { app, page } }) => {
  const r = await radio(app, page)
  await chip(page).click()
  await page.getByRole('button', { name: 'Add link' }).click()
  await page.getByRole('menuitem', { name: /^Bluetooth/ }).click()
  await expect(page.getByText('Looking for radios…')).toBeVisible()
  await app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]!
    webContents.emit('select-bluetooth-device', { preventDefault: () => undefined }, [{ deviceId: 'radio-1', deviceName: 'ELRS TX' }], (id: string) =>
      void webContents.executeJavaScript(`testRadio.state.choose(${JSON.stringify(id)})`))
  })
  const timer = setInterval(() => void r.say(heartbeat()).catch(() => undefined), 200)
  try {
    await page.getByRole('button', { name: 'Connect to ELRS TX' }).click()
    await expect.poll(r.heard, { timeout: 15_000 }).toBeGreaterThan(0)
    await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
  } finally {
    clearInterval(timer)
  }
})

test('a board that was unplugged gives way to the next vehicle; one that was armed does not', async ({ started: { page } }) => {
  const [first, second, third] = [await vehicle(), await vehicle(), await vehicle(true)]
  try {
    await chip(page).click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${first.port}`)
    await connected(page)
    first.stop()
    await expect(link(page).getByRole('button', { name: 'Dismiss' })).toBeVisible()
    await addLink(page, 'TCP', `127.0.0.1:${second.port}`)
    // the lost one goes once the new one is there: both show for a moment
    await expect.poll(async () => (await link(page).allInnerTexts()).map((t) => t.includes(String(second.port)))).toEqual([true])
    await expect(page.locator('.vcard')).toHaveCount(1)
    await expect(page.locator('.vcard')).toContainText('Active')
    await link(page).getByRole('button', { name: 'Disconnect' }).click()
    await expect(link(page)).toHaveCount(0)

    await addLink(page, 'TCP', `127.0.0.1:${third.port}`)
    await connected(page)
    await expect(page.locator('.vcard')).toContainText('Armed')
    third.stop()
    await expect(link(page).getByRole('button', { name: 'Dismiss' })).toBeVisible()
    await addLink(page, 'TCP', `127.0.0.1:${second.port}`)
    await expect(link(page)).toHaveCount(2)
    await expect(page.locator('.vcard.active')).toContainText('Link lost')
  } finally {
    for (const v of [first, second, third]) v.stop()
  }
})

test('UDP and TCP at once, and one that was added can be taken away', async ({ started: { page } }) => {
  const v = await vehicle(), port = await closedPort()
  const s = createSocket('udp4')
  const timer = setInterval(() => s.send(heartbeat(), port, '127.0.0.1', () => undefined), 200)
  try {
    await chip(page).click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${v.port}`)
    await expect(link(page)).toHaveCount(1)
    await page.getByRole('button', { name: 'Add link' }).click()
    await page.getByRole('menuitem', { name: /^WebSocket/ }).click()
    const card = page.getByRole('region', { name: 'New WebSocket link' })
    await expect(card.getByRole('button', { name: 'Connect by WebSocket' })).toBeDisabled()
    await card.getByRole('button', { name: 'Remove' }).click()
    await expect(card).toHaveCount(0)
    await expect(link(page)).toHaveCount(1)
    await addLink(page, 'UDP', port)
    await expect(link(page)).toHaveCount(2)
    await expect(link(page).getByRole('button', { name: 'Disconnect' })).toHaveCount(2)
    await expect(page.locator('.newlink')).toHaveCount(0) // what connected is among the links
    // one that waits has one card, which says how it goes; called off, it is in the list again and nothing has failed
    const silent = await closedPort(), waits = link(page).filter({ hasText: `UDP ${silent}` })
    await addLink(page, 'UDP', silent)
    await expect(waits).toContainText('Trying to connect')
    await expect(waits).toHaveCount(1)
    await waits.getByRole('button', { name: 'Cancel' }).click()
    await expect(waits).toHaveCount(0)
    await expect(page.locator('.newlink')).toHaveCount(1)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  } finally {
    clearInterval(timer)
    s.close()
    v.stop()
  }
})

test('UDP: listens, and connects to the first to speak', SMOKE, async ({ started: { page } }) => {
  const port = await closedPort()
  const s = createSocket('udp4')
  const timer = setInterval(() => s.send(heartbeat(), port, '127.0.0.1', () => undefined), 200)
  try {
    await chip(page).click()
    await addLink(page, 'UDP', port)
    await expect(page.locator('dialog, .lcard').first()).toContainText(`UDP ${port}`)
    await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
  } finally {
    clearInterval(timer)
    s.close()
  }
})

test('Ctrl+T connects without asking for the parameters', SMOKE, async ({ started: { page } }) => {
  const v = await vehicle()
  try {
    await chip(page).click()
    await addLink(page, 'TCP', `127.0.0.1:${v.port}`)
    // this one asks: the vehicle never answers, and it is given up
    const asks = () => ['PARAM_REQUEST_LIST', '@PARAM'].some((x) => v.heard().includes(x)) || v.heard().some((_, i, b) => (b[i] === 0xfd && b[i + 7] === 21 && b[i + 8] === 0) || (b[i] === 0xfe && b[i + 5] === 21))
    await expect.poll(asks, { timeout: 20_000 }).toBe(true)
    await page.locator('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(link(page)).toHaveCount(0)
    v.forget()
    await page.keyboard.press('ControlOrMeta+t')
    await connected(page)
    expect(asks()).toBe(false)
  } finally {
    v.stop()
  }
})
