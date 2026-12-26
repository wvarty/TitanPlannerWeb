/** The app in Chrome as it is served: what a browser has, what it doesn't, and that the files of a flight are there after it. */
import { encodeV2 } from '@tpn/core/mavlink/frame.ts'
import type { AddressInfo } from 'node:net'
import { WebSocketServer } from 'ws'
import { addWebSocket, expect, shot, test } from './app.ts'

const heartbeat = () => encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 })
/** Says it is there, and nothing else. */
async function vehicle() {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await new Promise((done) => server.once('listening', done))
  const timer = setInterval(() => server.clients.forEach((c) => c.send(heartbeat())), 200)
  let connections = 0
  server.on('connection', () => connections++)
  const drop = () => server.clients.forEach((c) => c.terminate())
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, drop, connections: () => connections, stop: () => {
    clearInterval(timer)
    drop()
    server.close()
  } }
}

test('a theme of one’s own, put in the themes folder', async ({ app: { page, errors } }) => {
  await page.getByRole('button', { name: 'SETTINGS', exact: true }).click()
  const theme = page.getByRole('combobox', { name: 'Theme', exact: true })
  await expect(theme).toBeVisible()
  await page.getByRole('button', { name: 'Open Folder' }).click()
  const files = page.getByRole('dialog', { name: 'Files in this browser' })
  await expect(files.getByText('theme.schema.json')).toBeVisible()
  await page.evaluate(async () => {
    const folder = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('TitanPlanner')).getDirectoryHandle('themes')
    const out = await (await folder.getFileHandle('my-own.json', { create: true })).createWritable()
    await out.write(JSON.stringify({ version: 1, name: 'My Own', extends: 'td' }))
    await out.close()
  })
  await page.keyboard.press('Escape')
  await expect(files).toHaveCount(0)
  await theme.click()
  await page.getByRole('option', { name: 'My Own' }).click()
  await expect(theme).toHaveText(/My Own/)
  await shot(page, 'theme')
  expect(errors).toEqual([])
})

test('only what a browser can do is offered', async ({ app: { page, errors } }) => {
  await expect(page.locator('.rail button', { hasText: 'SITL' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Scripts' })).toHaveCount(0)
  await page.locator('.top .chip.conn').click()
  await expect(page.getByRole('button', { name: 'Add a Serial Port…' })).toBeVisible()
  await expect(page.getByText('UDP and TCP links need the desktop app.')).toBeVisible()
  await page.getByRole('button', { name: 'Add link' }).click()
  await expect(page.getByRole('menuitem')).toHaveText([/^WebSocket/, /^Bluetooth/])
  await page.getByRole('menuitem', { name: 'WebSocket' }).click()
  await expect(page.getByLabel('WebSocket address')).toBeVisible()
  await shot(page, 'connection')
  await page.getByRole('button', { name: 'TOOLS' }).click()
  await expect(page.getByRole('button', { name: 'Open: Log Index' })).toBeVisible()
  for (const name of ['SSH Terminal', 'Web Server', 'Support Proxy', 'GPS Serial Passthrough', 'VLC Stream']) await expect(page.getByRole('button', { name: `: ${name}` })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'HELP' }).click()
  await expect(page.getByRole('heading', { name: 'Help' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check for Updates' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the first visit says what the browser version can’t do, once', async ({ app: { page, url, errors } }) => {
  // the installer's address is GitHub's to say: not asked for in a test
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: { assets: ['-mac-arm64.dmg', '-win-x64-setup.exe', '-linux-x86_64.AppImage'].map((end) => ({ name: `T${end}`, browser_download_url: `https://example.com/T${end}` })) } }))
  await page.goto(url)
  const notice = page.getByRole('dialog', { name: 'Welcome to Titan Planner Web' })
  await expect(notice.getByText('SITL', { exact: true })).toBeVisible()
  await expect(notice.getByRole('link', { name: /^Download/ })).toHaveAttribute('href', /example\.com\/T-|releases\/tag\/development-build/)
  await page.waitForTimeout(400) // it has come in
  await shot(page, 'browser-notice')
  // left alone it comes again; dismissed it doesn't
  await page.reload()
  await notice.getByRole('button', { name: 'Continue in Browser' }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await page.getByRole('navigation', { name: 'Screens' }).waitFor()
  await page.waitForTimeout(500)
  await expect(notice).toHaveCount(0)
  expect(errors).toEqual([])
})

test('tiles are answered by the page, not the server', async ({ app: { page, url } }) => {
  // no such provider: the services say so, and the server has no /tile at all
  const r = await page.evaluate(async () => {
    const a = await fetch('/tile/None/1/0/0')
    return { status: a.status, csp: a.headers.get('content-security-policy'), controlled: navigator.serviceWorker.controller !== null }
  })
  expect(r.controlled).toBe(true)
  expect([404, 502]).toContain(r.status)
  expect(await page.evaluate(() => fetch('/nothing-here').then((a) => a.status))).toBe(404)
  expect((await fetch(`${url}tile/None/1/0/0`)).status).toBe(404)
})

test('settings are kept, and shared between tabs', async ({ app: { page, url } }) => {
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.waitForFunction(() => localStorage.getItem('tpn:settings')?.includes('light'))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const other = await page.context().newPage()
  await other.goto(`${url}?quiet=1`)
  await other.getByRole('button', { name: 'Use the dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('a vehicle by WebSocket: its log, a window of its own, and the link when it is lost', async ({ app: { page, errors } }) => {
  const v = await vehicle()
  try {
    await page.locator('.top .chip.conn').click()
    await page.getByRole('button', { name: 'Connection Options…' }).click()
    await expect(page.getByRole('region', { name: /^(Network discovery|Connect automatically)$/ })).toHaveCount(0)
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addWebSocket(page, v.url)
    await page.getByRole('button', { name: 'Connect by WebSocket' }).click()
    await expect(page.locator('.lcard').getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 20_000 })

    // in the page, where the desktop app gives it a window of its own; and out of it when asked
    await page.getByRole('button', { name: 'Link Stats' }).click()
    const stats = page.getByRole('dialog', { name: 'Link Stats' })
    await expect(stats.getByText('Packets/s').first()).toBeVisible()
    await shot(page, 'link-stats')
    const [own] = await Promise.all([page.waitForEvent('popup'), stats.getByRole('button', { name: /pop out/i }).click()])
    await expect(own.getByText('Packets/s').first()).toBeVisible()
    await expect(stats).toHaveCount(0)
    await own.close()

    // it was dropped, and is opened again by itself
    const before = v.connections()
    v.drop()
    await expect.poll(v.connections, { timeout: 15_000 }).toBeGreaterThan(before)
    await page.locator('.lcard').getByRole('button', { name: 'Disconnect' }).click()
    await expect(page.locator('.lcard')).toHaveCount(0)

    // the log of it, in the browser's storage
    await page.getByRole('tab', { name: 'Logs' }).click()
    await page.getByRole('button', { name: 'Open Log Folder' }).click()
    const files = page.getByRole('dialog', { name: 'Files in this browser' })
    await expect(files.getByText(/\.tlog$/).first()).toBeVisible()
    await shot(page, 'folder')
    const [got] = await Promise.all([page.waitForEvent('download'), files.getByRole('button', { name: /^Download .*\.tlog$/ }).first().click()])
    expect(got.suggestedFilename()).toMatch(/\.tlog$/)
    expect(errors).toEqual([])
  } finally { v.stop() }
})

test('a file that is picked is opened by the workers too', async ({ app: { page } }) => {
  // Chrome's own window can't be driven: this stands for it, with a file as it gives them
  await page.evaluate(async () => {
    const at = await (await navigator.storage.getDirectory()).getFileHandle('picked.param', { create: true })
    const out = await at.createWritable()
    await out.write('NOT_A_LOG,1\n')
    await out.close()
    Object.assign(window, { showOpenFilePicker: async () => [at] })
  })
  await page.getByRole('button', { name: 'TOOLS' }).click()
  await page.getByRole('button', { name: 'Open: Log Browse' }).click()
  await page.getByRole('button', { name: 'Load A Log' }).click()
  // the services have read it, and say what it is not
  await expect(page.getByRole('dialog').filter({ hasText: 'picked.param' }).first()).toBeVisible()
  await shot(page, 'picked')
})
