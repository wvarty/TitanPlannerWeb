/** What the FLY screen does under the mouse, with a made-up quad that flies a circle of 160 m: the dashboard, the HUD, the messages, Status and the map. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, go, shot, SMOKE, test } from './app.ts'
import { path, pixels, theme } from './seen.ts'

const home = { maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' }
test.use({ query: 'fake=1', settings: home })
test.setTimeout(60_000)

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click()
const choose = async (page: Page, ...names: string[]) => { for (const name of names) await page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('menuitemcheckbox', { name, exact: true })).click() }
const settings = async (userData: string) => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>
const both = async (page: Page, name: string) => {
  for (const t of ['light', 'dark'] as const) {
    await theme(page, t)
    await shot(page, `${name}-${t}`)
  }
}

test('the dashboard: Titan Planner’s tiles, moved by dragging, edited in their window, added, removed and reset', async ({ started, relaunch }) => {
  // two starts of the app, and a window opened five times
  test.setTimeout(240_000)
  const { page, userData } = started
  const tiles = page.locator('.dash .tile'), names = () => tiles.locator('.what .el').allInnerTexts()
  const tile = (name: string | RegExp) => page.locator('.dash').getByRole('group', { name })
  const edit = page.getByRole('dialog', { name: 'Dashboard Tile' })
  const pick = async (field: string, option: string | RegExp) => {
    await edit.getByRole('combobox', { name: field }).click()
    await page.getByRole('option', { name: option }).first().click()
  }
  await expect(tiles).toHaveCount(15)
  const first = await names()
  // TP DashboardTiles.Defaults
  expect(first.slice(0, 5)).toEqual(['Altitude', 'Ground Speed', 'Airspeed', 'Vertical Speed', 'Heading'])
  await expect(tile(/^Altitude \d+\.\d m$/)).toBeVisible()
  // they fill the room, to its edges
  expect(await page.locator('.dash').evaluate((d) => {
    const all = [...d.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect()), box = d.getBoundingClientRect()
    return [Math.min(...all.map((r) => r.left)) - box.left, box.right - Math.max(...all.map((r) => r.right)), Math.min(...all.map((r) => r.top)) - box.top, box.bottom - Math.max(...all.map((r) => r.bottom))].map(Math.round)
  })).toEqual([6, 6, 6, 6])
  await both(page, 'dashboard')

  // dragged to another's place, those between move up
  await tiles.nth(0).dragTo(tiles.nth(6))
  await expect.poll(names).toEqual([...first.slice(1, 7), first[0], ...first.slice(7)])

  // its window: the values are in sections and are searched, and the tile shows each change at once
  await tiles.nth(2).dblclick()
  const value = edit.getByRole('combobox', { name: 'Value' })
  await value.click()
  const groups = page.getByRole('listbox')
  await expect(groups.getByText('Battery', { exact: true }).first()).toBeVisible()
  const all = await groups.getByRole('option').count()
  // long as it is, the list hangs under its field or stands over it, and is never on it
  await expect.poll(async () => {
    const field = await value.boundingBox(), list = await groups.boundingBox()
    return field && list ? list.y >= field.y + field.height || list.y + list.height <= field.y : false
  }).toBe(true)
  await value.fill('Satell')
  await expect.poll(() => groups.getByRole('option').count()).toBeLessThan(all)
  await groups.getByRole('option', { name: 'Satellites', exact: true }).first().click()
  await edit.getByRole('textbox', { name: 'Label' }).fill('Sats')
  await pick('Range', 'Bar')
  await edit.getByLabel('Range to').fill('30')
  await pick('Alert', 'When below')
  await edit.getByLabel('Warning at').fill('20')
  await edit.getByLabel('Warning at').press('Tab')
  const sats = tile(/^Sats 18, warning$/)
  await expect(sats).toHaveClass(/warning/)
  await expect(sats.locator('.bar')).toHaveCount(1)
  await shot(page, 'dashboard-edit')
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(sats).toBeVisible()

  // one value in a unit of its own; Cancel puts it back
  const speed = tile(/^Ground Speed/), shown = async () => parseFloat((await speed.locator('.num').textContent()) ?? '')
  const before = await shown()
  await speed.dblclick()
  await pick('Units', 'km/h')
  await expect.poll(shown).toBeGreaterThan(before * 2.5)
  await edit.getByRole('button', { name: 'Cancel' }).click()
  await expect(speed.locator('.unit')).toHaveText('m/s')
  await speed.dblclick()
  await pick('Units', 'km/h')
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(speed.locator('.unit')).toHaveText('km/h')
  await expect(tile(/^Airspeed/).locator('.unit')).toHaveText('m/s')
  // and by the unit itself, which a double-click on doesn't take for one on its tile
  const air = tile(/^Airspeed/)
  await air.getByRole('button', { name: 'Unit of Airspeed' }).click()
  await choose(page, 'ft/s')
  await expect(air.locator('.unit')).toHaveText('ft/s')
  await air.getByRole('button', { name: 'Unit of Airspeed' }).dblclick()
  await expect(edit).toHaveCount(0)

  // the menu is TP's: a tile goes, and another comes after the one pressed
  await tiles.nth(1).click({ button: 'right' })
  await expect(page.getByRole('menuitem')).toHaveText(['Edit Tile...', 'Remove Tile', 'Add Tile...', 'Undock', 'Reset'])
  await choose(page, 'Remove Tile')
  await expect(tiles).toHaveCount(14)
  await tiles.nth(0).click({ button: 'right' })
  await choose(page, 'Add Tile...')
  await page.getByRole('combobox', { name: 'Search values' }).fill('roll')
  await page.getByRole('dialog', { name: 'Add Tile' }).getByRole('option', { name: /^Roll/ }).first().click()
  await expect(tiles).toHaveCount(15)
  await expect.poll(async () => (await names())[1]).toBe('Roll')
  await both(page, 'dashboard-changed')

  const kept = await names()
  await expect.poll(async () => (await settings(userData))['Dashboard_Tiles'] ?? '').toContain('Sats')
  const { page: again } = await relaunch()
  await expect.poll(() => again.locator('.dash .tile .what .el').allInnerTexts()).toEqual(kept)
  await expect(again.locator('.dash').getByRole('group', { name: /^Ground Speed/ }).locator('.unit')).toHaveText('km/h')
  await again.locator('.dash .tile').first().click({ button: 'right' })
  await choose(again, 'Reset')
  await expect.poll(() => again.locator('.dash .tile .what .el').allInnerTexts()).toEqual(first)

  // no data: the last values stay, dim
  await expect(again.locator('.dash .tile.dim')).toHaveCount(0)
  await again.keyboard.press('F12')
  await again.getByRole('button', { name: /^Disconnect/ }).last().click({ timeout: 2000 }).catch(() => undefined)
  await expect(again.locator('.dash .tile.dim')).toHaveCount(15)
  await shot(again, 'dashboard-dim')
})

test('the HUD: its three styles, the marks that open their windows, its menu and the swap with the map', async ({ started: { app, page, userData } }) => {
  test.setTimeout(300_000)
  const hud = page.locator('.hud').first()
  const box = async () => (await page.locator('.hud canvas').first().boundingBox())!
  const open = async () => {
    const b = await box()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' })
  }
  const menu = async (...names: string[]) => {
    await open()
    await choose(page, ...names)
  }
  const style = async () => (await settings(userData))['HUD_Style']
  // Titan, as TP starts: the EKF's mark and the vibration's open their windows
  for (const [mark, title] of [['EKF Status', /EKF/], ['Vibration', /Vibration/]] as const) {
    await hud.getByRole('button', { name: mark, exact: true }).click()
    const w = page.getByRole('dialog', { name: title })
    await expect(w).toBeVisible()
    await w.getByRole('button', { name: 'Close' }).first().click()
    await expect(w).toHaveCount(0)
  }
  await expect(hud.getByRole('button', { name: 'GPS 1', exact: true })).toHaveCount(0)

  // TP's two styles, and Snipes between them
  await open()
  await page.getByRole('menuitem', { name: 'HUD Style', exact: true }).click()
  await expect(page.getByRole('menu').last().getByRole('menuitemcheckbox')).toHaveText(['Titan', 'Snipes', 'Recon', 'Legacy'])
  await expect(page.getByRole('menuitemcheckbox', { name: 'Titan', exact: true })).toBeChecked()
  await page.getByRole('menuitemcheckbox', { name: 'Snipes', exact: true }).click()
  await expect.poll(style).toBe('Snipes')
  // both menus stay open, over the marks
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  // Snipes has a mark for each GPS, which says what the receiver has
  for (const mark of ['GPS 1', 'GPS 2']) {
    await hud.getByRole('button', { name: mark, exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'GPS' })).toContainText(/GPS 2\s*3D Fix, 16/)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'GPS' })).toHaveCount(0)
  }
  for (const [mark, title] of [['EKF Status', /EKF/], ['Vibration', /Vibration/]] as const) {
    await hud.getByRole('button', { name: mark, exact: true }).click()
    const w = page.getByRole('dialog', { name: title })
    await expect(w).toBeVisible()
    await w.getByRole('button', { name: 'Close' }).first().click()
    await expect(w).toHaveCount(0)
  }
  // its own ground, brown; the grid on it has no switch, and Titan's Font Size is not for it
  const snipesBrown = [138, 90, 42] as const, snipesGreen = [155, 184, 36] as const
  await expect.poll(() => pixels(page, hud, snipesBrown, 14)).toBeGreaterThan(200)
  await open()
  await expect(page.getByRole('menuitemcheckbox', { name: '3D Ground Mesh', exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitemcheckbox', { name: 'Cross-Track and Turn Rate', exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Font Size', exact: true })).toHaveCount(0)
  await choose(page, 'Alt Ground Color')
  await expect.poll(() => pixels(page, hud, snipesGreen, 14)).toBeGreaterThan(200)
  // a ticked entry leaves its menu open
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await pixels(page, hud, snipesBrown, 14)).toBeLessThan(50)
  await shot(page, 'hud-snipes')
  // its cross-track error is one of HUD Items
  await open()
  await page.getByRole('menuitem', { name: 'HUD Items', exact: true }).click()
  const xtrack = page.getByRole('menuitemcheckbox', { name: 'X-Track', exact: true })
  await expect(xtrack).toBeChecked()
  await xtrack.click()
  await expect.poll(async () => (await settings(userData))['HudItems']).toBe('X-Track')
  await expect(xtrack).not.toBeChecked()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await shot(page, 'hud-snipes-no-xtrack')
  await expect.poll(async () => (await settings(userData))['groundColorToolStripMenuItem']).toBe('False')

  await menu('HUD Style', 'Legacy')
  await expect.poll(style).toBe('Legacy')
  await expect(hud.getByRole('button', { name: 'GPS 1', exact: true })).toHaveCount(0)
  await page.waitForTimeout(400)
  await shot(page, 'hud-legacy')
  await menu('HUD Style', 'Titan')
  await expect.poll(style).toBe('Titan')
  await open()
  await expect(page.getByRole('menuitem', { name: 'Font Size', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitemcheckbox', { name: '3D Ground Mesh', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')

  const ratio = async () => { const b = await box(); return b.width / b.height }
  expect(await ratio()).toBeCloseTo(16 / 9, 1)
  await menu('Aspect Ratio', '4:3')
  await expect.poll(ratio).toBeCloseTo(4 / 3, 1)
  await menu('Aspect Ratio', '16:9')
  await expect.poll(ratio).toBeCloseTo(16 / 9, 1)

  // the ground's other color: TP's brown in place of the theme's green
  const brown = [147, 78, 1] as const
  const green = await pixels(page, hud, brown, 14)
  await menu('Alt Ground Color')
  await expect.poll(async () => (await settings(userData))['groundColorToolStripMenuItem']).toBe('True')
  await expect.poll(() => pixels(page, hud, brown, 14)).toBeGreaterThan(green + 200)

  await menu('User Items')
  const items = page.getByRole('dialog', { name: 'User Items' })
  await items.getByRole('textbox', { name: 'Search values' }).fill('satcount2')
  await items.getByText('satcount2', { exact: true }).click()
  await page.getByRole('textbox', { name: /item prefix/ }).fill('Second: ')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect.poll(async () => (await settings(userData))['hud1_useritem_satcount2']).toBe('Second: ')
  await items.getByRole('button', { name: 'Close' }).first().click()
  await menu('Battery Cell Voltage')
  await page.getByRole('textbox', { name: 'Cell Count' }).fill('6')
  await page.getByRole('button', { name: 'Show Cell Voltage' }).click()
  await expect.poll(async () => (await settings(userData))['HUD_batterycellcount']).toBe('6')
  await page.waitForTimeout(400)
  await shot(page, 'hud-items')

  const small = (await box()).width, left = (await box()).x
  await menu('Swap With Map')
  // in the map's place, on the right
  await expect.poll(async () => (await box()).x).toBeGreaterThan(left + 300)
  await shot(page, 'hud-swapped')
  await menu('Swap With Map')
  await expect.poll(async () => (await box()).width).toBeCloseTo(small, 0)

  // a double-click takes it out
  const b = await box(), out = app.waitForEvent('window')
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2)
  const popped = await out
  await expect(popped.locator('.hud canvas').first()).toBeVisible()
  await popped.close()
})

test('Messages: their severity, the place kept while new ones come, copied and cleared', SMOKE, async ({ started: { page } }) => {
  const say = (severity: number, text: string) => page.evaluate(([s, t]) => { (globalThis as unknown as { fakeSay(s: number, t: string): void }).fakeSay(s, t) }, [severity, text] as const)
  await tab(page, 'Messages')
  const list = page.getByRole('listbox', { name: 'Messages' }), rows = list.getByRole('option')
  for (const [i, name] of ['EMERG', 'ALERT', 'CRIT', 'ERROR', 'WARN', 'NOTICE', 'INFO', 'DEBUG'].entries()) {
    await say(i, `Number ${i}`)
    await expect(rows.first()).toContainText(`Number ${i}`)
    await expect(rows.first()).toContainText(name)
  }
  await shot(page, 'messages')
  for (let i = 0; i < 60; i++) await say(6, `Line ${i}`)
  await expect(rows.first()).toContainText('Line 59')
  // further down the same ones stay in sight
  await list.evaluate((el) => { el.scrollTop = 600 })
  await page.waitForTimeout(200)
  const at = async (text: string) => (await rows.filter({ hasText: text }).first().boundingBox())!.y
  const y = await at('Line 35')
  for (let i = 60; i < 70; i++) await say(4, `Line ${i}`)
  await page.waitForTimeout(300)
  expect(Math.abs((await at('Line 35')) - y)).toBeLessThan(2)
  // at the top the newest is followed
  await list.evaluate((el) => { el.scrollTop = 0 })
  await say(6, 'The newest')
  await expect(rows.first()).toContainText('The newest')
  await expect(rows.first()).toBeInViewport()
  await list.click({ button: 'right', position: { x: 60, y: 60 } })
  await choose(page, 'Clear Messages')
  await expect(rows).toHaveCount(0)
  await say(3, 'After it')
  await expect(rows).toHaveCount(1)
})

test('Status: every field, found by name or by what it says, and live', SMOKE, async ({ started: { page } }) => {
  await tab(page, 'Status')
  const list = page.getByRole('group', { name: 'Status values' }), found = page.getByText(/^\d+ of \d+$/), search = page.getByRole('textbox', { name: 'Search the status values' })
  const [, all] = /of (\d+)/.exec(await found.innerText())!
  expect(Number(all)).toBeGreaterThan(400)
  await search.fill('satcount2')
  await expect(list.getByRole('listitem').first()).toHaveText(/satcount2\s*16/)
  // by what it is called elsewhere
  await search.fill('roll')
  const roll = list.getByRole('listitem').filter({ hasText: /^roll/ }).first(), was = await roll.innerText()
  await expect(roll).not.toHaveText(was.replace(/\s+/g, ''))
  await search.fill('no such value')
  await expect(page.getByText('Nothing found')).toBeVisible()
  await search.press('Escape')
  await expect(found).toHaveText(`${all} of ${all}`)
  // the last is there at the end of the list
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect(list.getByRole('listitem').last()).toBeInViewport()
})

const files = (app: ElectronApplication, file: string) => app.evaluate(({ dialog }, p) => {
  dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: p })
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] })
}, file)

test.describe('zooming', () => {
  // two points on the ground, to see what a zoom is about
  test.use({ settings: { ...home, 'poi.txt': '-27.7640\t153.3288\tA\r\n-27.7668\t153.3316\tB\r\n' } })
  test('zooming keeps the vehicle in the middle while it is followed, and the ground under the pointer otherwise', async ({ started: { page } }) => {
    const map = page.getByRole('application', { name: 'Map' }), follow = page.getByRole('button', { name: 'Follow', exact: true })
    await expect(follow).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('img', { name: 'POI A' })).toBeVisible()
    await page.waitForTimeout(3000)
    const box = (await map.boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, at = { x: mid.x + 260, y: mid.y + 180 }
    const dots = () => page.evaluate(() => [...document.querySelectorAll('.wpm.poi i')].map((e) => {
      const r = e.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }))
    /** By how much one step of the wheel zooms, and the place on the screen that it leaves where it is: both from where the two points went. */
    const wheel = async () => {
      await page.mouse.move(at.x, at.y)
      const [a, b] = await dots()
      await page.mouse.wheel(0, -300)
      await page.waitForTimeout(1500)
      const [a2, b2] = await dots()
      const by = Math.hypot(a2!.x - b2!.x, a2!.y - b2!.y) / Math.hypot(a!.x - b!.x, a!.y - b!.y)
      return { by, x: (a2!.x - by * a!.x) / (1 - by), y: (a2!.y - by * a!.y) / (1 - by) }
    }
    // about the middle, though the pointer is far from it: the map goes on with the vehicle meanwhile, some pixels
    const followed = await wheel()
    expect(followed.by).toBeGreaterThan(1.1)
    expect(Math.hypot(followed.x - mid.x, followed.y - mid.y)).toBeLessThan(110)
    await follow.click()
    await expect(follow).toHaveAttribute('aria-pressed', 'false')
    // about the pointer, as TP's
    const free = await wheel()
    expect(free.by).toBeGreaterThan(1.1)
    expect(Math.hypot(free.x - at.x, free.y - at.y)).toBeLessThan(60)
  })
})

test('the map: it glides with the vehicle until it is dragged, zooms in steps too small to see, and keeps the points marked on it', async ({ started: { app, page, userData } }) => {
  // a window that is not shown is slow to answer, and there is much to do here
  test.setTimeout(300_000)
  const map = page.getByRole('application', { name: 'Map' }), follow = page.getByRole('button', { name: 'Follow', exact: true })
  await page.waitForTimeout(1500)
  const box = (await map.boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const menu = async (x: number, y: number, ...names: string[]) => {
    await page.mouse.click(x, y, { button: 'right' })
    await choose(page, ...names)
  }
  const poi = page.getByRole('dialog', { name: 'Insert POI' }), marker = (name: string) => page.getByRole('img', { name: `POI ${name}` })
  // the vehicle is in the middle, once the map has come to it from where it was left. It flies on at 9 m/s while the menu is
  // gone through, so where it is is read first, and some 30 m are allowed
  const there = async (name: string) => Number(await poi.getByRole('spinbutton', { name }).inputValue())
  await expect(async () => {
    await page.keyboard.press('Escape')
    if (await poi.count()) await poi.getByRole('button', { name: 'Cancel' }).click()
    const [lat = 0, lng = 0] = (await page.locator('.fly-where button.pill').innerText()).match(/-?\d+\.\d+/g)!.map(Number)
    await menu(mid.x, mid.y, 'POI', 'Insert here')
    expect(Math.abs((await there('Latitude')) - lat)).toBeLessThan(0.0003)
    expect(Math.abs((await there('Longitude')) - lng)).toBeLessThan(0.0003)
  }).toPass({ timeout: 45_000 })
  await poi.getByRole('textbox', { name: 'Name' }).fill('Tree')
  await poi.locator('input[type=color]').fill('#12ab34')
  await poi.getByRole('button', { name: 'OK' }).click()
  // TP's disc, in the color chosen
  await expect(marker('Tree').locator('i')).toHaveCSS('--color', /^#12ab34$/i)

  // How smooth it is can be judged only where the window draws often enough: one that is not shown draws a few frames a
  // second on Windows
  const fps = await page.evaluate(() => new Promise<number>((done) => {
    let n = 0
    const start = performance.now()
    requestAnimationFrame(function frame() {
      n++
      if (performance.now() - start >= 1000) done(n)
      else requestAnimationFrame(frame)
    })
  }))
  const smooth = fps >= 20
  if (!smooth) test.info().annotations.push({ type: 'not judged', description: `the zoom's steps and the glide's: the window draws ${fps} frames a second` })
  // each zoom goes through many sizes
  const bar = page.getByRole('slider', { name: 'Zoom' }).locator('i')
  const sizes = path(bar, 900)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  const steps = new Set((await sizes).map((p) => p.y.toFixed(2))).size
  if (smooth) expect(steps).toBeGreaterThan(5)

  await page.waitForTimeout(500)
  const moved = (p: { x: number; y: number }[]) => Math.hypot(p.at(-1)!.x - p[0]!.x, p.at(-1)!.y - p[0]!.y)
  const gliding = await path(marker('Tree'), 2500)
  expect(moved(gliding)).toBeGreaterThan(8)
  if (smooth) expect(Math.max(...gliding.slice(1).map((p, i) => Math.hypot(p.x - gliding[i]!.x, p.y - gliding[i]!.y)))).toBeLessThan(6)
  await expect(follow).toHaveAttribute('aria-pressed', 'true')

  // dragging: the ground stays under the pointer
  await page.mouse.move(mid.x - 60, mid.y - 120)
  await page.mouse.down()
  // held: from here the map is the pointer's, and goes no further with the vehicle
  await page.mouse.move(mid.x - 50, mid.y - 115, { steps: 3 })
  await page.waitForTimeout(300)
  const from = (await path(marker('Tree'), 1))[0]!
  await page.mouse.move(mid.x + 60, mid.y - 60, { steps: 12 })
  await page.waitForTimeout(300)
  const held = (await path(marker('Tree'), 1))[0]!
  expect(Math.hypot(held.x - from.x - 110, held.y - from.y - 55)).toBeLessThan(12)
  await page.mouse.up()
  // let go, it comes back to the vehicle: only the button ends that
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => { const p = (await path(marker('Tree'), 1))[0]!; return Math.hypot(p.x - held.x, p.y - held.y) }).toBeGreaterThan(60)
  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'false')
  await page.waitForTimeout(500)
  expect(moved(await path(marker('Tree'), 1500))).toBeLessThan(1)

  // the pills
  await page.getByRole('button', { name: /^GPS: / }).click()
  const gps = page.getByRole('dialog', { name: 'GPS' })
  await expect(gps).toContainText(/18\s*Satellites/)
  await expect(gps).toContainText(/0\.62\s*HDOP/)
  await expect(gps).toContainText(/VDOP\s*0\.91/)
  await both(page, 'fly-map')
  await page.keyboard.press('Escape')
  const where = page.locator('.fly-where button.pill')
  await expect(where).toContainText('GEO')
  await where.click()
  await expect(where).toContainText('UTM')
  await where.click()
  await expect(where).toContainText('MGRS')

  // the way it came
  const track = [180, 140, 255] as const
  await expect.poll(() => pixels(page, map, track)).toBeGreaterThan(40)
  const long = await pixels(page, map, track)
  await tab(page, 'Actions')
  await page.getByRole('button', { name: 'Clear Track' }).click()
  await expect.poll(() => pixels(page, map, track)).toBeLessThan(long / 3)

  // points: changed, dragged, written, and read without doubles
  await menu(mid.x + 200, mid.y + 30, 'POI', 'Insert here')
  await poi.getByRole('textbox', { name: 'Name' }).fill('Gate')
  await page.keyboard.press('Enter')
  // on its name: a waypoint's mark may lie over its disc
  const onName = async (name: string) => {
    const b = (await marker(name).boundingBox())!
    await marker(name).click({ button: 'right', position: { x: b.width - 5, y: b.height / 2 } })
  }
  await onName('Gate')
  await choose(page, 'Edit')
  const edit = page.getByRole('dialog', { name: 'Edit POI' })
  await edit.getByRole('textbox', { name: 'Name' }).fill('North Gate')
  await edit.getByRole('button', { name: 'OK' }).click()
  await expect(marker('North Gate')).toBeVisible()
  await expect(marker('Gate')).toHaveCount(0)
  const file = join(userData, 'points.txt')
  await files(app, file)
  await menu(mid.x - 160, mid.y + 160, 'POI', 'Export')
  await expect(page.getByText('2 POIs exported to points.txt')).toBeVisible()
  const text = await readFile(file, 'utf8')
  expect(text.trim().split('\n')).toHaveLength(2)
  await onName('Tree')
  await choose(page, 'Delete')
  await expect(marker('Tree')).toHaveCount(0)
  await menu(mid.x - 160, mid.y + 160, 'POI', 'Import')
  await expect(page.getByText('1 POI imported, 1 already here')).toBeVisible()
  await expect(page.getByRole('img', { name: /^POI / })).toHaveCount(2)
  await writeFile(file, 'nothing of use')
  await menu(mid.x - 160, mid.y + 160, 'POI', 'Import')
  await expect(page.getByText('No POIs found to import')).toBeVisible()
  // PLAN has the same ones, and clears them after a question
  await go(page, 'PLAN')
  await expect(page.getByRole('img', { name: /^POI / })).toHaveCount(2)
  await both(page, 'plan-map')
  await page.getByRole('application', { name: 'Plan map' }).click({ button: 'right', position: { x: 300, y: 300 } })
  await choose(page, 'POI', 'Clear all')
  await page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Clear All POIs' })).getByRole('button', { name: /^Delete/ }).click()
  await expect(page.getByRole('img', { name: /^POI / })).toHaveCount(0)
})

test('the tabs are dragged along their strip, and between the one under the HUD and the one under the map', async ({ started: { page, userData } }) => {
  const hud = page.getByRole('tablist', { name: 'Vehicle' })
  const map = page.getByRole('tablist', { name: 'Under the map' })
  const names = (strip: typeof hud) => strip.getByRole('tab').allTextContents()
  const drag = async (from: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }, to: { x: number; y: number }) => {
    const a = (await from.boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
    // the tabs slide to their new places
    await page.waitForTimeout(300)
  }
  const before = (el: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }) => el.boundingBox().then((b) => ({ x: b!.x + 3, y: b!.y + b!.height / 2 }))

  /** once its tabs have slid to their places */
  const still = async (strip: typeof hud) => {
    let was = ''
    await expect.poll(async () => {
      const now = JSON.stringify(await strip.getByRole('tab').evaluateAll((tabs) => tabs.map((t) => Math.round(t.getBoundingClientRect().x))))
      // and none is on its way: one that slides may not have been drawn between two looks
      const sliding = await strip.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)
      const same = now === was && sliding === 0
      was = now
      return same
    }, { intervals: [350], timeout: 15_000 }).toBe(true)
  }
  // Messages under the map to the strip under the HUD, before its first tab: it goes, and opens there
  const messages = map.getByRole('tab', { name: 'Messages', exact: true })
  await expect(messages).toBeVisible()
  // once the screen has its layout: the HUD's side is under the HUD, and nothing moves any more
  let was = ''
  await expect.poll(async () => {
    const now = JSON.stringify([await hud.boundingBox(), await map.boundingBox()]), still = now === was && (await hud.boundingBox())!.y > 150
    was = now
    return still
  }, { intervals: [400], timeout: 20_000 }).toBe(true)
  const first = hud.getByRole('tab').first()
  const firstName = await first.textContent()
  // again if the screen moved under it after all: the left bar goes a moment after the vehicle is there
  await expect(async () => {
    await drag(messages, await before(first))
    await expect(map.getByRole('tab', { name: 'Messages', exact: true })).toHaveCount(0, { timeout: 2000 })
  }).toPass({ timeout: 40_000 })
  expect((await names(hud))[0]).toBe('Messages')
  await expect(hud.getByRole('tab', { name: 'Messages', exact: true })).toHaveAttribute('aria-selected', 'true')

  // along its strip: to after the tab that was first
  const second = hud.getByRole('tab', { name: firstName!, exact: true })
  await still(hud)
  const box = (await second.boundingBox())!
  await drag(hud.getByRole('tab', { name: 'Messages', exact: true }), { x: box.x + box.width - 3, y: box.y + box.height / 2 })
  await expect.poll(async () => (await names(hud)).slice(0, 2)).toEqual([firstName, 'Messages'])

  // and back under the map, at its end
  await still(hud)
  const last = (await map.boundingBox())!
  await drag(hud.getByRole('tab', { name: 'Messages', exact: true }), { x: last.x + last.width - 60, y: last.y + last.height / 2 })
  await expect.poll(async () => (await names(map)).at(-1)).toBe('Messages')
  await expect(map.getByRole('tab', { name: 'Messages', exact: true })).toHaveAttribute('aria-selected', 'true')

  // let go off every strip, or Escape: nothing moves, and a press without a drag still opens the tab
  await still(map)
  const kept = [await names(hud), await names(map)]
  await drag(map.getByRole('tab', { name: 'Messages', exact: true }), { x: 600, y: 300 })
  expect([await names(hud), await names(map)]).toEqual(kept)
  await page.mouse.move(0, 0)
  const params = map.getByRole('tab', { name: 'Params', exact: true })
  const p = (await params.boundingBox())!
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
  await page.mouse.down()
  await page.mouse.move(p.x + p.width / 2 + 60, p.y - 200, { steps: 5 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect([await names(hud), await names(map)]).toEqual(kept)
  await params.click()
  await expect(params).toHaveAttribute('aria-selected', 'true')

  // kept as TP keeps the tabs
  await expect.poll(async () => Object.keys(await settings(userData)).some((k) => /tab/i.test(k))).toBe(true)
})

test('the tabs under the HUD keep a part of the height, however the bars are dragged, and their menu says that they move', async ({ started: { page } }) => {
  const share = async () => {
    const strip = (await page.getByRole('tablist', { name: 'Vehicle' }).boundingBox())!, hud = (await page.getByRole('separator', { name: 'Size of the HUD' }).boundingBox())!
    const whole = (await page.locator('.body').first().boundingBox())!
    return { tabs: (whole.y + whole.height - hud.y) / whole.height, strip: strip.y + strip.height <= whole.y + whole.height }
  }
  const drag = async (name: string, dx: number, dy: number) => {
    const b = (await page.getByRole('separator', { name }).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
  }
  await expect(page.getByRole('tab', { name: 'Dashboard' })).toBeVisible()
  // the HUD's side as wide as it goes, which makes the HUD as tall as it goes
  await drag('Size of the left side', 900, 0)
  await expect.poll(async () => (await share()).tabs).toBeGreaterThan(0.14)
  expect((await share()).strip).toBe(true)
  await shot(page, 'fly-widest-hud')
  await drag('Size of the HUD', 0, 900)
  expect((await share()).tabs).toBeGreaterThan(0.14)

  // a tab's own menu removes and moves it; off the tabs the strip's says that they are dragged (TP FlightData.cs ShowStripMenu)
  await page.getByRole('tab', { name: 'Dashboard' }).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Remove', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  const strip = (await page.getByRole('tablist', { name: 'Vehicle' }).boundingBox())!, lastTab = (await page.getByRole('tablist', { name: 'Vehicle' }).getByRole('tab').last().boundingBox())!
  await page.mouse.click((lastTab.x + lastTab.width + strip.x + strip.width - 40) / 2, strip.y + strip.height / 2, { button: 'right' })
  await expect(page.getByText('Drag a tab to move it between the left and right strips')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Reset Tabs' })).toBeVisible()
})

test('what a radio reports of its link is offered for a tile', async ({ started: { page } }) => {
  await page.getByRole('tab', { name: 'Dashboard' }).waitFor()
  await page.locator('[data-part="tile"]').first().click({ button: 'right' })
  await choose(page, 'Add Tile...')
  const add = page.getByRole('dialog', { name: 'Add Tile' })
  for (const name of ['Uplink LQ', 'Uplink RSSI 1', 'Uplink SNR 1', 'Downlink LQ', 'Radio Mode', 'TX Power']) await expect(add.getByRole('option', { name: new RegExp(`^${name}`) }).first()).toBeAttached()
  await add.getByRole('option', { name: /^Uplink RSSI 1/ }).first().scrollIntoViewIfNeeded()
  await shot(page, 'dashboard-radio-link')
  await add.getByRole('option', { name: /^Uplink RSSI 1/ }).first().click()
  const tile = page.locator('[data-part="tile"]').filter({ hasText: 'Uplink RSSI 1' })
  await expect(tile).toContainText('-62')
  await expect(tile).toContainText('dBm')
  await shot(page, 'dashboard-radio-tile')
})
