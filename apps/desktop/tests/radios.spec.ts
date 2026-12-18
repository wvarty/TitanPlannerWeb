import { createServer, type Socket } from 'node:net'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { FakeRadio, ihex } from '../../../packages/core/test/sik/fake-radio.ts'
import { expect, openSetup, shot, test } from './app.ts'

test.use({ query: '' })
const open = async (page: Page, title: string) => {
  await openSetup(page)
  await page.getByRole('button', { name: title, exact: true }).click()
}
async function serve(on: (s: Socket) => void) {
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    on(s)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { address: `127.0.0.1:${(server.address() as { port: number }).port}`, stop: () => {
    sockets.forEach((s) => s.destroy())
    server.close()
  } }
}
const pick = async (page: Page, address: string) => {
  await page.getByRole('combobox', { name: 'Port' }).click()
  await page.getByRole('option', { name: 'A TCP address' }).click()
  await page.getByRole('textbox', { name: 'Address and port' }).fill(address)
}

test('loads, copies, saves and reprograms a pair of SiK radios', async ({ started: { app, page, userData } }) => {
  test.setTimeout(120_000)
  const local = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP'), remote = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP')
  local.remote = remote
  remote.regs.get('S3')!.value = 26
  // over TCP there is no speed, so its bootloader listens at any
  Object.defineProperty(local, 'portBaud', { get: () => (local.mode === 'bootloader' ? 115200 : 57600), set: () => undefined })
  const server = await serve((s) => {
    local.out = (b) => void s.write(b)
    s.on('data', (d) => local.take(new Uint8Array(d)))
  })
  try {
    await open(page, 'Sik Radio')
    await expect(page.getByRole('button', { name: 'Load Settings' })).toBeDisabled()
    await pick(page, server.address)
    await page.getByRole('button', { name: 'Load Settings' }).click()
    const table = page.getByRole('table', { name: 'Settings of the radios' })
    const net = table.getByRole('row', { name: /^Net ID/ })
    await expect(net).toContainText('Must match', { timeout: 30_000 })
    await shot(page, 'sik')
    const id = page.getByRole('spinbutton', { name: 'Net ID, local' })
    await id.fill('77')
    await id.blur()
    await page.getByRole('button', { name: 'Copy to Remote' }).click()
    await expect(page.getByRole('spinbutton', { name: 'Net ID, remote' })).toHaveValue('77')
    await expect(net).not.toContainText('Must match')
    expect([local, remote].map((r) => r.regs.get('S3')!.value)).toEqual([25, 26])
    await page.getByRole('button', { name: 'Save Settings' }).click()
    const told = page.getByRole('alertdialog')
    await expect(told).toContainText('Saved. The radios restart', { timeout: 30_000 })
    expect([local, remote].map((r) => r.regs.get('S3')!.value)).toEqual([77, 77])
    await told.getByRole('button', { name: 'OK' }).click()

    const file = join(userData, 'radio.ihx')
    await writeFile(file, ihex(new TextEncoder().encode('HM-TRP'.padEnd(300, '.'))))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    await page.getByRole('button', { name: 'Upload From a File...' }).click()
    await expect(told).toContainText('Write radio.ihx to the radio', { timeout: 30_000 })
    expect(local.erased).toBe(false)
    await told.getByRole('button', { name: 'Write firmware' }).click()
    await expect(told).toContainText('The firmware is written.', { timeout: 30_000 })
    expect(local.flash.size).toBe(300)
  } finally {
    server.stop()
  }
})
test("doesn't save one radio's settings to another that is picked after", async ({ started: { page } }) => {
  const radios = [25, 40].map((id) => {
    const r = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP')
    r.regs.get('S3')!.value = id
    return r
  })
  const servers = await Promise.all(radios.map((r) => serve((s) => {
    r.out = (b) => void s.write(b)
    s.on('data', (d) => r.take(new Uint8Array(d)))
  })))
  try {
    await open(page, 'Sik Radio')
    await pick(page, servers[0]!.address)
    await page.getByRole('button', { name: 'Load Settings' }).click()
    const id = page.getByRole('spinbutton', { name: 'Net ID, local' })
    await expect(id).toHaveValue('25', { timeout: 30_000 })
    await id.fill('77')
    await id.blur()
    await expect(page.getByRole('button', { name: 'Save Settings' })).toBeEnabled()
    await page.getByRole('textbox', { name: 'Address and port' }).fill(servers[1]!.address)
    await expect(page.getByRole('button', { name: 'Save Settings' })).toBeDisabled()
    await page.getByRole('button', { name: 'Load Settings' }).click()
    await expect(id).toHaveValue('40', { timeout: 30_000 })
  } finally {
    servers.forEach((s) => { s.stop() })
  }
})
test('is a terminal on a port, with what was typed before', async ({ started: { page } }) => {
  const got: string[] = []
  const server = await serve((s) => s.on('data', (d) => {
    const t = d.toString()
    got.push(t)
    s.write(t === '\r' ? 'NuttShell (NSH)\r\nnsh> \x1b[K' : `${t.trim()}\r\nnx\x08sh: done\r\nnsh> `)
  }))
  try {
    await open(page, 'Terminal')
    await expect(page.getByRole('textbox', { name: 'Command' })).toBeDisabled()
    await pick(page, server.address)
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    const log = page.getByRole('log', { name: 'Terminal' })
    await expect(log).toHaveText(/NuttShell \(NSH\)\s+nsh>/)
    const line = page.getByRole('textbox', { name: 'Command' })
    await line.fill('ver all')
    await line.press('Enter')
    await expect(log).toContainText('nsh: done')
    await line.press('ArrowUp')
    await expect(line).toHaveValue('ver all')
    expect(got).toEqual(['\r', 'ver all\r'])
    await shot(page, 'terminal')
    // leaving only closes it: TP sends "reboot" too
    await page.getByRole('button', { name: 'Disconnect' }).click()
    await expect(log).toContainText('Closed')
    expect(got).toHaveLength(2)
  } finally {
    server.stop()
  }
})
test('shows the Bluetooth, ESP8266 and Advanced pages with what they need', async ({ started: { page } }) => {
  await open(page, 'Bluetooth Setup')
  await expect(page.getByText("Pick the module's port first.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save Settings' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'ESP8266 Setup', exact: true })).toHaveAttribute('data-tip', /Connect to a vehicle/)
  await page.getByRole('button', { name: 'Tools', exact: true }).first().click()
  await page.getByRole('button', { name: 'All Tools' }).click()
  await expect(page.getByRole('dialog', { name: 'Tools' })).toBeVisible()
})
