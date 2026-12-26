/** What the app may and may not do on the computer, and the websites it shows. */
import { createServer, type Server } from 'node:http'
import { expect, go, openSetup, shot, SMOKE, test } from './app.ts'

let site: Server
let url = ''
test.beforeAll(async () => {
  site = createServer((q, r) => r.setHeader('Content-Type', 'text/html').end(`<!doctype html><title>${q.url}</title><h1>A tool</h1><a id=out href="http://example.invalid/">out</a><script>window.asked = q => navigator.permissions.query({name: q}).then(p => p.state, e => String(e))</script>`))
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
  url = `http://127.0.0.1:${(site.address() as { port: number }).port}/`
})
test.afterAll(() => void site.close())

test('only the interface gets what it needs, and only that', SMOKE, async ({ started: { page } }) => {
  const ask = (name: string) => page.evaluate((n) => navigator.permissions.query({ name: n as PermissionName }).then((p) => p.state, String), name)
  expect(await ask('camera')).toBe('granted')
  expect(await ask('geolocation')).toBe('denied')
  expect(await ask('notifications')).toBe('denied')
  expect(await page.evaluate(() => window.open('https://example.invalid/'))).toBeNull()
})

test('a website is shown in a view of its own that can reach nothing of the app', async ({ started }) => {
  await started.stop()
  // a new one, with the site in the place of the flasher
  const { launch } = await import('./app.ts')
  const { app, page, stop } = await launch(started.userData, '', { env: { TGCS_WEB_TOOLS: JSON.stringify({ titanlrs: url, backpack: 'http://127.0.0.1:9/' }) } })
  try {
    await openSetup(page)
    await page.getByRole('button', { name: 'TitanLRS' }).click()
    const view = () => app.evaluate(({ BrowserWindow }) => {
      const v = BrowserWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView | undefined
      return v && { visible: v.getVisible(), bounds: v.getBounds(), title: v.webContents.getTitle(), url: v.webContents.getURL() }
    })
    await expect.poll(async () => (await view())?.visible).toBe(true)
    const shown = (await view())!
    expect(shown.url).toBe(url)
    expect(shown.bounds.width).toBeGreaterThan(400)
    const inside = (code: string) => app.evaluate(({ BrowserWindow }, c) => (BrowserWindow.getAllWindows()[0]!.contentView.children.at(-1) as Electron.WebContentsView).webContents.executeJavaScript(c) as Promise<unknown>, code)
    expect(await inside('typeof require + typeof process')).toBe('undefinedundefined')
    expect(await inside('asked("camera")')).toBe('denied')
    expect(await inside('asked("geolocation")')).toBe('denied')
    // it goes nowhere else
    await inside('out.click()')
    await new Promise((r) => setTimeout(r, 300))
    expect((await view())!.url).toBe(url)
    await page.getByRole('button', { name: 'Backpack' }).click()
    await expect(page.getByText('No answer from 127.0.0.1.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    await shot(page, 'web-tools-unreachable')
  } finally {
    await stop()
  }
})

test('each Web Tool opens its own site, and one that asks for a device is given only what is chosen', async ({ started }) => {
  await started.stop()
  const { launch } = await import('./app.ts')
  const tools = { am32: 'AM32', titanlrs: 'TitanLRS', backpack: 'Backpack', edgetx: 'EdgeTX Buddy' }
  const { app, page, stop } = await launch(started.userData, '', { env: { TGCS_WEB_TOOLS: JSON.stringify(Object.fromEntries(Object.keys(tools).map((k) => [k, url + k]))) } })
  const front = <T>(code?: string) => app.evaluate(({ BrowserWindow }, c) => {
    const v = (BrowserWindow.getAllWindows()[0]!.contentView.children as Electron.WebContentsView[]).find((x) => x !== undefined && 'webContents' in x && x.getVisible() && x.webContents.getURL().startsWith('http'))
    return c ? v?.webContents.executeJavaScript(c, true) as Promise<unknown> : v?.webContents.getURL()
  }, code) as Promise<T>
  try {
    await openSetup(page)
    for (const [id, name] of Object.entries(tools)) {
      await page.getByRole('button', { name, exact: true }).click()
      if (id === 'am32') {
        await expect(page.getByRole('alertdialog')).toContainText('Disconnect TitanGCS from the vehicle before using the AM32 configurator.')
        await page.getByRole('button', { name: 'OK', exact: true }).click()
      }
      // the site alone: no title over it, and no buttons
      await expect(page.getByRole('group', { name, exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Open in the browser' })).toHaveCount(0)
      await expect.poll(() => front<string>(), name).toBe(url + id)
    }
    // told no, the site gets nothing
    for (const [name, kind] of [['TitanLRS', 'serial'], ['EdgeTX Buddy', 'usb']] as const) {
      await page.getByRole('button', { name, exact: true }).click()
      await expect.poll(() => front<string>()).toBe(url + (kind === 'usb' ? 'edgetx' : 'titanlrs'))
      const asked = front<string>(`navigator.${kind}.${kind === 'usb' ? "requestDevice({ filters: [] })" : 'requestPort()'}.then(() => 'given', (e) => e.name)`)
      const ask = page.getByRole('dialog', { name: `${name} asks for a device` })
      await expect(ask).toBeVisible()
      await ask.getByRole('button', { name: 'Close' }).click()
      expect(await asked).toBe('NotFoundError')
    }
  } finally {
    await stop()
  }
})

test.describe('beside Titan Planner', () => {
  test('a start does not ask for its settings; SETTINGS imports them', async () => {
    const { launch } = await import('./app.ts')
    const { mkdir, mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const userData = await mkdtemp(join(tmpdir(), 'tgcs-e2e-'))
    const theirs = join(userData, 'Mission Planner')
    await mkdir(join(theirs, 'param'), { recursive: true })
    const config = '<?xml version="1.0"?><Config><distunits>Feet</distunits><speedunits>knots</speedunits></Config>'
    await writeFile(join(theirs, 'config.xml'), config)
    await writeFile(join(theirs, 'param', 'quad.param'), 'A,1\n')
    await writeFile(join(userData, 'settings.json'), JSON.stringify({ offline: 'True', always_fullscreen: 'False', MainMaximised: 'Normal' }))
    const running = await launch(userData, '')
    try {
      const { page } = running
      await page.locator('.app').waitFor()
      await page.waitForTimeout(1000)
      await expect(page.getByRole('alertdialog')).toHaveCount(0)
      await running.app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] }) }, theirs)
      await go(page, 'SETTINGS')
      await page.getByRole('button', { name: 'Import from Titan Planner…' }).click()
      await expect(page.getByRole('alertdialog')).toContainText('Import 2 settings')
      await shot(page, 'import')
      await page.getByRole('button', { name: 'Import', exact: true }).click()
      await expect(page.getByRole('alertdialog')).toContainText('2 settings and 1 file were imported.')
      await running.stop()
      const settings = JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>
      expect(settings).toMatchObject({ distunits: 'Feet' })
      expect(await readFile(join(userData, 'TitanGCS', 'param', 'quad.param'), 'utf8')).toBe('A,1\n')
      expect(await readFile(join(theirs, 'config.xml'), 'utf8')).toBe(config)
    } finally {
      await running.stop().finally(() => rm(userData, { recursive: true, force: true }))
    }
  })
})

test.describe('updates', () => {
  const body = 'x'.repeat(200_000)
  let host: Server
  let address = ''
  test.beforeAll(async () => {
    const { createHash } = await import('node:crypto')
    const hash = createHash('sha256').update(body).digest('hex')
    const names = ['T-99.0.0-mac-arm64.zip', 'T-99.0.0-mac-x64.zip', 'T-99.0.0-win-x64-setup.exe', 'T-99.0.0-linux-x86_64.AppImage']
    const files: Record<string, string> = { 'version.txt': '99.0.0\n', 'ChangeLog.txt': 'TitanGCS\n* Older (1111111)\n* Newer (2222222)\n', 'checksums.txt': names.map((n) => `${hash}  ${n}\n`).join(''), ...Object.fromEntries(names.map((n) => [n, body])) }
    host = createServer((q, r) => {
      const file = files[/^\/latest\/download\/(.+)$/.exec(q.url ?? '')?.[1] ?? '']
      if (file === undefined) r.writeHead(404).end()
      else r.end(file)
    })
    await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
    address = `http://127.0.0.1:${(host.address() as { port: number }).port}`
  })
  test.afterAll(() => void host.close())

  test('without an address it says so', async ({ started: { page } }) => {
    await go(page, 'SETTINGS')
    await page.getByRole('button', { name: 'Check for Updates' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('This build has no address to get updates from')
  })
  // run from its build and not from a package, Electron gives its own version as the app's, so the new one is far above it
  test('a new version is shown with its changes, downloaded, and not installed by a copy that cannot', SMOKE, async ({ started, relaunch }) => {
    await started.stop()
    const { readFile, writeFile } = await import('node:fs/promises')
    const file = `${started.userData}/settings.json`
    await writeFile(file, JSON.stringify({ ...(JSON.parse(await readFile(file, 'utf8')) as object), update_url: address, beta_updates: 'False' }))
    const { app, page } = await relaunch()
    await app.evaluate(({ shell }) => { shell.showItemInFolder = () => undefined })
    await go(page, 'SETTINGS')
    await page.getByRole('button', { name: 'Check for Updates' }).click()
    await expect(page.getByText('TitanGCS 99.0.0 is available')).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: /^(Newer|Older)$/ })).toHaveText(['Newer', 'Older'])
    await shot(page, 'update')
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(page.getByRole('alertdialog')).toContainText("can't replace itself")
  })
})
