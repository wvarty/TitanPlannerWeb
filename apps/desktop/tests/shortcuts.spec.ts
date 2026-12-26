/** Every keyboard shortcut of the list in HELP is pressed, and does what the list says. */
import { copyFile, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { shortcutList } from '../../../packages/ui/src/shell/shortcut-list.ts'
import { expect, go, test } from './app.ts'

test.use({ query: 'fake=1', settings: { TXT_homelat: '-27.7654', TXT_homelng: '153.3301', TXT_homealt: '12', maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' } })
test.setTimeout(90_000)

const calls = (page: Page, name: string) => page.evaluate((n) => (globalThis as unknown as { fakeSent: [string, unknown][] }).fakeSent.filter(([c]) => c === n).length, name)
const files = (app: ElectronApplication, path: string) => app.evaluate(({ dialog }, p) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] })
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: p })
}, path)
/** Pressed in another test, which looks at more of it. */
const elsewhere: Record<string, string> = {
  'Everywhere F12': 'connections.spec', 'Everywhere Ctrl+T': 'connections.spec', 'Everywhere Alt+H': 'video.spec', '3D map Alt+F': 'map3d.spec', '3D map Alt+H': 'map3d.spec',
}
const done = new Set<string>() // a test that fails starts a new process, where the ones before it are not known
/** Presses a shortcut of the list, by its place and keys. */
const press = async (page: Page, where: string, keys: string, as = keys) => {
  expect(shortcutList.some((s) => s.where === where && s.keys === keys), `${where} ${keys}`).toBe(true)
  done.add(`${where} ${keys}`)
  await page.keyboard.press(as.replace('Ctrl', 'ControlOrMeta'))
}

test('those that work everywhere', async ({ started: { app, page } }) => {
  const all = (keys: string) => press(page, 'Everywhere', keys)
  for (const [keys, name] of [['F3', 'PLAN'], ['F4', 'SETUP'], ['F2', 'FLY']] as const) {
    await all(keys)
    await expect(page.getByRole('main', { name })).toBeVisible()
  }
  // the joystick has a window of its own, as TP's
  const joystick = app.waitForEvent('window')
  await all('Ctrl+J')
  const own = await joystick
  await expect(own.getByRole('combobox', { name: 'Joystick', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Joystick', exact: true })).toHaveCount(0)
  await own.close()
  for (const [keys, title] of [['Ctrl+F', 'Tools'], ['Ctrl+G', 'NMEA'], ['Ctrl+L', 'LRH Dashboard'], ['Ctrl+Shift+L', 'Spectrogram'], ['Ctrl+X', 'Map Cache'], ['Ctrl+W', 'Propagation'], ['Ctrl+P', 'Plugins']] as const) {
    await all(keys)
    const w = page.getByRole('dialog', { name: title, exact: true })
    await expect(w, keys).toBeVisible()
    await w.getByRole('button', { name: 'Close', exact: true }).first().click()
    await expect(w, keys).toHaveCount(0)
  }
  await all('Ctrl+K')
  await expect(page.getByRole('combobox', { name: 'Search everything' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('combobox', { name: 'Search everything' })).toHaveCount(0)

  // it asks before it reboots, and No sends nothing
  await all('Ctrl+R')
  const ask = page.getByRole('alertdialog', { name: 'Reboot' })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  expect(await calls(page, 'vehicle.reboot')).toBe(0)
  await all('Ctrl+R')
  await ask.getByRole('button', { name: 'Reboot' }).click()
  await expect.poll(() => calls(page, 'vehicle.reboot')).toBe(1)
  // armed, as it is here, this asks too
  await all('F5')
  await page.getByRole('alertdialog', { name: 'Refresh Params' }).getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => calls(page, 'params.refresh')).toBe(1)
  const getting = page.getByRole('dialog', { name: 'Getting parameters' })
  await expect(getting).toBeVisible()
  await expect(getting).toHaveCount(0, { timeout: 10_000 })
  await all('Ctrl+Y')
  await expect.poll(() => calls(page, 'vehicle.command')).toBe(1)
  await expect(page.getByText('Parameters committed to non-volatile memory').or(page.getByRole('alertdialog')).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await all('Ctrl+Z')
  await expect.poll(() => calls(page, 'camera.wake')).toBe(1)
  await page.waitForTimeout(300)
  if (await page.getByRole('alertdialog').isVisible()) await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  const tabs = page.getByRole('main', { name: 'FLY' }).getByRole('tablist').first().getByRole('tab')
  const names = await tabs.allInnerTexts()
  for (let n = Math.min(10, names.length); n >= 1; n--) {
    await press(page, 'FLY screen', 'Ctrl+1 to 0', `Ctrl+${n % 10}`)
    await expect(tabs.nth(n - 1), `${n}`).toHaveAttribute('aria-selected', 'true')
  }
})

test('those of PLAN', async ({ started: { app, page, userData } }) => {
  await page.keyboard.press('F3')
  const map = page.getByRole('application', { name: 'Plan map' }), rows = page.locator('.wp-list').locator('.wp-card')
  await expect(map.locator('.maplibregl-canvas')).toBeVisible()
  await expect(rows).toHaveCount(7)
  const box = (await map.boundingBox())!
  const click = async (dx: number, dy: number) => {
    await page.mouse.click(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy)
    await page.waitForTimeout(100)
  }
  const key = (keys: string) => press(page, 'PLAN screen', keys)
  await click(230, -60)
  await expect(rows).toHaveCount(8)
  await key('Ctrl+Z')
  await expect(rows).toHaveCount(7)
  for (const redo of ['Ctrl+Y', 'Ctrl+Shift+Z']) {
    await key(redo)
    await expect(rows).toHaveCount(8)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(rows).toHaveCount(7)
  }
  // neither of them went on to the camera or the vehicle
  expect([await calls(page, 'camera.wake'), await calls(page, 'vehicle.command')]).toEqual([0, 0])
  for (const del of ['Delete', 'Backspace']) {
    await click(230, -60)
    await expect(rows).toHaveCount(8)
    await key(del)
    await expect(rows).toHaveCount(7)
  }
  const file = join(userData, 'keys.waypoints')
  await files(app, file)
  await key('Ctrl+S')
  await expect(page.getByText('Saved keys.waypoints')).toBeVisible()
  expect((await readFile(file, 'utf8')).trim().split('\n')).toHaveLength(9)
  await page.getByRole('button', { name: 'Clear All' }).click()
  await expect(rows).toHaveCount(0)
  await key('Ctrl+O')
  await expect(rows).toHaveCount(7)

  const taken = await calls(page, 'plan.take')
  await key('Ctrl+M')
  await expect.poll(() => calls(page, 'plan.take')).toBe(taken + 1)
  const written = () => page.evaluate(() => (globalThis as unknown as { fakeSent: [string, { method: string }][] }).fakeSent.filter(([c]) => c === 'plan.write').map(([, p]) => p.method))
  await key('Ctrl+Shift+W')
  await expect(page.getByText('The mission was written')).toBeVisible({ timeout: 10_000 })
  expect(await written()).toHaveLength(1)
  await page.waitForTimeout(300)
  await key('Ctrl+Shift+F')
  await expect.poll(written).toEqual([expect.any(String), 'Fast'])
  await expect(page.getByRole('dialog', { name: /^Write/ })).toHaveCount(0, { timeout: 10_000 })
  await key('Ctrl+Shift+R')
  await page.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => calls(page, 'plan.read')).toBeGreaterThan(0)
  await expect(page.getByRole('dialog', { name: /^Read/ })).toHaveCount(0, { timeout: 10_000 })
  // what is drawn is left with what it has
  await map.getByRole('button', { name: 'Polygon', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Draw a Polygon' }).click()
  // once it is being drawn: a click before that is a waypoint
  await expect(page.getByText('Click to place each corner')).toBeVisible()
  // clear of the words over the map's middle, which say what to do
  for (const [x, y] of [[-220, -110], [220, -110], [220, 30]] as const) await click(x, y)
  await key('Escape')
  await expect(page.getByRole('region', { name: 'Polygon' })).toBeVisible()
  await expect(rows).toHaveCount(7)
})

test('those of a page or a window, and that is all of them', async ({ started: { app, page, userData } }) => {
  await go(page, 'SITL')
  await expect(page.getByRole('main', { name: 'SITL' }).getByRole('button').first()).toBeVisible()
  // as many as the Swarm card has, at once, as TP: one is enough here
  const count = page.getByRole('main', { name: 'SITL' }).getByRole('spinbutton', { name: 'Count' })
  await count.fill('1')
  await count.press('Enter')
  for (const keys of ['Ctrl+S', 'Ctrl+D']) {
    await press(page, 'SITL screen', keys)
    const stop = page.getByRole('main', { name: 'SITL' }).getByRole('button', { name: 'Stop', exact: true })
    // the made-up link reaches no simulator, and says so
    await page.getByRole('alertdialog').filter({ hasText: 'Could not connect to SITL' }).getByRole('button', { name: 'OK' }).click({ timeout: 15_000 })
    await go(page, 'SITL')
    await stop.click()
    await expect(stop).toBeHidden()
  }
  await go(page, 'CONFIG')
  await page.getByRole('button', { name: 'Parameters', exact: true }).click()
  const list = page.locator('.param-list:not(.embedded)'), name = 'BATT_CAPACITY'
  await list.getByRole('combobox', { name: 'Search parameters' }).fill(name)
  await page.keyboard.press('Enter')
  await list.getByRole('button', { name: `${name} value` }).click()
  await page.keyboard.press('F2')
  await list.getByRole('row').filter({ hasText: name }).getByRole('textbox').fill('5100')
  await page.keyboard.press('Enter')
  await press(page, 'Parameter pages', 'Ctrl+S')
  const sure = page.getByRole('dialog').or(page.getByRole('alertdialog')).getByRole('button', { name: /^(Write|OK)/ }).first()
  await sure.click({ timeout: 3000 }).catch(() => undefined)
  await expect.poll(() => calls(page, 'params.write')).toBe(1)
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')

  await go(page, 'SETUP')
  const pages = page.getByRole('navigation', { name: 'Setup pages' })
  await pages.getByRole('button').first().waitFor()
  for (const closed = pages.locator('[aria-expanded=false]'); await closed.count();) await closed.first().click()
  await pages.getByRole('button', { name: 'Motor Setup', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Stop/ }).first()).toBeVisible()
  const stops = await calls(page, 'motor.stop')
  await press(page, 'Motor Setup', 'Escape')
  await expect.poll(() => calls(page, 'motor.stop')).toBe(stops + 1)

  const log = join(userData, 'flight.bin')
  await copyFile(join(import.meta.dirname, '../../../testdata/logs/copter-flight.bin'), log)
  await files(app, log)
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox', { name: 'Search everything' }).fill('Log Browse')
  await page.getByRole('option', { name: /^Log Browse/ }).first().click()
  const w = page.getByRole('dialog', { name: 'Log Browse' })
  await w.getByRole('button', { name: 'Load A Log' }).click()
  await expect(w.getByText('ArduCopter V')).toBeVisible({ timeout: 20_000 })
  await press(page, 'Log Browse', 'Ctrl+G')
  await page.getByRole('textbox', { name: 'Enter Line Number' }).fill('500')
  await page.keyboard.press('Enter')
  await expect(w.getByRole('row', { name: /^500\b/ }).or(w.getByText('500', { exact: true })).first()).toBeVisible()

  expect(shortcutList.map((s) => `${s.where} ${s.keys}`).filter((s) => !done.has(s) && !(s in elsewhere))).toEqual([])
})

test.describe('Find Location', () => {
  const asked: string[] = []
  const server = createServer((req, res) => {
    asked.push(req.url ?? '')
    res.setHeader('Content-Type', 'application/json').end(req.url?.includes('Atlantis') ? '[]' : JSON.stringify([{ display_name: 'Perth Airport', lat: '-31.9385', lon: '115.9672' }]))
  })
  test.beforeAll(() => new Promise<void>((done) => server.listen(0, '127.0.0.1', done)))
  test.afterAll(() => void server.close())
  // where the geocoder is has to be known before the app starts, and the port only is when the server does
  test.use({ settings: { offline: 'False', MapType: 'NoMap', maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '12' }, query: 'fake=0', env: async ({ query: _ }, use) => use({ TGCS_GEOCODER: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }) })
  test('goes to a place by its name, and says when there is none', async ({ started: { page, userData } }) => {
    await page.keyboard.press('F3')
    const find = async (text: string) => {
      await page.getByRole('button', { name: 'Find Location' }).click()
      await page.getByRole('textbox', { name: 'Enter a location to search for:' }).fill(text)
      await page.keyboard.press('Enter')
    }
    await find('Perth Airport, Australia')
    await expect.poll(async () => {
      const s = JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>
      return [Number(s['maplast_lat']).toFixed(3), Number(s['maplast_lng']).toFixed(3), Number(s['maplast_zoom'])]
    }, { timeout: 10_000 }).toEqual(['-31.939', '115.967', 17])
    expect(asked).toEqual(['/search?q=Perth+Airport%2C+Australia&format=jsonv2&limit=1'])
    await find('Atlantis')
    await expect(page.getByText("Could not find location: 'Atlantis'")).toBeVisible()
    await expect(page.getByText('Nothing by that name')).toBeVisible()
  })
})
