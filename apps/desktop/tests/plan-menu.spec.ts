/** Every item of the menu of PLAN's map does what it says. With a made-up quad. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect, shot, test } from './app.ts'

const home = { TXT_homelat: '-27.7654', TXT_homelng: '153.3301', TXT_homealt: '12', maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' }
test.use({ query: 'fake=1', settings: home })
test.setTimeout(90_000)

const files = (app: ElectronApplication, open: string[], save = '') => app.evaluate(({ dialog }, o) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: o.open.length === 0, filePaths: o.open })
  dialog.showSaveDialog = () => Promise.resolve({ canceled: !o.save, filePath: o.save })
}, { open, save })
const rows = (page: Page) => page.getByRole('grid', { name: 'Waypoints' }).locator('.plan-row')
const command = (page: Page, n: number) => page.getByRole('combobox', { name: `Command of ${n}`, exact: true })
const cell = (page: Page, name: string | RegExp) => page.getByRole('grid', { name: 'Waypoints' }).getByRole('textbox', { name })
const sent = (page: Page) => page.evaluate(() => (globalThis as unknown as { fakeSent: [string, Record<string, unknown>][] }).fakeSent)
async function open(page: Page) {
  await page.getByRole('button', { name: 'PLAN', exact: true }).click()
  const map = page.getByRole('application', { name: 'Plan map' })
  await expect(map.locator('.maplibregl-canvas')).toBeVisible()
  await expect(rows(page)).toHaveCount(7)
  const box = (await map.boundingBox())!
  return { map, at: (dx: number, dy: number) => ({ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }) }
}
/** Answers the questions an item asks, one after the other. */
async function answer(page: Page, ...values: (string | [label: string | RegExp, value: string])[]): Promise<void> {
  for (const v of values) {
    const box = typeof v === 'string' ? page.getByRole('dialog').last().getByRole('textbox') : page.getByRole('textbox', { name: v[0] })
    await box.fill(typeof v === 'string' ? v : v[1])
    await box.press('Enter')
    await page.waitForTimeout(120) // the next question has the same box
  }
}

/** A square of 200 m around a place, as a Polygon shapefile: ESRI Shapefile Technical Description, July 1998. */
function shapefile(lat: number, lng: number): Buffer {
  const d = 0.001, ring = [[lng - d, lat - d], [lng - d, lat + d], [lng + d, lat + d], [lng + d, lat - d], [lng - d, lat - d]]
  const bounds = [lng - d, lat - d, lng + d, lat + d], body = 4 + 32 + 8 + 4 + 16 * ring.length
  const b = Buffer.alloc(100 + 8 + body)
  b.writeInt32BE(9994, 0)
  b.writeInt32BE(b.length / 2, 24)
  b.writeInt32LE(1000, 28)
  b.writeInt32LE(5, 32)
  bounds.forEach((v, i) => { b.writeDoubleLE(v, 36 + 8 * i) })
  b.writeInt32BE(1, 100)
  b.writeInt32BE(body / 2, 104)
  b.writeInt32LE(5, 108)
  bounds.forEach((v, i) => { b.writeDoubleLE(v, 112 + 8 * i) })
  b.writeInt32LE(1, 144)
  b.writeInt32LE(ring.length, 148)
  ring.flat().forEach((v, i) => { b.writeDoubleLE(v, 156 + 8 * i) })
  return b
}
const saved = async (userData: string) => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>

test('each item of the map’s menu', async ({ started: { app, page, userData } }) => {
  const { at } = await open(page)
  const item = (name: string): Locator => {
    const text = { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}( ?Del)?$`) }
    return page.getByRole('menuitem', text).or(page.getByRole('menuitemcheckbox', text))
  }
  const labels = () => page.getByRole('menu').last().locator('[role^=menuitem]').allInnerTexts().then((all) => all.map((t) => t.split('\n')[0]!.trim()))
  const pressed = new Set<string>(), place = at(260, -90)
  const menu = async (...names: string[]) => {
    await page.mouse.click(place.x, place.y, { button: 'right' })
    for (const name of names) await item(name).click()
    pressed.add(names.join(' > '))
  }
  // all there are, with what is in each part
  const all: string[] = []
  await page.mouse.click(place.x, place.y, { button: 'right' })
  const walk = async (path: string[]): Promise<void> => {
    for (const name of await labels()) {
      const here = [...path, name]
      if (await item(name).getAttribute('aria-haspopup')) {
        const open = await page.getByRole('menu').count()
        await item(name).click()
        await expect(page.getByRole('menu')).toHaveCount(open + 1)
        // resting on it opens it as well, a little later
        await page.waitForTimeout(150)
        await walk(here)
        await page.keyboard.press('ArrowLeft')
        await expect(page.getByRole('menu')).toHaveCount(open)
      } else all.push(here.join(' > '))
    }
  }
  await walk([])
  await page.keyboard.press('Escape')

  let n = 7
  // the table draws only the rows in sight
  const count = () => expect(page.getByText(new RegExp(`^${n} waypoints?$`))).toBeVisible()
  const added = async (what: string, at = ++n) => {
    await count()
    await expect(command(page, at)).toContainText(what)
  }
  await menu('Insert', 'Waypoint Here')
  await answer(page, '3')
  await added('WAYPOINT', (n++, 4))
  await menu('Insert', 'Waypoint at Vehicle')
  n++
  await count()
  await menu('Insert', 'Spline WP')
  await answer(page, String(n))
  await added('SPLINE_WAYPOINT')
  await menu('Insert', 'Loiter', 'Forever')
  await added('LOITER_UNLIM')
  await menu('Insert', 'Loiter', 'Time')
  await answer(page, '25')
  await added('LOITER_TIME')
  await expect(cell(page, new RegExp(`^.+ of ${n}$`)).first()).toHaveValue('25')
  await menu('Insert', 'Loiter', 'Circles')
  await answer(page, '4')
  await added('LOITER_TURNS')
  await menu('Insert', 'Jump', 'Start')
  await answer(page, '2')
  await added('DO_JUMP')
  await menu('Insert', 'Jump', 'WP #')
  await answer(page, '3', '6')
  await added('DO_JUMP')
  await expect(cell(page, new RegExp(`^.+ of ${n}$`)).nth(0)).toHaveValue('3')
  await expect(cell(page, new RegExp(`^.+ of ${n}$`)).nth(1)).toHaveValue('6')
  await menu('Insert', 'Takeoff')
  await answer(page, '15')
  await added('TAKEOFF')
  await menu('Insert', 'Land')
  await added('LAND')
  await menu('Insert', 'RTL')
  await added('RETURN_TO_LAUNCH')
  await menu('Insert', 'Set ROI')
  await added('DO_SET_ROI')

  await menu('Delete')
  n--
  await count()
  await menu('Enter UTM Coord')
  // zone 56 south, some 600 m from home
  await answer(page, '56S', '532600', '6928700')
  await added('WAYPOINT')
  expect(Number(await cell(page, `Lat of ${n}`).inputValue())).toBeCloseTo(-27.76, 1)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
  await shot(page, 'plan-menu')

  await menu('Clear')
  await expect(page.getByText('No waypoints yet. Click on the map to add one.')).toBeVisible()
  await menu('Map Tool', 'Zoom To', 'Zoom to Home')
  await expect.poll(async () => Number((await saved(userData))['maplast_lat']), { timeout: 8000 }).toBeCloseTo(-27.7654, 4)
  // three of them, to be turned, measured and reversed
  const lat = async (i: number) => Number(await cell(page, `Lat of ${i}`).inputValue())
  for (const [x, y] of [[-150, -100], [0, -130], [150, -60]] as const) {
    const p = at(x, y)
    await page.mouse.click(p.x, p.y)
    await page.waitForTimeout(80)
  }
  await expect(rows(page)).toHaveCount(3)
  const was = [await lat(1), await lat(2), await lat(3)]
  await menu('Map Tool', 'Reverse WPs')
  await expect.poll(async () => [await lat(1), await lat(2), await lat(3)]).toEqual(was.toReversed())
  await menu('Modify Alt')
  await answer(page, '20')
  await expect(cell(page, 'Alt (m) of 1')).toHaveValue('120')

  const mark = (name: string) => page.getByRole('button', { name, exact: true }).boundingBox().then((b) => b!)
  const [a, b] = [await mark('Waypoint 1'), await mark('Waypoint 3')]
  await menu('Map Tool', 'Rotate Map')
  await answer(page, '180')
  await expect.poll(async () => Math.sign((await mark('Waypoint 1')).x - (await mark('Waypoint 3')).x)).toBe(-Math.sign(a.x - b.x))
  await menu('Map Tool', 'Rotate Map')
  await answer(page, '0')
  await expect.poll(async () => Math.abs((await mark('Waypoint 1')).x - a.x)).toBeLessThan(2)
  await menu('Map Tool', 'Measure Distance')
  for (const x of [-60, 60]) {
    const p = at(x, -20)
    await page.mouse.click(p.x, p.y)
    await page.waitForTimeout(150)
  }
  await expect(page.getByText(/^Distance: \d+ m AZ: 90°$/)).toBeVisible()
  await page.getByRole('button', { name: 'OK' }).click()
  await menu('Map Tool', 'Zoom To', 'Zoom to Mission')
  await page.waitForTimeout(700)
  for (const i of [1, 2, 3]) await expect(page.getByRole('button', { name: `Waypoint ${i}`, exact: true })).toBeInViewport()
  await menu('Map Tool', 'Zoom To', 'Zoom to Vehicle')
  // it is on its circle of 160 m, 180 m north of home
  await expect.poll(async () => {
    const s = await saved(userData), north = (Number(s['maplast_lat']) + 27.7654) * 111_320 - 180, east = (Number(s['maplast_lng']) - 153.3301) * 98_500 - 60
    return Math.abs(Math.hypot(north, east) - 160)
  }, { timeout: 8000 }).toBeLessThan(15)

  for (const [name, text] of [['Prefetch', 'What is on the screen'], ['Prefetch WP Path', 'The map along the mission']] as const) {
    await menu('Map Tool', name)
    const ask = page.getByRole('dialog', { name: 'Prefetch' })
    await expect(ask).toContainText(text)
    await expect(ask).toContainText(/: [\d,]+ tiles/)
    await ask.getByRole('button', { name: 'Cancel' }).click()
  }
  await menu('Map Tool', 'View KML')
  await expect(page.getByRole('button', { name: 'Turn on' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Turn on' })).toHaveCount(0)
  const kml = join(userData, 'field.kml')
  await writeFile(kml, '<kml><Document><Placemark><name>Edge</name><LineString><coordinates>153.33,-27.765,0 153.335,-27.762,0</coordinates></LineString></Placemark></Document></kml>')
  await files(app, [kml])
  await menu('Map Tool', 'KML Overlay')
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await expect(page.getByText('Zoom to field.kml?')).toBeVisible()
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await page.waitForTimeout(500)
  await menu('Map Tool', 'Clear KML Overlay')
  await page.mouse.click(place.x, place.y, { button: 'right' })
  await item('Map Tool').click()
  await expect(item('Clear KML Overlay')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await menu('Map Tool', 'Edit Style')
  const style = page.getByRole('dialog', { name: 'Mission Style' })
  await expect(style).toBeVisible()
  await style.getByRole('button', { name: 'Cancel' }).click()
  await menu('Map Tool', 'Use Legacy Overlay')
  await expect.poll(async () => (await saved(userData))['UseWPOverlay2']).toBe('False')
  await page.mouse.click(place.x, place.y, { button: 'right' })
  await item('Map Tool').click()
  await expect(item('Use Legacy Overlay')).toHaveAttribute('aria-checked', 'true')
  await expect(item('Edit Style')).toHaveAttribute('aria-disabled', 'true')
  await item('Use Legacy Overlay').click()

  await menu('Tracker Home')
  await answer(page, '33')
  await expect.poll(async () => (await sent(page)).filter(([m]) => m === 'plan.places').map(([, p]) => p['tracker']).filter(Boolean).at(-1)).toMatchObject({ alt: 33 })
  await menu('Set Home Here')
  await page.waitForTimeout(300)
  const answered = page.getByRole('dialog').last()
  if (await answered.isVisible()) await page.keyboard.press('Enter')
  await expect.poll(async () => (await saved(userData))['TXT_homelat']).not.toBe('-27.7654')

  // points of interest: the rest is in fly-screen.spec
  const poi = page.getByRole('img', { name: 'POI Shed' }), points = join(userData, 'points.txt')
  await menu('POI', 'Insert Here')
  await answer(page, ['Name', 'Shed'])
  await expect(poi).toBeVisible()
  await files(app, [points], points)
  await menu('POI', 'Export')
  await expect(page.getByText('1 POI exported to points.txt')).toBeVisible()
  await menu('POI', 'Clear All')
  await page.getByRole('button', { name: /^Delete/ }).last().click()
  await expect(poi).toHaveCount(0)
  await menu('POI', 'Import')
  await expect(poi).toBeVisible()

  const card = page.getByRole('region', { name: 'Polygon' }), poly = join(userData, 'field.poly'), shp = join(userData, 'field.shp')
  const gone = async () => {
    await expect(card).toBeVisible()
    await card.getByRole('button', { name: 'Delete' }).click()
    await expect(card).toBeHidden()
  }
  await menu('Polygon', 'Draw a Polygon')
  for (const [x, y] of [[-100, -150], [40, -150], [40, -30]] as const) {
    const p = at(x, y)
    await page.mouse.click(p.x, p.y)
    await page.waitForTimeout(80)
  }
  await page.keyboard.press('Escape')
  await expect(card).toBeVisible()
  const area = await card.innerText()
  await files(app, [poly], poly)
  await menu('Polygon', 'Save Polygon')
  await expect(page.getByText('Saved field.poly')).toBeVisible()
  await gone()
  await menu('Polygon', 'Load Polygon', 'From File')
  await expect(card).toBeVisible()
  expect((await card.innerText()).match(/[\d.,]+ ?(m²|ha|km²)/)?.[0]).toBe(area.match(/[\d.,]+ ?(m²|ha|km²)/)?.[0])
  await gone()
  await writeFile(shp, shapefile(-27.7654, 153.3301))
  await files(app, [shp])
  await menu('Polygon', 'Load Polygon', 'From SHP')
  await gone()
  await menu('Polygon', 'Load Polygon', 'From Current Waypoints')
  await page.getByRole('button', { name: 'No', exact: true }).click()
  await gone()
  await expect(rows(page)).toHaveCount(3)

  // the generators open their windows; what they make: plan-generators.spec
  await menu('Insert', 'Fixed Wing Autoland')
  const land = page.getByRole('complementary', { name: 'Fixed Wing Autoland' })
  await land.getByRole('button', { name: 'Remove sequence' }).click()
  await expect(land).toHaveCount(0)
  for (const name of all.filter((x) => x.startsWith('Insert > Advanced > ')).map((x) => x.split(' > ')[2]!)) {
    if (name === 'Fix mission top/bottom') continue // a plugin's: plugins.spec
    await menu('Insert', 'Advanced', name)
    const w = page.getByRole('dialog').or(page.getByRole('alertdialog')).last()
    await expect(w, name).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog').or(page.getByRole('alertdialog')), name).toHaveCount(0)
  }
  // plugins' items, each pressed in its own test: plugins.spec, plugins-tools.spec
  expect(all.filter((x) => !pressed.has(x))).toEqual(['Insert > Advanced > Fix mission top/bottom', 'Map Tool > Make Terrain DAT'])

  // what a fence and the rally points have under Insert
  const tab = (name: RegExp) => page.getByRole('radio', { name }).click()
  await tab(/^Fence/)
  const hint = page.getByRole('alertdialog', { name: 'Fence' })
  if (await hint.isVisible({ timeout: 1000 }).catch(() => false)) await hint.getByRole('button', { name: 'OK' }).click()
  await menu('Insert', 'Fence Circle Here')
  await expect(rows(page)).toHaveCount(1)
  await menu('Insert', 'Fence Circle at Vehicle')
  await expect(rows(page)).toHaveCount(2)
  await menu('Insert', 'Fence Circle Around Home')
  await page.getByRole('dialog').getByRole('textbox').fill('250')
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveCount(3)
  await menu('Insert', 'Return Point Here')
  await expect(rows(page)).toHaveCount(4)
  await menu('Insert', 'Move Return Point Here')
  await expect(rows(page)).toHaveCount(4)
  await tab(/^Rally/)
  await menu('Insert', 'Rally Point Here')
  await expect(rows(page)).toHaveCount(1)
  await menu('Insert', 'Rally Point at Vehicle')
  await expect(rows(page)).toHaveCount(2)
})
