/** Faults Titan Planner had and fixed (spec/docs/07-parity-matrix.md, P-FIX and P-UP) that nothing but the screens shows. The others: docs/parity/fixes.md. */
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { SURVEY_DEFAULTS } from '../../../packages/core/src/mission/survey-mission.ts'
import { writeSurvey } from '../../../packages/core/src/mission/survey-file.ts'
import { expect, go, SMOKE, test } from './app.ts'

const home = { TXT_homelat: '-27.7654', TXT_homelng: '153.3301', TXT_homealt: '100', maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' }
const held = process.platform === 'darwin' ? 'Meta' : 'Control'
const rows = (page: Page) => page.locator('.wp-list').locator('.wp-card')
const faked = (page: Page) => page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls.slice())
async function setup(page: Page, title: string) {
  await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: title, exact: true }).click()
  return page.getByRole('region', { name: title, exact: true })
}
async function plan(page: Page) {
  await go(page, 'PLAN')
  const map = page.getByRole('application', { name: 'Plan map' })
  await expect(map.locator('.maplibregl-canvas')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Mission/ })).toBeVisible()
  const box = (await map.boundingBox())!
  const at = (dx: number, dy: number) => ({ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy })
  const click = async (dx: number, dy: number, options?: Parameters<Page['mouse']['click']>[2]) => {
    await page.mouse.click(at(dx, dy).x, at(dx, dy).y, options)
    await page.waitForTimeout(80)
  }
  return { at, click }
}
const type = (page: Page, name: RegExp) => page.getByRole('radio', { name }).click()

test.describe('with a vehicle', () => {
  test.use({ query: 'fake=1', settings: home })

  test('P-FIX-02: a number keeps its step when its page opens again, and goes back to what the vehicle has', async ({ started: { page } }) => {
    await go(page, 'SETUP')
    const divider = async () => (await setup(page, 'Battery Monitor')).getByRole('spinbutton', { name: 'Voltage divider (Calced)' })
    await (await divider()).press('ArrowUp')
    await expect(await divider()).toHaveValue('18.282')
    await setup(page, 'HW ID')
    await (await divider()).press('ArrowUp')
    await expect(await divider()).toHaveValue('18.382')
    await page.waitForTimeout(600)
    await page.evaluate(() => void ((globalThis as { fakeRefuses?: string[] }).fakeRefuses = ['BATT_VOLT_MULT']))
    const field = await divider()
    await field.fill('20')
    await field.press('Enter')
    await expect(field).toHaveValue('20')
    await expect(field).toHaveValue('18.382')
  })

  test('P-FIX-38: the RCx_OPTION lists of Flight Modes are there when it opens', async ({ started: { page } }) => {
    await go(page, 'SETUP')
    const list = (await setup(page, 'Flight Modes')).getByRole('combobox', { name: 'RC7_OPTION' })
    await expect(list).toContainText('Camera Trigger')
    await list.click()
    expect(await page.getByRole('option').count()).toBeGreaterThan(50)
  })

  test('P-FIX-14: the messages are cleared from the menu of a right-click', async ({ started: { page } }) => {
    await page.getByRole('tab', { name: 'Messages', exact: true }).click()
    const list = page.getByRole('listbox', { name: 'Messages' })
    await expect(list.getByRole('option').first()).toBeVisible()
    const old = await list.getByRole('option').first().innerText()
    await list.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Clear Messages' }).click()
    await expect(list.getByRole('option').filter({ hasText: old })).toHaveCount(0)
  })

  test('P-FIX-40: a dashboard item changes at once by its menu, and the panel stays in its tab', async ({ started: { page } }) => {
    const tile = page.locator('.dash .tile').first()
    await tile.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    const edit = page.getByRole('dialog', { name: 'Dashboard Tile' })
    await edit.getByRole('combobox', { name: 'Range', exact: true }).click()
    await page.getByRole('option', { name: 'Bar', exact: true }).click()
    // while its window is open still
    await expect(tile.locator('.bar')).toBeVisible()
    await edit.getByRole('button', { name: 'Done' }).click()
    await expect(tile.locator('.value .num')).toBeVisible()
    const out = await page.locator('.dash').evaluate((d) => {
      const p = d.parentElement!.getBoundingClientRect(), b = d.getBoundingClientRect()
      return [b.right - p.right, b.bottom - p.bottom, d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight].filter((x) => x > 1)
    })
    expect(out).toEqual([])
  })
})

test.describe('in feet', () => {
  test.use({ query: 'fake=1', settings: { ...home, altunits: 'Feet' } })
  test('P-UP-17: home’s altitude is in the units of the display', async ({ started: { page } }) => {
    await plan(page)
    const box = page.locator('.plan-home')
    await expect(box).toContainText(/ ft ASL/)
    await box.click()
    const editor = page.getByRole('dialog', { name: 'Home' })
    await editor.getByRole('button', { name: 'Vehicle\'s Position' }).click()
    const typed = Number(await editor.getByRole('textbox', { name: 'Altitude ASL (ft)' }).inputValue())
    await editor.getByRole('button', { name: 'Set Home' }).click()
    await expect(box).toContainText(`${typed.toFixed(0)} ft ASL`)
    // the made-up quad is some 100 m up
    expect(typed).toBeGreaterThan(300)
  })
})

test.describe('with a vehicle that has every parameter', () => {
  test.use({ query: 'fake=1&params=all', settings: home })
  test('P-FIX-19: the ADSB page has every setting of the receiver and of avoidance', async ({ started: { page } }) => {
    await go(page, 'SETUP')
    const view = await setup(page, 'ADSB')
    const type = view.getByRole('combobox', { name: 'ADSB_TYPE' })
    await type.click()
    await page.getByRole('option').nth(1).click()
    await view.getByRole('checkbox', { name: 'Avoid other aircraft' }).click()
    await expect(view.getByText('Afterwards')).toBeVisible()
    const names = await view.locator('[aria-label]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')).join(' '))
    const expected = ['TYPE', 'RF_SELECT', 'RF_CAPABLE', 'OPTIONS', 'LIST_RADIUS', 'LIST_ALT', 'LIST_MAX', 'ICAO_SPECL', 'LOG', 'ICAO_ID', 'SQUAWK', 'EMIT_TYPE', 'LEN_WIDTH', 'OFFSET_LAT', 'OFFSET_LON'].map((n) => `ADSB_${n}`)
    expected.push(...['W_ACTION', 'W_TIME', 'F_ACTION', 'F_TIME', 'F_ALT_MIN', 'F_RCVRY', 'OBS_MAX'].map((n) => `AVD_${n}`), 'Flight ID', 'Registration')
    expect(expected.filter((n) => !names.includes(n))).toEqual([])
    // AVD_W_DIST_XY and _Z, AVD_F_DIST_XY and _Z
    expect([names.split('Within, across').length, names.split('Within, up or down').length]).toEqual([3, 3])
  })

  test('P-UP-13: only writing a mission sets the radii', SMOKE, async ({ started: { page } }) => {
    const { click } = await plan(page)
    const write = async (what: string) => {
      const before = (await faked(page)).length
      await page.getByRole('button', { name: /^Write/ }).first().click()
      await expect(page.getByText(new RegExp(`The ${what} (was|were) written`)).first()).toBeVisible({ timeout: 15_000 })
      return (await faked(page)).slice(before).filter((n) => /write/i.test(n))
    }
    await type(page, /^Rally/)
    await click(60, 60)
    expect(await write('rally points')).toEqual(['plan.write'])
    await type(page, /^Mission/)
    const radius = page.getByRole('spinbutton', { name: 'WP radius' }).or(page.getByRole('spinbutton', { name: 'WP Radius' }))
    await radius.fill('7')
    await radius.press('Enter')
    await click(-60, -60)
    expect(await write('mission')).toEqual(['plan.write', 'params.write'])
  })
})

test.describe('with none', () => {
  test.use({ query: 'fake=0', settings: home })

  test('P-UP-12: Ctrl-click and Ctrl-drag do nothing on the Fence and Rally tabs', async ({ started: { page } }) => {
    const problems: string[] = []
    page.on('pageerror', (e) => problems.push(String(e)))
    const { at, click } = await plan(page)
    for (const name of [/^Rally/, /^Fence/]) {
      await type(page, name)
      const hint = page.getByRole('alertdialog', { name: 'Fence' })
      if (name.source === '^Fence') await hint.getByRole('button', { name: 'OK' }).click()
      if (name.source === '^Rally') for (const x of [-100, 100]) await click(x, -60)
      const before = await rows(page).count(), a = at(-160, -120), b = at(160, 0)
      await page.keyboard.down(held)
      await click(-100, -60)
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 4 })
      await page.mouse.up()
      await page.keyboard.up(held)
      await expect(page.locator('.wp-card.picked')).toHaveCount(0)
      await expect(rows(page)).toHaveCount(before)
    }
    expect(problems).toEqual([])
    expect(await page.getByRole('alertdialog').allInnerTexts()).toEqual([])
  })

  test('P-UP-20: a fence circle goes around home', async ({ started: { page } }) => {
    const { click } = await plan(page)
    await type(page, /^Fence/)
    await page.getByRole('alertdialog', { name: 'Fence' }).getByRole('button', { name: 'OK' }).click()
    await click(0, -100, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Insert', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Fence Circle Around Home' }).click()
    await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('dialog').getByRole('spinbutton')).fill('250')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('radio', { name: /^Fence/ })).toBeChecked()
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText(/HOME/)
  })

  test('P-FIX-33: the style editor asks before it drops changes', async ({ started: { page } }) => {
    const { click } = await plan(page)
    await click(0, -130, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Map Tool' }).hover()
    await page.getByRole('menuitem', { name: 'Edit Style' }).click()
    const style = page.getByRole('dialog', { name: 'Mission Style' }).first()
    await style.getByRole('option', { name: 'Return path' }).click()
    await style.getByRole('button', { name: 'Move the rule up' }).click()
    await style.getByRole('button', { name: 'Cancel' }).click()
    const asked = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasText: 'Discard the changes to this style?' })
    await asked.getByRole('button', { name: 'Cancel' }).last().click()
    await expect(style).toBeVisible()
    await style.getByRole('button', { name: 'Cancel' }).click()
    await asked.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('P-FIX-09: a held heading goes round with the lines', async ({ started: { app, page, userData } }) => {
    const file = join(userData, 'field.grid')
    const area = [{ lat: -27.7650, lng: 153.3280 }, { lat: -27.7612, lng: 153.3285 }, { lat: -27.7615, lng: 153.3335 }, { lat: -27.7652, lng: 153.3325 }]
    await writeFile(file, writeSurvey(area, { ...SURVEY_DEFAULTS, angle: 20, heading: 20, holdHeading: true }))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    const { click } = await plan(page)
    await click(0, -130, { button: 'right' })
    for (const name of ['Insert', 'Advanced', 'Survey (Grid)']) await page.getByRole('menuitem', { name, exact: true }).click()
    await page.getByRole('button', { name: 'Load a File' }).click()
    const window = page.getByRole('dialog', { name: 'Survey (Grid)' })
    await window.getByRole('spinbutton', { name: 'Line direction' }).fill('65')
    await page.keyboard.press('Enter')
    await window.getByRole('radio', { name: 'Lines' }).click()
    await expect(window.getByRole('spinbutton', { name: 'Heading' })).toHaveValue('65')
  })

  test('P-FIX-41: PLAN’s map is where FLY’s was', async ({ started: { page, userData } }) => {
    const box = (await page.getByRole('application', { name: 'Map' }).boundingBox())!
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 200, y, { steps: 5 })
    await page.waitForTimeout(200)
    await page.mouse.up()
    const { click } = await plan(page)
    await click(0, 0)
    const lng = Number(await page.locator('.wp-list').getByRole('textbox', { name: 'Long of 1' }).inputValue())
    // 200 pixels of zoom 16
    expect(lng - 153.3301).toBeCloseTo(200 * 360 / (256 * 2 ** 16), 3)
    await expect.poll(async () => Number((JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['maplast_lng'])).toBeCloseTo(lng, 4)
  })

  test('P-UP-27: two fingers zoom the map', async ({ started: { page, userData } }) => {
    const { at } = await plan(page)
    const cdp = await page.context().newCDPSession(page), { y } = at(0, 0)
    const fingers = (apart: number) => [at(-apart, 0), at(apart, 0)].map((p, id) => ({ x: p.x, y, id }))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(50) })
    for (let d = 60; d <= 200; d += 10) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) })
      await page.waitForTimeout(20)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(async () => Number((JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['maplast_zoom'])).toBeGreaterThan(17)
  })
})

test.describe('a camera', () => {
  test.use({ query: 'fake=0', args: ['--use-fake-device-for-media-stream'] })
  test('P-FIX-39: one that another program holds says so, and the app goes on', async ({ started: { page } }) => {
    await page.getByRole('tab', { name: 'Video', exact: true }).click()
    await page.getByRole('combobox', { name: 'Source', exact: true }).click()
    await page.getByRole('option', { name: 'Capture device', exact: true }).click()
    await expect(page.locator('.vtab')).toContainText(/fake_device_0/, { timeout: 15_000 })
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Could not start video source', 'NotReadableError')) })
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(page.getByText(/Another program uses it/).first()).toBeVisible()
    await go(page, 'SETUP')
    await expect(page.getByRole('navigation', { name: 'Setup pages' })).toBeVisible()
  })
})
