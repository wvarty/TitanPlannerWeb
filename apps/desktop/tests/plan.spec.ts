/** The PLAN screen with a made-up vehicle, and one with none. Against ArduPilot: apps/desktop/test/plan.sitl.test.ts. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, resize, shot, test, SMOKE } from './app.ts'

const home = { TXT_homelat: '-27.7654', TXT_homelng: '153.3301', TXT_homealt: '12', maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' }
test.use({ query: 'fake=0', settings: home })

/** The next open and save dialogs answer with these. */
const dialogs = (app: ElectronApplication, open: string[], save?: string) => app.evaluate(({ dialog }, o) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: o.open.length === 0, filePaths: o.open })
  dialog.showSaveDialog = () => Promise.resolve({ canceled: !o.save, filePath: o.save ?? '' })
}, { open, save })
async function open(page: Page) {
  await page.getByRole('button', { name: 'PLAN', exact: true }).click()
  const map = page.getByRole('application', { name: 'Plan map' })
  await expect(map.locator('.maplibregl-canvas')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Mission/ })).toBeVisible()
  const box = (await map.boundingBox())!
  /** a press so far from the middle of the map */
  const at = (dx: number, dy: number) => ({ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy })
  const click = async (dx: number, dy: number, options?: Parameters<Page['mouse']['click']>[2]) => {
    const p = at(dx, dy)
    await page.mouse.click(p.x, p.y, options)
    await page.waitForTimeout(80)
  }
  return { map, at, click }
}
const rows = (page: Page) => page.getByRole('grid', { name: 'Waypoints' }).locator('.plan-row')
const cell = (page: Page, name: string | RegExp) => page.getByRole('grid', { name: 'Waypoints' }).getByRole('textbox', { name })
const undo = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
const held = process.platform === 'darwin' ? 'Meta' : 'Control'

test('a mission is drawn by clicking, edited in the table, undone, saved and loaded', async ({ started: { app, page, userData } }) => {
  const { click, at } = await open(page)
  for (const [x, y] of [[-200, -60], [0, -110], [180, -40]] as const) await click(x, y)
  await expect(rows(page)).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Waypoint 3' })).toBeVisible()
  await expect(page.getByLabel('Estimate')).toContainText('3 waypoints')

  // the table
  const alt = cell(page, 'Alt (m) of 2')
  await expect(alt).toHaveValue('100')
  await alt.fill('55')
  await alt.press('Enter')
  await expect(alt).toHaveValue('55')
  await page.getByRole('combobox', { name: 'Command of 2' }).click()
  await page.getByRole('option', { name: 'LOITER_TURNS', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 2' })).toContainText('LOITER_TURNS')
  await page.getByRole('button', { name: 'Move 3 up' }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 3' })).toContainText('LOITER_TURNS')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 2' })).toContainText('LOITER_TURNS')
  await page.keyboard.press(undo)
  await expect(page.getByRole('combobox', { name: 'Command of 2' })).toContainText('WAYPOINT')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 2' })).toContainText('LOITER_TURNS')

  // dragging a marker is one step
  const lat = cell(page, 'Lat of 1'), before = await lat.inputValue()
  const from = at(-200, -60)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 30, from.y + 60, { steps: 5 })
  await expect(page.getByText(/from the last/)).toBeVisible()
  await page.mouse.up()
  await expect(lat).not.toHaveValue(before)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(lat).toHaveValue(before)

  // files
  const file = join(userData, 'drawn.waypoints')
  await dialogs(app, [file], file)
  await page.getByRole('button', { name: 'Save File' }).click()
  await expect(page.getByText('Saved drawn.waypoints')).toBeVisible()
  const text = await readFile(file, 'utf8')
  expect(text).toMatch(/^QGC WPL 110\r?\n0\t/)
  expect(text.trim().split('\n')).toHaveLength(5)
  await page.getByRole('button', { name: 'Clear All' }).click()
  await expect(page.getByText('No waypoints yet. Click on the map to add one.')).toBeVisible()
  await page.getByRole('button', { name: 'Load File' }).click()
  await page.getByRole('menuitem', { name: /Load WP File/ }).click()
  await expect(rows(page)).toHaveCount(3)
  await expect(cell(page, /^Alt.* of 2$/)).toHaveValue('55')
  await expect(page.getByRole('combobox', { name: 'Command of 2' })).toContainText('LOITER_TURNS')
})

test('a menu inside a menu opens beside its item, whichever was open before', async ({ started: { page } }) => {
  const { at } = await open(page)
  const item = (name: string) => page.getByRole('menuitem', { name, exact: true })
  const p = at(-100, -100)
  await page.mouse.click(p.x, p.y, { button: 'right' })
  await item('Insert').hover()
  await item('Loiter').hover()
  await expect(item('Forever')).toBeVisible()
  await item('POI').hover()
  await expect(item('Loiter')).toHaveCount(0)
  await item('Insert').hover()
  await expect(item('Loiter')).toBeVisible()
  // what was open in it before is not now
  await expect(item('Forever')).toHaveCount(0)
  await item('Loiter').hover()
  await expect(item('Forever')).toBeVisible()
  const from = (await item('Loiter').boundingBox())!, to = (await item('Forever').boundingBox())!
  expect(Math.abs(to.y - from.y)).toBeLessThan(80)
  expect(Math.min(Math.abs(to.x - from.x - from.width), Math.abs(from.x - to.x - to.width))).toBeLessThan(40)
  // an item crossed on the way does not open in its place
  const [poi, waypoint] = [(await item('POI').boundingBox())!, (await item('Waypoint Here').boundingBox())!]
  await page.mouse.move(poi.x + poi.width - 10, poi.y + 10)
  await page.mouse.move(waypoint.x + 20, waypoint.y + 10)
  await page.waitForTimeout(300)
  await expect(item('Waypoint Here')).toBeVisible()
})

test('each plan has its own table and its own undo, and a polygon becomes a fence', async ({ started: { page } }) => {
  const { click, map } = await open(page)
  await click(-100, -80)
  await click(100, -80)
  await page.getByRole('radio', { name: /^Fence/ }).click()
  await expect(page.getByText(/^Draw or load a polygon with the round polygon button/)).toBeVisible()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByText('Nothing here yet. Click on the map to add to it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled({ enabled: false })

  await map.getByRole('button', { name: 'Polygon', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Draw a Polygon' }).click()
  await expect(page.getByText('Click to place each corner')).toBeVisible()
  for (const [x, y] of [[-220, -120], [220, -120], [220, 30], [-220, 30]] as const) await click(x, y)
  await click(-220, -120)
  const card = page.getByRole('region', { name: 'Polygon' })
  await expect(card).toContainText('Area')
  await card.getByRole('radio', { name: 'Fence Inclusion' }).click()
  await expect(card).toContainText('Inclusion Fence')
  await expect(rows(page)).toHaveCount(4)
  await expect(page.getByRole('combobox', { name: 'Command of 1' })).toContainText('FENCE_POLYGON_VERTEX_INCLUSION')
  await card.getByRole('radio', { name: 'Fence Exclusion' }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 1' })).toContainText('FENCE_POLYGON_VERTEX_EXCLUSION')
  await card.getByRole('button', { name: 'Done' }).click()
  // a circle to stay out of, as large as WP Radius
  await click(0, -40)
  await expect(rows(page)).toHaveCount(5)
  await expect(cell(page, 'Radius (m) of 5')).toHaveValue('30')
  await page.keyboard.press(undo)
  await expect(rows(page)).toHaveCount(4)

  // Ctrl picks only waypoints
  await page.keyboard.down(held)
  await click(10, -40)
  await page.getByRole('button', { name: 'Fence point 1' }).click()
  await page.keyboard.up(held)
  await expect(page.locator('.plan-row.picked')).toHaveCount(0)
  await expect(rows(page)).toHaveCount(4)

  await page.getByRole('radio', { name: /^Mission/ }).click()
  await expect(rows(page)).toHaveCount(2)
  await page.getByRole('radio', { name: /^Rally/ }).click()
  await click(40, 40)
  await expect(page.getByRole('combobox', { name: 'Command of 1' })).toContainText('RALLY_POINT')
  await page.getByRole('radio', { name: /^Fence/ }).click()
  await expect(rows(page)).toHaveCount(4)
})

test('picking with a box, deleting, the menu and the plan that stays', async ({ started: { page } }) => {
  const { click, at } = await open(page)
  for (const [x, y] of [[-200, -60], [-100, -100], [180, -40]] as const) await click(x, y)
  const a = at(-240, -140), b = at(-60, -20)
  await page.keyboard.down(held)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up(held)
  await expect(page.locator('.plan-row.picked')).toHaveCount(2)
  await page.keyboard.press('Delete')
  await expect(rows(page)).toHaveCount(1)
  await page.keyboard.press(undo)
  await expect(rows(page)).toHaveCount(3)

  // two picked one by one move together, in one step
  const lat = (n: number) => cell(page, `Lat of ${n}`).inputValue()
  const before = [await lat(1), await lat(2), await lat(3)]
  await page.keyboard.down(held)
  await page.getByRole('button', { name: 'Waypoint 1', exact: true }).click()
  await page.getByRole('button', { name: 'Waypoint 2', exact: true }).click()
  await page.keyboard.up(held)
  await expect(page.locator('.plan-row.picked')).toHaveCount(2)
  const grip = at(-200, -60)
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  await page.mouse.move(grip.x + 10, grip.y + 30, { steps: 4 })
  await page.mouse.up()
  const moved = [await lat(1), await lat(2), await lat(3)].map((v, i) => Number(v) - Number(before[i]))
  expect(moved[0]).toBeLessThan(0)
  expect(moved[1]).toBeCloseTo(moved[0]!, 6)
  expect(moved[2]).toBe(0)
  await page.keyboard.press(undo)
  expect([await lat(1), await lat(2), await lat(3)]).toEqual(before)

  // beside a row, from its menu: between the two on the map
  for (const [name, row] of [['Add Below', 0], ['Add Above', 1]] as const) {
    await page.locator('.plan-row .num').nth(row).click({ button: 'right' })
    await page.getByRole('menuitem', { name, exact: true }).click()
    await expect(rows(page)).toHaveCount(4)
    expect(Number(await lat(2))).toBeCloseTo((Number(before[0]) + Number(before[1])) / 2, 5)
    await page.keyboard.press(undo)
    await expect(rows(page)).toHaveCount(3)
  }

  await page.getByRole('button', { name: 'Add a waypoint between 1 and 2' }).click()
  await expect(rows(page)).toHaveCount(4)
  await page.keyboard.press(undo)
  // a row dragged by its number
  const numbers = page.locator('.plan-row .num')
  const first = (await numbers.nth(0).boundingBox())!
  await page.mouse.move(first.x + 8, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(first.x + 8, first.y + 72, { steps: 5 })
  await page.mouse.up()
  expect([await lat(1), await lat(2), await lat(3)]).toEqual([before[1], before[2], before[0]])
  await page.keyboard.press(undo)

  await click(60, -130, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Insert' }).hover()
  await page.getByRole('menuitem', { name: 'RTL' }).click()
  await expect(page.getByRole('combobox', { name: 'Command of 4' })).toContainText('RETURN_TO_LAUNCH')
  await click(60, -130, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Modify Alt' }).click()
  await page.getByRole('textbox', { name: /alt change/ }).fill('*2')
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(cell(page, 'Alt (m) of 1')).toHaveValue('200')

  await page.getByRole('button', { name: 'FLY', exact: true }).click()
  await page.getByRole('button', { name: 'PLAN', exact: true }).click()
  await expect(rows(page)).toHaveCount(4)
})

test('a file dropped on the map is loaded, and one that is none says so', SMOKE, async ({ started: { page } }) => {
  await open(page)
  const drop = (name: string, text: string) => page.evaluate(([n, t]) => {
    const data = new DataTransfer()
    data.items.add(new File([t!], n!))
    document.querySelector('.plan-map .maplibregl-canvas')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  }, [name, text])
  await drop('line.kml', '<kml><Document><Placemark><LineString><coordinates>153.33,-27.765,60 153.335,-27.762,0</coordinates></LineString></Placemark></Document></kml>')
  await expect(rows(page)).toHaveCount(2)
  await expect(cell(page, 'Alt (m) of 1')).toHaveValue('60')
  await drop('notes.pdf', 'x')
  await expect(page.getByText("notes.pdf isn't a file a plan can be loaded from.")).toBeVisible()
})

test('home, measuring, the polygon’s card, the profile, the style and the docking', async ({ started: { page } }) => {
  const { click, map } = await open(page)
  await click(-150, -90)
  await click(150, -60)
  await page.getByRole('button', { name: /^Home/ }).last().click()
  const home = page.getByRole('dialog', { name: 'Home' })
  await home.getByRole('textbox', { name: 'Latitude' }).fill('95')
  await home.getByRole('button', { name: 'Set Home' }).click()
  await expect(home.getByRole('alert')).toHaveText('The latitude is a number from -90 to 90.')
  await home.getByRole('textbox', { name: 'Latitude' }).fill('-27.766')
  await home.getByRole('button', { name: 'Set Home' }).click()
  await expect(page.getByText('-27.76600')).toBeVisible()

  await click(0, -130, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Map Tool' }).hover()
  await page.getByRole('menuitem', { name: 'Measure Distance' }).click()
  await click(-60, -130)
  await expect(page.getByText('Click where to measure to')).toBeVisible()
  await click(60, -130)
  await expect(page.getByText(/^Distance: \d+ m AZ: 90°$/)).toBeVisible()
  await page.getByRole('button', { name: 'OK' }).click()

  await map.getByRole('button', { name: 'Polygon', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Draw a Polygon' }).click()
  for (const [x, y] of [[-40, -150], [60, -150], [60, -20]] as const) await click(x, y)
  await page.keyboard.press('Escape')
  const card = page.getByRole('region', { name: 'Polygon' })
  const area = await card.innerText()
  await card.getByRole('button', { name: 'Offset' }).click()
  expect(await card.innerText()).not.toBe(area)
  await card.getByRole('button', { name: 'Delete' }).click()
  await expect(card).toBeHidden()
  await expect(rows(page)).toHaveCount(2)

  const profile = page.getByRole('region', { name: 'Terrain profile' })
  const chart = (await profile.getByRole('img').boundingBox())!
  await page.mouse.move(chart.x + 200, chart.y + 40)
  await page.mouse.down()
  await page.mouse.move(chart.x + 500, chart.y + 40, { steps: 3 })
  await page.mouse.up()
  await profile.getByRole('button', { name: 'Show all' }).click()
  await expect(profile.getByRole('button', { name: 'Show all' })).toBeHidden()
  await profile.getByRole('button', { name: 'Fold the terrain profile' }).click()
  await expect(profile.getByRole('img')).toBeHidden()

  await click(0, -130, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Map Tool' }).hover()
  await page.getByRole('menuitem', { name: 'Edit Style' }).click()
  const style = page.getByRole('dialog', { name: 'Mission Style' })
  await style.getByRole('option', { name: 'Return path' }).click()
  await style.getByRole('button', { name: 'Move the rule up' }).click()
  await style.getByRole('button', { name: 'Save As' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Mine')
  await page.getByRole('dialog', { name: 'Save As' }).getByRole('button', { name: 'Save', exact: true }).click()
  await style.getByRole('button', { name: 'OK' }).click()
  await expect(style).toBeHidden()

  await page.getByRole('button', { name: 'Switch Docking' }).click()
  await expect(page.getByRole('separator', { name: 'Size of the table' })).toHaveAttribute('aria-orientation', 'vertical')
  await expect(rows(page)).toHaveCount(2)
  await shot(page, 'plan-right')
})

test.describe('with a vehicle', () => {
  test.use({ query: 'fake=1' })
  test('its mission is shown, read again and written', async ({ started: { page, userData } }) => {
    const { click } = await open(page)
    await expect(rows(page)).toHaveCount(7)
    await expect(page.getByRole('combobox', { name: 'Command of 1' })).toContainText('TAKEOFF')
    await page.getByRole('button', { name: 'Zoom to' }).click()
    await page.getByRole('menuitem', { name: 'Zoom to Mission' }).click()
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'Waypoint 4' }).click()
    await expect(page.getByRole('region', { name: 'Waypoint 4' })).toContainText('Altitude')
    await shot(page, 'plan')
    await page.evaluate(() => { document.documentElement.dataset['theme'] = 'light' })
    await shot(page, 'plan-light')
    await page.evaluate(() => { document.documentElement.dataset['theme'] = 'dark' })
    await page.getByRole('region', { name: 'Waypoint 4' }).getByRole('button', { name: 'Close' }).click()

    await click(150, 60)
    await expect(rows(page)).toHaveCount(8)
    await expect(page.getByRole('radio', { name: 'Mission *' })).toBeVisible()
    await page.getByRole('button', { name: 'Write', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Write' })).toContainText('Waypoints')
    await expect(page.getByText('The mission was written')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('radio', { name: 'Mission', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Read', exact: true }).click()
    await expect(page.getByText('This will clear your existing points, Continue?')).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await expect(page.getByRole('dialog', { name: 'Read' })).toContainText('Reading 1 of')
    // its x, as TP's window has it
    await page.getByRole('dialog', { name: 'Read' }).getByRole('button').click()
    await expect(page.getByRole('dialog', { name: 'Read' })).toBeHidden()
    await expect(rows(page)).toHaveCount(8)

    // an altitude under Alt Warn stops it
    await page.getByRole('spinbutton', { name: 'Alt Warn' }).fill('90')
    await page.getByRole('spinbutton', { name: 'Alt Warn' }).press('Enter')
    await page.getByRole('button', { name: 'Write', exact: true }).click()
    await expect(page.getByText(/^Low alt on WP#/)).toBeVisible()
    await page.getByRole('button', { name: 'OK' }).click()
    await resize(page, 900, 700)
    await shot(page, 'plan-narrow')
    await expect.poll(async () => readFile(join(userData, 'settings.json'), 'utf8')).toContain('"fpminaltwarning":')
  })
})

test.describe('a mission that leaves the fence', () => {
  test.use({ query: 'fake=1' })
  test('is not said to be without problems', SMOKE, async ({ started: { page } }) => {
    await open(page)
    await expect(page.getByRole('region', { name: 'Terrain profile' })).toContainText('Outside fence: 3, 4')
    await expect(page.locator('.plan-bar')).toContainText('Outside fence: 3, 4')
    await expect(page.locator('.plan-bar')).not.toContainText('no problems')
  })
})

test('a menu closes when its button is pressed again', async ({ started: { page } }) => {
  await open(page)
  const method = page.getByRole('button', { name: 'How to write' })
  const menu = page.getByRole('menu')
  await method.click()
  await expect(menu.getByRole('menuitem', { name: /MAVFTP/ })).toBeVisible()
  await method.click()
  await expect(menu).toHaveCount(0)
  await method.click()
  await expect(menu.getByRole('menuitem', { name: /MAVFTP/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
})
