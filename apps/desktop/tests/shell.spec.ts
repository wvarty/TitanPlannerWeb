import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication } from '@playwright/test'
import { addLink, call, closedPort, expect, launch, resize, shot, test } from './app.ts'

const popOut = ['desktop', 'window.popOut', { view: 'gallery', title: 'A title', width: 900, height: 700 }] as const

test.describe('isolation', () => {
  test('the page has no Node, no Electron and no way out', async ({ started: { app, page } }) => {
    expect(await page.evaluate(() => ['require', 'process', 'module', 'Buffer', 'electron', 'ipcRenderer'].filter((n) => n in window))).toEqual([])
    const preferences = await app.evaluate(({ BrowserWindow }) => {
      // getLastWebPreferences is not in the typings
      const p = (BrowserWindow.getAllWindows()[0]!.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences()
      return { contextIsolation: p['contextIsolation'], nodeIntegration: p['nodeIntegration'], sandbox: p['sandbox'], webSecurity: p['webSecurity'] }
    })
    expect(preferences).toEqual({ contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true })

    const before = page.url()
    expect(await page.evaluate(() => window.open('https://example.invalid/'))).toBeNull()
    await page.evaluate(() => {
      location.href = 'https://example.invalid/'
    })
    await page.waitForTimeout(200)
    expect(page.url()).toBe(before)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
    expect(await page.evaluate(() => Notification.requestPermission())).toBe('denied')
  })
})
test.describe('content policy', () => {
  test.use({ provokes: /inline script|127\.0\.0\.1:1/ })
  test('it refuses inline script and other origins', async ({ started: { page } }) => {
    const policy = await page.evaluate(async () => (await fetch(location.href)).headers.get('content-security-policy'))
    expect(policy).toContain("default-src 'none'")
    expect(policy).not.toContain('unsafe')
    expect(await page.evaluate(async () => {
      const s = document.createElement('script')
      s.textContent = 'window.ran = true'
      document.head.append(s)
      const blocked = await fetch('http://127.0.0.1:1/').then(() => false, () => true)
      return { ran: 'ran' in window, blocked }
    })).toEqual({ ran: false, blocked: true })
  })
})

test('the rail goes to each screen, and its keys do', async ({ started: { page } }) => {
  const rail = page.getByRole('navigation', { name: 'Screens' })
  // SETTINGS, the planner's own, is the button at its foot
  for (const name of ['PLAN', 'SETUP', 'SITL', 'HELP', 'SETTINGS', 'FLY']) {
    await rail.getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('main', { name })).toBeVisible()
    await expect(rail.locator('[aria-current=page]')).toHaveText(name)
    await expect(page.getByRole('main')).toHaveCount(1)
  }
  await page.keyboard.press('F3')
  await expect(page.getByRole('main', { name: 'PLAN' })).toBeVisible()
})

test.describe('the left bar with a vehicle there', () => {
  test.use({ query: 'fake=1' })
  test('the page has its room, and it comes in over it from the logo', async ({ started: { page } }) => {
    const bar = page.getByRole('navigation', { name: 'Screens' }), logo = page.getByRole('button', { name: 'Show the screens' }), main = page.getByRole('main', { name: 'FLY' })
    await expect(logo).toBeVisible()
    await expect(bar).toBeHidden()
    await expect.poll(async () => (await main.boundingBox())!.x).toBe(6)
    const width = (await main.boundingBox())!.width
    await logo.hover()
    await expect(bar).toBeVisible()
    await expect.poll(async () => (await bar.boundingBox())!.x).toBe(0)
    // over the page and see-through, not beside it
    expect((await main.boundingBox())!.width).toBe(width)
    const [ground, behind] = await bar.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).backdropFilter])
    expect(ground).toMatch(/^rgba\(.*0\.\d+\)$/)
    expect(behind).toContain('blur')
    await shot(page, 'left-bar-over')
    // on the way to a screen it stays
    await page.mouse.move(34, 200, { steps: 5 })
    await page.waitForTimeout(400)
    await expect(bar).toBeVisible()
    await bar.getByRole('button', { name: 'PLAN', exact: true }).click()
    await expect(page.getByRole('main', { name: 'PLAN' })).toBeVisible()
    await page.mouse.move(600, 400)
    await expect(bar).toBeHidden()
    // a mouse on its way past the logo does not call it
    await page.mouse.move(34, 20)
    await page.mouse.move(300, 20)
    await page.waitForTimeout(300)
    await expect(bar).toBeHidden()
    // the window's left edge calls it too
    await page.mouse.move(2, 400)
    await expect(bar).toBeVisible()
    await page.mouse.move(600, 400)
    await expect(bar).toBeHidden()
    // a press on the logo while it is there leaves it as it is
    await logo.hover()
    await expect(bar).toBeVisible()
    // it has come in: what runs from here on is another one
    await expect.poll(() => bar.evaluate((el) => el.getAnimations().length)).toBe(0)
    const moved = await bar.evaluateHandle((el) => {
      const count = { runs: 0 }
      el.addEventListener('transitionrun', (e) => { if (e.target === el) count.runs++ })
      return count
    })
    for (let i = 0; i < 3; i++) {
      await logo.click()
      await page.waitForTimeout(80)
    }
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    expect(await moved.evaluate((c) => c.runs)).toBe(0)
    await expect(bar).toBeVisible()
    await page.mouse.move(600, 400)
    await expect(bar).toBeHidden()
    // the bar's own rules leave the zoom's line alone
    await expect(page.getByRole('slider', { name: 'Zoom' }).first()).toBeVisible()
    // from the keyboard: a press on the logo, and Esc
    await logo.focus()
    await page.keyboard.press('Enter')
    await expect(bar).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bar).toBeHidden()
  })
  test('the Connection panel lies over the page', async ({ started: { page } }) => {
    const main = page.getByRole('main', { name: 'FLY' }), panel = page.getByRole('complementary', { name: 'Connection' })
    await expect.poll(async () => (await main.boundingBox())!.x).toBe(6)
    const before = await main.boundingBox()
    await page.locator('.conn').click()
    await expect(panel).toBeVisible()
    // once it has come in
    await expect.poll(async () => { const b = (await panel.boundingBox())!; return Math.round(b.x + b.width) }).toBe((await page.evaluate(() => innerWidth)) - 6)
    expect(await main.boundingBox()).toEqual(before)
    expect(await panel.evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur')
    await shot(page, 'connection-over')
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(panel).toHaveCount(0)
  })
  test('the Connection panel stays open while the page is used, until its own button is pressed', async ({ started: { app, page } }) => {
    const panel = page.getByRole('complementary', { name: 'Connection' }), chip = page.locator('.top .chip.conn')
    // the dot and the vehicle's name
    await expect(chip).toHaveText('Quadrotor')
    await chip.click()
    await expect(panel).toBeVisible()
    // a swarm is of more than one
    await expect(panel.getByRole('button', { name: 'Swarm' })).toHaveCount(0)
    // Link Stats opens in the page, and its button moves it to a window of its own
    await panel.getByRole('button', { name: 'Link Stats', exact: true }).click()
    const stats = page.getByRole('dialog', { name: 'Link Stats' })
    await expect(stats).toBeVisible()
    expect(app.windows()).toHaveLength(1)
    const opened = app.waitForEvent('window')
    await stats.getByRole('button', { name: /pop out/i }).click()
    await (await opened).close()
    await expect(stats).toHaveCount(0)
    await expect(panel).toBeVisible()
    // its menu, and what that adds
    await panel.getByRole('button', { name: 'Add link' }).click()
    await page.getByRole('menuitem', { name: /^UDP(?! client)/ }).click()
    await expect(panel.getByRole('region', { name: 'New UDP link' })).toBeVisible()
    await panel.getByRole('heading', { name: 'Connection' }).click()
    await expect(panel).toBeVisible()
    // a press on the page leaves it where it is
    await page.mouse.click(300, 400)
    await page.waitForTimeout(600)
    await expect(panel).toBeVisible()
    // its own button closes it and opens it, with what was added still there
    await chip.click()
    await expect(panel).toBeHidden()
    await chip.click()
    await expect(panel.getByRole('region', { name: 'New UDP link' })).toBeVisible()
  })
})

test('the theme switches, is saved under its key, and lasts', async ({ started, relaunch }) => {
  const theme = () => started.page.evaluate(() => document.documentElement.dataset['theme'])
  expect(await theme()).toBe('dark')
  const dark = await started.page.evaluate(() => getComputedStyle(document.querySelector('.app')!).backgroundColor)
  await started.page.getByRole('button', { name: 'Use the light theme' }).click()
  await expect.poll(theme).toBe('light')
  expect(await started.page.evaluate(() => getComputedStyle(document.querySelector('.app')!).backgroundColor)).not.toBe(dark)
  await expect.poll(async () => (JSON.parse(await readFile(join(started.userData, 'settings.json'), 'utf8')) as Record<string, string>)['ui_theme']).toBe('light')
  const { page } = await relaunch()
  await expect(page.getByRole('button', { name: 'Use the dark theme' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('light')
})

test.describe('main to the page', () => {
  test('a setting changed in one window arrives in the other', async ({ started: { app, page } }) => {
    const opened = app.waitForEvent('window')
    await page.evaluate(call, popOut)
    const pop = await opened
    await pop.getByRole('radio', { name: 'Light', exact: true }).click()
    for (const p of [pop, page]) await expect.poll(() => p.evaluate(() => document.documentElement.dataset['theme'])).toBe('light')
  })
  test('the window comes back where it was left', async ({ started, relaunch }) => {
    const bounds = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds())
    await started.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setBounds({ x: 60, y: 80, width: 1000, height: 700 }))
    const left = await bounds(started.app)
    const { app } = await relaunch()
    expect(await bounds(app)).toEqual(left)
  })
  test('no window is shown while testing', async ({ started: { app } }) => {
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false])
  })
})

test('an error nobody caught in main ends the app under test, with no window about it', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'tpn-e2e-'))
  const { app, stop } = await launch(userData, 'fake=0')
  const gone = once(app.process(), 'exit')
  await app.evaluate(() => {
    setTimeout(() => {
      throw new Error('on purpose')
    }, 10)
  })
  expect((await gone)[0]).toBe(1)
  await expect(stop()).rejects.toThrow('on purpose')
  await rm(userData, { recursive: true, force: true })
})

// the real link host, with sockets on this computer only
test.describe('connecting', () => {
  test.use({ query: '' })

  test('a connect that fails says why', async ({ started: { page } }) => {
    await page.getByRole('button', { name: 'Connection', exact: true }).click()
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await expect(panel.getByText('Nothing connected')).toBeVisible()
    const port = await closedPort()
    await addLink(page, 'TCP', `127.0.0.1:${port}`)
    const error = page.getByRole('alertdialog')
    await expect(error.getByRole('heading')).toHaveText(`Could not connect to TCP 127.0.0.1:${port}`)
    await expect(error).toContainText(/ECONNREFUSED|refused/i)
    await expect(error.getByRole('button', { name: 'OK' })).toBeFocused()
    await shot(page, 'connect-failed')
    await page.keyboard.press('Escape')
    await expect(error).toHaveCount(0)
  })

  test('a connect that waits can be canceled', async ({ started: { page } }) => {
    const sockets: Socket[] = []
    const server = createServer((s) => sockets.push(s.on('error', () => undefined)))
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as { port: number }
    await page.getByRole('button', { name: 'Connection', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${port}`)
    const wait = page.getByRole('dialog', { name: /Connecting to TCP/ })
    await expect(wait).toBeVisible()
    await expect.poll(() => sockets.length).toBe(1)
    await page.keyboard.press('Escape')
    await expect(wait).toHaveCount(0)
    await expect(page.getByText('Canceling')).toHaveCount(0)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    for (const s of sockets) s.destroy()
    server.close()
  })

  test('a link process that dies is started again, and the page is told', async ({ started: { app, page } }) => {
    const pid = () => app.evaluate(() => (globalThis as unknown as { tpnHosts: { link: { pid?: number } } }).tpnHosts.link.pid)
    await expect.poll(pid).toBeGreaterThan(0)
    const first = await pid()
    process.kill(first!, 'SIGKILL')
    await expect(page.getByText('The link process stopped and was started again')).toBeVisible()
    expect(await pid()).not.toBe(first)
    await page.getByRole('button', { name: 'Connection', exact: true }).click()
    await addLink(page, 'TCP', `127.0.0.1:${await closedPort()}`)
    await expect(page.getByRole('alertdialog')).toContainText(/refused/i)
  })
})

test.describe('services', () => {
  const picture = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')

  test('a tile comes from the cache through tile://, and one that is not there is a 404', async ({ started: { page, userData } }) => {
    const folder = join(userData, 'TitanPlanner', 'tiles', 'OpenStreetMap', '3', '2')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, '1.jpg'), picture)
    const tile = (url: string) => page.evaluate(async (u) => {
      const r = await fetch(u)
      return { status: r.status, type: r.headers.get('content-type'), size: (await r.arrayBuffer()).byteLength }
    }, url)
    expect(await tile('tile://OpenStreetMap/3/1/2')).toEqual({ status: 200, type: 'image/jpeg', size: picture.length })
    expect((await tile('tile://OpenStreetMap/3/0/0')).status).toBe(404)
    expect((await tile('tile://NoSuchProvider/3/0/0')).status).toBeGreaterThanOrEqual(404)
  })

  test("the map's worker runs", async ({ started: { page } }) => {
    await expect.poll(() => page.workers().map((w) => new URL(w.url()).protocol)).toContain('app:')
  })

  test('they have the settings, and get them again when one changes', async ({ started: { page } }) => {
    const providers = () => page.evaluate(call, ['services', 'tiles.providers', {}] as const) as Promise<{ id: string; configured?: boolean }[]>
    const custom = async () => (await providers()).find((p) => p.id === 'Custom')?.configured
    expect((await providers()).length).toBeGreaterThan(50)
    expect(await custom()).toBe(false)
    await page.evaluate(call, ['desktop', 'settings.set', { values: { map_custom_url: 'http://127.0.0.1:1/{z}/{x}/{y}.png' } }] as const)
    await expect.poll(custom).toBe(true)
  })

  test('they end with the app', async ({ started: { app, stop } }) => {
    const pids = await app.evaluate(() => {
      const { link, services } = (globalThis as unknown as { tpnHosts: Record<'link' | 'services', { pid?: number }> }).tpnHosts
      return [link.pid!, services.pid!]
    })
    await stop()
    for (const pid of pids) expect(() => process.kill(pid, 0)).toThrow('ESRCH')
  })
})

test.describe('with a vehicle', () => {
  test.use({ query: 'fake=1' })

  test('arming asks first, and disarming does not', async ({ started: { page } }) => {
    const bar = page.getByRole('banner')
    await bar.getByRole('button', { name: 'Armed', exact: true }).click()
    const arm = bar.getByRole('button', { name: 'Disarmed', exact: true })
    await expect(arm).toBeVisible()
    await arm.click()
    const ask = page.getByRole('alertdialog', { name: 'Arm Vehicle' })
    await expect(ask).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(ask).toHaveCount(0)
    await expect(arm).toBeVisible()
    await expect(arm).toBeFocused()
    await arm.click()
    await ask.getByRole('button', { name: 'Arm', exact: true }).click()
    await expect(bar.getByRole('button', { name: 'Armed', exact: true })).toBeVisible()
  })

  test('the mode list searches, sets and pins', async ({ started: { page } }) => {
    await page.getByRole('button', { name: /^Flight mode/ }).click()
    const list = page.getByRole('dialog', { name: 'Flight modes' })
    await shot(page, 'mode-menu')
    await list.getByRole('option', { name: /^Drift/ }).hover()
    await list.getByRole('button', { name: 'Pin Drift' }).click()
    await expect(page.getByRole('group', { name: 'Pinned modes' }).getByRole('button', { name: 'Drift' })).toBeVisible()
    await list.getByRole('combobox').fill('circ')
    await page.keyboard.press('Enter')
    await expect(list).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Flight mode: Circle' })).toBeVisible()
  })

  test('on Windows the top bar is the title bar, with room for the buttons that Windows draws', async ({ started: { app, page } }) => {
    test.skip(process.platform !== 'win32', 'the other systems have the title bar of their own')
    // the page has the whole height of the window
    const [window, content] = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]!
      return [w.getBounds().height, w.getContentBounds().height]
    })
    expect(window! - content!).toBeLessThan(10)
    const drags = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-app-region'))
    expect([await drags('.top'), await drags('.app>.rails>.mark'), await drags('.top .conn'), await drags('.top .mode')]).toEqual(['drag', 'no-drag', 'no-drag', 'no-drag'])
    // three buttons, 46 wide each
    const [conn, bar] = [(await page.locator('.top .conn').boundingBox())!, (await page.locator('.top').boundingBox())!]
    expect(bar.x + bar.width - conn.x - conn.width).toBeGreaterThanOrEqual(135)
    expect(bar.x + bar.width - conn.x - conn.width).toBeLessThan(160)
    // a press beside an open menu closes it, and does not take hold of the window
    await page.locator('.top .mode').click()
    await expect.poll(() => drags('.top')).toBe('no-drag')
    await page.keyboard.press('Escape')
    await expect.poll(() => drags('.top')).toBe('drag')
  })

  test('its window says that it is a development build', async ({ started: { app } }) => {
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())).toBe('Titan Planner Web (dev build)')
  })
  test('a pop-out has its own ports', async ({ started: { app, page } }) => {
    // the HUD and the rest come with their screens; any view will do
    const opened = app.waitForEvent('window')
    await page.evaluate(call, popOut)
    const pop = await opened
    await expect(pop.locator('.gallery')).toBeVisible()
    expect(await pop.title()).toBe('A title')
  })
})

test.describe('the top bar', () => {
  test.use({ query: 'fake=1', settings: { ModeSelectorPinned: 'Stabilize,Loiter,RTL' } })
  test('the pinned modes stay beside the mode button, which is as wide as its mode, and in their order', async ({ started: { page } }) => {
    const pins = page.getByRole('group', { name: 'Pinned modes' }), mode = page.getByRole('button', { name: /^Flight mode: / })
    await expect(pins).toBeVisible()
    // by the maintainer the button is as wide as its mode's name (F-55), so what follows it moves with a change of mode, by that alone
    const gap = async () => {
      const [m, p] = [(await mode.boundingBox())!, (await pins.boundingBox())!]
      return Math.round((p.x - (m.x + m.width)) * 10) / 10
    }
    const was = await gap(), order = await pins.getByRole('button').allInnerTexts()
    for (const name of ['RTL', 'Stabilize', 'Loiter']) {
      await pins.getByRole('button', { name }).click()
      await expect(mode).toHaveAccessibleName(`Flight mode: ${name}`)
      await expect.poll(gap).toBe(was)
      expect(await pins.getByRole('button').allInnerTexts()).toEqual(order)
    }
    await shot(page, 'top-bar-steady')
  })
})

test.describe('looks', () => {
  for (const [fake, name] of [['0', 'none'], ['1', 'one'], ['3', 'three']] as const) {
    for (const theme of ['dark', 'light'] as const) {
      test.describe(() => {
        test.use({ query: `fake=${fake}`, settings: { ui_theme: theme, ModeSelectorPinAll: 'True', ModeSelectorPinned: 'Land,Brake' } })
        test(`shell, ${name}, ${theme}`, async ({ started: { page } }) => {
          await resize(page, 1440, 900)
          await expect(page.getByRole('main')).toBeVisible()
          await page.waitForTimeout(300)
          await shot(page, `shell-${name}-${theme}`)
          await page.locator('.top .conn').click()
          await page.waitForTimeout(200)
          await shot(page, `panel-${name}-${theme}`)
          if (fake !== '3' || theme !== 'dark') return
          for (const width of [1100, 820]) {
            await resize(page, width, 700)
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
            await shot(page, `panel-${name}-${width}`)
          }
        })
      })
    }
  }
})
