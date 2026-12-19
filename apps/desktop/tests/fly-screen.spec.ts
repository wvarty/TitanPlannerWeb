/** What the FLY screen does under the mouse, with a made-up quad that flies a circle of 160 m: the dashboard, the HUD, the messages, Status and the map. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, shot, test, SMOKE } from './app.ts'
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

test('the dashboard: Titan Planner’s values and colors, moved by dragging, edited, as gauges, each in its own unit, and reset', async ({ started, relaunch }) => {
  const { page, userData } = started
  const tiles = page.locator('.dash .tile'), names = () => tiles.locator('.what .el').allInnerTexts()
  const tile = (name: string | RegExp) => page.locator('.dash').getByRole('group', { name })
  await expect(tiles).toHaveCount(15)
  const first = await names()
  // Resources/DefaultQuickViewSettings.csv
  await expect(tiles.nth(0)).toHaveAttribute('style', /--dark:\s*#ffff80/i)
  await expect(tiles.nth(1)).toHaveAttribute('style', /--dark:\s*#ff8080/i)
  await expect(tiles.nth(8)).toHaveAttribute('style', /--dark:\s*#0080c0/i)
  await expect(tiles.nth(0).locator('.num')).toHaveText(/^2\d\.\d\d$/)
  await both(page, 'dashboard')

  await tiles.nth(0).dragTo(tiles.nth(6))
  await expect.poll(names).toEqual(first.map((n, i) => (i === 0 ? first[6] : i === 6 ? first[0] : n)))

  // Edit Item: its values are in categories, and are searched
  await tiles.nth(2).dblclick()
  const edit = page.getByRole('dialog', { name: 'Edit Item' }), value = edit.getByRole('combobox', { name: 'Value' })
  await value.click()
  const groups = page.getByRole('listbox')
  await expect(groups.getByText('Battery', { exact: true }).first()).toBeVisible()
  const all = await groups.getByRole('option').count()
  await value.fill('satcount')
  await expect.poll(() => groups.getByRole('option').count()).toBeLessThan(all)
  await groups.getByRole('option', { name: /Sat ?Count(?! ?2)/i }).first().click()
  await edit.getByRole('textbox', { name: 'Label' }).fill('Satellites')
  await edit.getByRole('textbox', { name: 'Format' }).fill('0')
  await edit.getByText('Gauge', { exact: true }).click()
  await edit.getByRole('textbox', { name: 'Max' }).fill('10')
  await shot(page, 'dashboard-edit')
  await edit.getByRole('button', { name: 'OK' }).click()
  const sats = tile('Satellites')
  await expect(sats.locator('.gauge text').first()).toHaveText('18')
  // past the end of its gauge it blinks
  await expect(sats.locator('.blink')).toHaveCount(1)
  // in range it does not, and the arc goes three quarters round
  await tiles.nth(0).click({ button: 'right' })
  await choose(page, 'Show as Gauge')
  await expect(tiles.nth(0).locator('.gauge .track')).toHaveAttribute('d', /A100 100 0 1 1 /)
  await expect(tiles.nth(0).locator('.blink')).toHaveCount(0)
  await both(page, 'dashboard-gauges')

  // one value in its own unit
  const speed = tile(/^Ground ?Speed/i), shown = async (t = speed) => Number(await t.locator('.num').textContent()), before = await shown()
  const own = speed.getByRole('button', { name: /^Unit of/ })
  await expect(own).toHaveText('m/s')
  await own.click()
  await choose(page, 'kph')
  await expect.poll(shown).toBeGreaterThan(before * 2.5)
  await expect(tile(/^Air ?Speed/i).getByRole('button', { name: /^Unit of/ })).toHaveText('m/s')

  const kept = await names()
  await expect.poll(async () => Object.values(await settings(userData)).some((v) => v.includes('Satellites'))).toBe(true)
  const { page: again } = await relaunch()
  await expect.poll(() => again.locator('.dash .tile .what .el').allInnerTexts()).toEqual(kept)
  await expect(again.locator('.dash').getByRole('group', { name: /^Ground ?Speed/i }).getByRole('button', { name: /^Unit of/ })).not.toHaveText('m/s')
  await again.locator('.dash .tile').first().click({ button: 'right' })
  await choose(again, 'Reset All')
  await expect.poll(() => again.locator('.dash .tile .what .el').allInnerTexts()).toEqual(first)

  // no data: the last values stay, dim
  await expect(again.locator('.dash .tile.dim')).toHaveCount(0)
  await again.keyboard.press('F12')
  await again.getByRole('button', { name: /^Disconnect/ }).last().click({ timeout: 2000 }).catch(() => undefined)
  await expect(again.locator('.dash .tile.dim')).toHaveCount(15)
  await shot(again, 'dashboard-dim')
})

test('the HUD: its marks open their windows, its menu and the swap with the map', async ({ started: { app, page, userData } }) => {
  const hud = page.locator('.hud').first()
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
  const box = async () => (await page.locator('.hud canvas').first().boundingBox())!
  const menu = async (...names: string[]) => {
    const b = await box()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' })
    await choose(page, ...names)
  }
  const ratio = async () => { const b = await box(); return b.width / b.height }
  expect(await ratio()).toBeCloseTo(16 / 9, 1)
  await menu('Aspect Ratio', '4:3')
  await expect.poll(ratio).toBeCloseTo(4 / 3, 1)
  await menu('Aspect Ratio', '16:9')
  await expect.poll(ratio).toBeCloseTo(16 / 9, 1)

  // the ground's other color
  const brown = await pixels(page, page.locator('.hud').first(), [0, 0, 0], 8)
  const before = await page.locator('.hud').first().screenshot()
  await menu('Alt Ground Color')
  await expect.poll(async () => (await settings(userData))['groundColorToolStripMenuItem']).toBe('False')
  expect(brown).toBeGreaterThan(0)
  expect((await page.locator('.hud').first().screenshot()).equals(before)).toBe(false)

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

test('the map: it glides with the vehicle until it is dragged, zooms in steps too small to see, and keeps the points marked on it', async ({ started: { app, page, userData } }) => {
  const map = page.getByRole('application', { name: 'Map' }), follow = page.getByRole('button', { name: 'Follow', exact: true })
  await page.waitForTimeout(1500)
  const box = (await map.boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const menu = async (x: number, y: number, ...names: string[]) => {
    await page.mouse.click(x, y, { button: 'right' })
    await choose(page, ...names)
  }
  const poi = page.getByRole('dialog', { name: 'Insert POI' }), marker = (name: string) => page.getByRole('img', { name: `POI ${name}` })
  // the vehicle is in the middle
  await menu(mid.x, mid.y, 'POI', 'Insert Here')
  const [lat = 0, lng = 0] = (await page.locator('.fly-where button.pill').innerText()).match(/-?\d+\.\d+/g)!.map(Number)
  const there = async (name: string) => Number(await poi.getByRole('spinbutton', { name }).inputValue())
  expect(Math.abs((await there('Latitude')) - lat)).toBeLessThan(0.0002)
  expect(Math.abs((await there('Longitude')) - lng)).toBeLessThan(0.0002)
  await poi.getByRole('textbox', { name: 'Name' }).fill('Tree')
  await poi.locator('input[type=color]').fill('#12ab34')
  await poi.getByRole('button', { name: 'OK' }).click()
  await expect(marker('Tree').locator('i')).toHaveCSS('border-color', 'rgb(18, 171, 52)')

  // each zoom goes through many sizes
  const bar = page.getByRole('slider', { name: 'Zoom' }).locator('i')
  const sizes = path(bar, 900)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  expect(new Set((await sizes).map((p) => p.y.toFixed(2))).size).toBeGreaterThan(5)

  await page.waitForTimeout(500)
  const moved = (p: { x: number; y: number }[]) => Math.hypot(p.at(-1)!.x - p[0]!.x, p.at(-1)!.y - p[0]!.y)
  const gliding = await path(marker('Tree'), 2500)
  expect(moved(gliding)).toBeGreaterThan(8)
  expect(Math.max(...gliding.slice(1).map((p, i) => Math.hypot(p.x - gliding[i]!.x, p.y - gliding[i]!.y)))).toBeLessThan(6)
  await expect(follow).toHaveAttribute('aria-pressed', 'true')

  // dragging: the ground stays under the pointer, and the map no longer follows
  const from = (await path(marker('Tree'), 1))[0]!
  await page.mouse.move(mid.x - 60, mid.y - 120)
  await page.mouse.down()
  await page.mouse.move(mid.x + 60, mid.y - 60, { steps: 12 })
  await page.waitForTimeout(200)
  const held = (await path(marker('Tree'), 1))[0]!
  expect(Math.hypot(held.x - from.x - 120, held.y - from.y - 60)).toBeLessThan(12)
  await page.mouse.up()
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
  await expect.poll(() => pixels(page, map, track)).toBeGreaterThan(60)
  const long = await pixels(page, map, track)
  await tab(page, 'Actions')
  await page.getByRole('button', { name: 'Clear Track' }).click()
  await expect.poll(() => pixels(page, map, track)).toBeLessThan(long / 3)

  // points: changed, dragged, written, and read without doubles
  await menu(mid.x + 120, mid.y + 120, 'POI', 'Insert Here')
  await poi.getByRole('textbox', { name: 'Name' }).fill('Gate')
  await page.keyboard.press('Enter')
  await marker('Gate').click({ button: 'right' })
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
  await marker('Tree').click({ button: 'right' })
  await choose(page, 'Delete')
  await expect(marker('Tree')).toHaveCount(0)
  await menu(mid.x - 160, mid.y + 160, 'POI', 'Import')
  await expect(page.getByText('1 POI imported, 1 already here')).toBeVisible()
  await expect(page.getByRole('img', { name: /^POI / })).toHaveCount(2)
  await writeFile(file, 'nothing of use')
  await menu(mid.x - 160, mid.y + 160, 'POI', 'Import')
  await expect(page.getByText('No POIs found to import')).toBeVisible()
  // PLAN has the same ones, and clears them after a question
  await page.getByRole('button', { name: 'PLAN', exact: true }).click()
  await expect(page.getByRole('img', { name: /^POI / })).toHaveCount(2)
  await both(page, 'plan-map')
  await page.getByRole('application', { name: 'Plan map' }).click({ button: 'right', position: { x: 300, y: 300 } })
  await choose(page, 'POI', 'Clear All')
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
  }
  const before = (el: { boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> }) => el.boundingBox().then((b) => ({ x: b!.x + 3, y: b!.y + b!.height / 2 }))

  // Messages under the map to the strip under the HUD, before its first tab: it goes, and opens there
  const messages = map.getByRole('tab', { name: 'Messages', exact: true })
  await expect(messages).toBeVisible()
  const first = hud.getByRole('tab').first()
  const firstName = await first.textContent()
  await drag(messages, await before(first))
  await expect(map.getByRole('tab', { name: 'Messages', exact: true })).toHaveCount(0)
  expect((await names(hud))[0]).toBe('Messages')
  await expect(hud.getByRole('tab', { name: 'Messages', exact: true })).toHaveAttribute('aria-selected', 'true')

  // along its strip: to after the tab that was first
  const second = hud.getByRole('tab', { name: firstName!, exact: true })
  const box = (await second.boundingBox())!
  await drag(hud.getByRole('tab', { name: 'Messages', exact: true }), { x: box.x + box.width - 3, y: box.y + box.height / 2 })
  expect((await names(hud)).slice(0, 2)).toEqual([firstName, 'Messages'])

  // and back under the map, at its end
  const last = (await map.boundingBox())!
  await drag(hud.getByRole('tab', { name: 'Messages', exact: true }), { x: last.x + last.width - 60, y: last.y + last.height / 2 })
  expect((await names(map)).at(-1)).toBe('Messages')
  await expect(map.getByRole('tab', { name: 'Messages', exact: true })).toHaveAttribute('aria-selected', 'true')

  // let go off every strip, or Escape: nothing moves, and a press without a drag still opens the tab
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

test.describe('with a map whose terms are restricted', () => {
  test.use({ settings: { ...home, MapType: 'GoogleHybridMap' } })
  test('its note in the 2D Map Settings is on a line of its own, under the map type', async ({ started: { page } }) => {
    await page.getByRole('button', { name: '2D Map Settings' }).click()
    const set = page.getByRole('dialog', { name: '2D Map Settings' })
    const note = set.getByText(/^This map’s terms limit/)
    await expect(note).toBeVisible()
    const label = (await set.getByText('Type', { exact: true }).boundingBox())!
    const box = (await set.getByRole('combobox', { name: 'Map type' }).or(set.getByRole('button', { name: /^Map type/ })).first().boundingBox())!
    const n = (await note.boundingBox())!
    expect(n.y).toBeGreaterThanOrEqual(Math.max(label.y + label.height, box.y + box.height))
    await shot(page, 'map-settings-restricted')
  })
})
