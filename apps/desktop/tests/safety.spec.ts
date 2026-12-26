/** A command goes to the vehicle it was asked for, and nothing starts after a Stop. docs/parity/safety.md */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { writeSurvey } from '../../../packages/core/src/mission/survey-file.ts'
import { SURVEY_DEFAULTS } from '../../../packages/core/src/mission/survey-mission.ts'
import { expect, go, SMOKE, test } from './app.ts'

type Sent = { vehicle: string; command?: number; params?: number[]; alt?: number; values?: { name: string; value: number }[] }
const sent = (page: Page, name: string) => page.evaluate((n) => (globalThis as unknown as { fakeSent: [string, unknown][] }).fakeSent.filter(([m]) => m === n).map(([, p]) => p), name) as Promise<Sent[]>
const targets = async (page: Page, name: string) => (await sent(page, name)).map((p) => p.vehicle)
const open = async (page: Page, title: string) => {
  await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: title, exact: true }).click()
  const view = page.getByRole('region', { name: title, exact: true })
  await expect(view.getByRole('heading', { level: 2 })).toBeVisible()
  return view
}
const disarm = async (page: Page) => {
  await page.getByRole('button', { name: 'Armed', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible()
}

test.describe('three vehicles', () => {
  // the page makes room for the Connection panel, which stays open
  test.use({ query: 'fake=3&quads=1&params=all', settings: { ui_theme_id: 'snipes' } })
  const active = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.vcard')].findIndex((c) => c.textContent?.includes('Active')))
  /** As a script or another window would: the question that is open keeps the mouse from it. */
  const choose = async (page: Page, nth: number) => {
    await page.evaluate((n) => [...document.querySelectorAll('.vcard')][n]!.querySelector('button')!.click(), nth)
    await expect.poll(() => active(page)).toBe(nth)
  }
  test.beforeEach(async ({ started: { page } }) => {
    await go(page, 'SETUP')
    await page.getByRole('button', { name: /^Connection:/ }).click()
    // the second and the third are quads
    await choose(page, 1)
  })
  test('a question answered after another was selected is about the one it was asked for', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'ESC Calibration')
    await view.getByRole('button', { name: 'Calibrate ESCs' }).click()
    await choose(page, 2)
    await page.getByRole('alertdialog').getByRole('button', { name: 'Calibrate ESCs' }).click()
    await expect.poll(() => targets(page, 'params.write')).toEqual(['udp:14550/2/1'])
  })
  for (const kind of ['Mission', 'Fence', 'Rally'] as const) {
    test(`a ${kind.toLowerCase()} goes to the vehicle Write was pressed for, also when another is selected before or while it is written`, async ({ started: { page } }) => {
      await go(page, 'PLAN')
      await page.getByRole('radio', { name: new RegExp(`^${kind}`) }).click()
      if (kind === 'Fence') await page.getByRole('alertdialog', { name: 'Fence' }).getByRole('button', { name: 'OK' }).click()
      const map = page.getByRole('application', { name: 'Plan map' })
      const box = (await map.boundingBox())!
      for (const x of [-120, 0, 120]) {
        await page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 - 60)
        await page.waitForTimeout(350)
      }
      if (kind !== 'Fence') {
        await page.getByRole('combobox', { name: 'Altitude frame' }).click()
        await page.getByRole('option', { name: 'Absolute' }).click()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - 120)
      }
      if (kind === 'Mission') {
        const radius = page.getByRole('spinbutton', { name: 'WP Radius' })
        await radius.fill('12')
        await radius.press('Enter')
      }
      await page.getByRole('button', { name: /^Write/ }).first().click()
      if (kind !== 'Fence') {
        // the question about absolute altitudes
        await choose(page, 2)
        await page.getByRole('alertdialog').getByRole('button', { name: 'Yes' }).click()
      }
      await expect(page.getByText('Writing the')).toBeVisible()
      await choose(page, kind === 'Fence' ? 2 : 0)
      await expect.poll(() => targets(page, 'plan.write')).toEqual(['udp:14550/2/1'])
      await expect(page.getByText('Writing the')).toHaveCount(0)
      expect(await targets(page, 'vehicle.getHome')).toEqual(['udp:14550/2/1'])
      if (kind === 'Mission') await expect.poll(() => targets(page, 'params.write')).toEqual(['udp:14550/2/1'])
      const [w] = await page.evaluate(() => (globalThis as unknown as { fakeSent: [string, { items: unknown[] }][] }).fakeSent.filter(([m]) => m === 'plan.write').map(([, p]) => p.items.length))
      expect(w).toBeGreaterThan(2)
    })
  }
  test('Finish ends the compass/motor calibration of the vehicle it runs on', async ({ started: { page } }) => {
    const section = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Optional', exact: true })
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
    const view = await open(page, 'Compass/Motor Calib')
    await view.getByRole('button', { name: 'Start' }).click()
    await expect(view.getByRole('button', { name: 'Finish' })).toBeEnabled()
    await choose(page, 2)
    await view.getByRole('button', { name: 'Finish' }).click()
    await expect.poll(() => targets(page, 'compassmot.finish')).toEqual(['udp:14550/2/1'])
  })
})

test.describe('a Wi-Fi module on one of three vehicles', () => {
  test.use({ query: 'fake=3&quads=1&esp=1' })
  test('its settings are not offered for the vehicle that is selected while they are read', async ({ started: { page } }) => {
    const card = (n: number) => page.evaluate((i) => [...document.querySelectorAll('.vcard')][i]!.querySelector('button')!.click(), n)
    await go(page, 'SETUP')
    await page.getByRole('button', { name: /^Connection:/ }).click()
    await card(2)
    const section = page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'Optional', exact: true })
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click()
    await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: /^ESP8266/ }).click()
    await expect(page.getByText('No module has answered')).toBeVisible()
    await card(1)
    await expect(page.getByText('Looking for the module')).toBeVisible()
    await card(2)
    await page.waitForTimeout(2500)
    await expect(page.getByText('No module has answered')).toBeVisible()
    await card(1)
    await expect(page.getByRole('textbox', { name: 'Network name' })).toHaveValue('SECOND')
  })
})

test.describe('one quad', () => {
  test.use({ query: 'fake=1' })
  test.beforeEach(async ({ started: { page } }) => {
    await disarm(page)
    await go(page, 'SETUP')
  })
  for (const how of ['Esc', 'leaving the page']) {
    test(`no motor of Spin All starts after ${how}`, SMOKE, async ({ started: { page } }) => {
      const view = await open(page, 'Motor Setup')
      await view.getByRole('switch').click()
      await view.getByRole('button', { name: 'Spin All' }).click()
      await expect.poll(async () => (await targets(page, 'motor.test')).length).toBeGreaterThan(0)
      if (how === 'Esc') await page.keyboard.press('Escape')
      else await open(page, 'HW ID')
      await page.waitForTimeout(1000)
      const last = await page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls.filter((c) => c.startsWith('motor.')).at(-1))
      expect(last).toBe('motor.stop')
    })
  }
})

/** Whatever changes something on a vehicle, or has it do something. */
const WRITES = /^(vehicle\.(command|commandInt|arm|setMode|setWPCurrent|guided|setAlt|reboot|setOrigin|triggerCamera|sendText|sendSystemTime|sendMessage)|params\.write|mission\.(write|clear)|plan\.write|motor\.|outputs\.(drive|stop)|swarm\.|joystick\.run|compassmot\.|accel\.|compass\.calibrate|compass\.live|transponder\.(save|set)|ftp\.(write|remove|rename|createDirectory)|output\.start|scripts\.run|logs\.erase|osd\.set)/

for (const [craft, query] of [['a quad', 'fake=1'], ['a plane', 'fake=3']] as const) {
  test.describe(craft, () => {
    test.use({ query })
    test('opening every screen, every tab of FLY and every page of CONFIG has the vehicle do nothing', async ({ started: { page } }) => {
      test.slow()
      await expect(page.getByRole('tab', { name: 'Actions', exact: true })).toBeVisible()
      const tabs = page.getByRole('tab')
      for (let i = 0; i < await tabs.count(); i++) {
        if (await tabs.nth(i).isVisible()) await tabs.nth(i).click()
      }
      await go(page, 'PLAN')
      await page.waitForTimeout(500)
      await go(page, 'CONFIG')
      // every page of SETUP, with Config's among them: its sections are opened first
      const list = page.getByRole('navigation', { name: 'Setup pages' })
      for (const closed = list.locator('[aria-expanded=false]'); await closed.count();) await closed.first().click()
      const pages = list.locator('button:not([aria-expanded])')
      await expect(pages.first()).toBeVisible()
      const count = await pages.count()
      expect(count).toBeGreaterThan(3)
      // what a page asks on opening, as AM32 does of the connection
      const asks = page.locator('dialog[open]')
      for (let i = 0; i < count; i++) {
        await pages.nth(i).click()
        await page.waitForTimeout(100)
        if (await asks.count()) await asks.getByRole('button', { name: 'Cancel', exact: true }).click()
      }
      await go(page, 'FLY')
      await page.waitForTimeout(700)
      const made = await page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls)
      expect(made.length).toBeGreaterThan(5)
      expect([...new Set(made)].filter((n) => WRITES.test(n))).toEqual([])
    })
  })
}

test.describe('feet and knots', () => {
  test.use({ query: 'fake=3&params=all', settings: { distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' } })
  test('what is typed goes out in meters and m/s, converted once', SMOKE, async ({ started: { page } }) => {
    await page.getByRole('tab', { name: 'Actions', exact: true }).click()
    const set = async (name: string, value: string) => {
      await page.getByLabel(name.replace('Set ', ''), { exact: true }).first().fill(value)
      await page.getByRole('button', { name, exact: true }).click()
    }
    await set('Set Speed', '40')
    await expect.poll(async () => (await sent(page, 'vehicle.command')).find((c) => c.command === 178)?.params?.[1]).toBeCloseTo(20.578, 2)
    await set('Set Altitude', '400')
    await expect.poll(async () => (await sent(page, 'vehicle.setAlt'))[0]?.alt).toBeCloseTo(121.92, 2)
    await set('Set Loiter Radius', '300')
    await expect.poll(async () => (await sent(page, 'params.write'))[0]?.values?.[0]?.value).toBeCloseTo(91.44, 2)
  })
  test('on the map of FLY', async ({ started: { page } }) => {
    const menu = async (...names: string[]) => {
      await page.getByRole('application', { name: 'Map', exact: true }).click({ button: 'right', position: { x: 300, y: 300 } })
      for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click()
    }
    const last = async (name: string) => (await sent(page, name)).at(-1) as Sent & { z?: number }
    const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog'))
    await menu('Set altitude')
    await expect(dialog).toContainText('ft')
    await dialog.getByRole('textbox').fill('300')
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    await menu('Go here')
    await expect.poll(async () => (await last('vehicle.guided'))?.alt).toBeCloseTo(91.44, 2)
    await menu('Go to coords')
    await dialog.getByRole('textbox').fill('-35.36;149.16;200')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await last('vehicle.guided'))?.alt).toBeCloseTo(60.96, 2)
    await menu('Camera/gimbal', 'Point here')
    await expect(dialog).toContainText('ft')
    await dialog.getByRole('textbox').fill('50')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await last('vehicle.commandInt'))?.z).toBeCloseTo(15.24, 2)
    await menu('Camera/gimbal', 'Point at coords')
    await dialog.getByRole('textbox').fill('-35.36;149.16;2000')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await last('vehicle.commandInt'))?.z).toBeCloseTo(609.6, 2)
  })
  const right = async (page: Page, ...names: string[]) => {
    await page.locator('.map canvas').first().click({ button: 'right', position: { x: 300, y: 200 } })
    for (const name of names) await page.getByRole('menuitem', { name, exact: true }).click()
  }
  const written = async (page: Page) => {
    await page.getByRole('button', { name: /^Write/ }).first().click()
    await expect.poll(async () => (await sent(page, 'plan.write')).length, { timeout: 20_000 }).toBe(1)
    return ((await sent(page, 'plan.write')) as unknown as { items: { command: number; alt: number; p1: number; p2: number; lat: number; lng: number }[] }[])[0]!.items
  }
  test('in a survey: its altitude and speed', async ({ started: { app, page, userData } }) => {
    const file = join(userData, 'field.grid')
    const area = [{ lat: -35.3650, lng: 149.1635 }, { lat: -35.3612, lng: 149.1640 }, { lat: -35.3615, lng: 149.1690 }, { lat: -35.3652, lng: 149.1680 }]
    await writeFile(file, writeSurvey(area, { ...SURVEY_DEFAULTS, camera: 'Canon S100', altitude: 80 }))
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }) }, file)
    await go(page, 'PLAN')
    await right(page, 'Clear')
    await right(page, 'Insert', 'Advanced', 'Survey (Grid)')
    await page.getByRole('button', { name: 'Load a File' }).click()
    const window = page.getByRole('dialog', { name: 'Survey (Grid)' })
    const altitude = window.getByRole('spinbutton', { name: 'Altitude' }), speed = window.getByRole('spinbutton', { name: /speed/i }).first()
    await expect(altitude).toHaveValue('80')
    await altitude.fill('300')
    await altitude.press('Enter')
    await speed.fill('20')
    await speed.press('Enter')
    await window.getByRole('checkbox', { name: 'Set this speed in the mission' }).check({ force: true })
    await window.getByRole('button', { name: 'Add to Mission' }).click()
    await expect(window).toHaveCount(0)
    const items = await written(page)
    expect([...new Set(items.filter((i) => i.command === 16 && i !== items[0]).map((i) => i.alt.toFixed(1)))]).toEqual(['91.4'])
    expect(items.find((i) => i.command === 178)?.p2).toBeCloseTo(10.29, 1)
  })
  test('in a stacked orbit: its floor', async ({ started: { page } }) => {
    await right(page, 'Misc', 'Stacked orbit here')
    const window = page.getByRole('dialog', { name: 'Stacked Orbit' })
    await window.getByRole('spinbutton', { name: 'Floor' }).fill('1000')
    await page.keyboard.press('Tab')
    await window.getByRole('checkbox').and(page.locator(':enabled')).first().check({ force: true })
    await window.getByRole('button', { name: 'Send Stacked Orbit' }).click()
    await page.getByRole('alertdialog', { name: 'Stacked Orbit' }).getByRole('button', { name: /^Send/ }).click()
    await expect.poll(async () => (await sent(page, 'vehicle.guided'))[0]?.alt, { timeout: 15_000 }).toBeCloseTo(304.8, 1)
  })
  test('in a circle of waypoints: its radius', async ({ started: { page } }) => {
    await go(page, 'PLAN')
    await right(page, 'Clear')
    await right(page, 'Insert', 'Advanced', 'Create Wp Circle')
    const radius = page.getByRole('spinbutton', { name: 'Radius', exact: true })
    await expect(radius).toHaveValue('50')
    await radius.fill('1000')
    await radius.press('Enter')
    if (await radius.isVisible()) await page.getByRole('button', { name: /^(OK|Create|Add)/ }).last().click()
    const items = (await written(page)).slice(1).filter((i) => i.lat !== 0)
    const lats = items.map((i) => i.lat)
    expect((Math.max(...lats) - Math.min(...lats)) * 111_195 / 2).toBeCloseTo(304.8, -1)
  })
  test('in PLAN: radii, altitudes of the bar, the table and the menus, and home', async ({ started: { page } }) => {
    await go(page, 'PLAN')
    const map = page.getByRole('application', { name: 'Plan map' })
    const box = (await map.boundingBox())!
    const number = async (name: string, value: string) => {
      const f = page.getByRole('spinbutton', { name, exact: true })
      await f.fill(value)
      await f.press('Enter')
    }
    await number('WP Radius', '100')
    await number('Loiter Radius', '200')
    await number('Default Alt', '300')
    await page.getByRole('button', { name: 'Clear All' }).click()
    const sure = page.getByRole('alertdialog')
    if (await sure.isVisible()) await sure.getByRole('button').last().click()
    await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2)
    await page.waitForTimeout(350)
    await page.mouse.click(box.x + box.width / 2 + 100, box.y + box.height / 2)
    const alt = page.getByRole('list', { name: 'Waypoints' }).getByRole('textbox', { name: 'Alt (ft) of 2' })
    await expect(alt).toHaveValue('300')
    await alt.fill('400')
    await alt.press('Enter')
    const menu = async (name: string) => {
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 - 120, { button: 'right' })
      if (name !== 'Modify Alt') await page.getByRole('menuitem', { name: 'Insert', exact: true }).click()
      await page.getByRole('menuitem', { name, exact: true }).click()
    }
    const ask = page.getByRole('dialog').or(page.getByRole('alertdialog'))
    await menu('Takeoff')
    await expect(ask).toContainText('altitude in ft')
    await ask.getByRole('textbox').fill('50')
    await page.keyboard.press('Enter')
    await expect(ask).toHaveCount(0)
    await menu('Modify Alt')
    await ask.getByRole('textbox').fill('20')
    await page.keyboard.press('Enter')
    await expect(alt).toHaveValue('420')
    await page.locator('.plan-home').click()
    const home = page.getByRole('dialog', { name: 'Home' })
    await home.getByRole('textbox', { name: 'Altitude ASL (ft)' }).fill('1000')
    await home.getByRole('button', { name: 'Set Home' }).click()
    await page.getByRole('button', { name: /^Write/ }).first().click()
    await expect.poll(async () => (await sent(page, 'params.write')).length, { timeout: 15_000 }).toBeGreaterThan(0)
    const [plan] = await sent(page, 'plan.write') as unknown as { items: { command: number; alt: number }[] }[]
    const alts = plan!.items.map((i) => i.alt)
    expect(alts.map((a) => Number(a.toFixed(2)))).toEqual([304.8, 97.54, 128.02, 21.34])
    const params = Object.fromEntries((await sent(page, 'params.write')).flatMap((p) => p.values!).map((v) => [v.name, Number(v.value.toFixed(2))]))
    expect(Object.values(params)).toEqual(expect.arrayContaining([30.48, 60.96]))
  })
})
test.describe('feet on a quad', () => {
  test.use({ query: 'fake=1&params=all', settings: { distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' } })
  test('on the fence page: limits and the altitude to return at', SMOKE, async ({ started: { page } }) => {
    await go(page, 'CONFIG')
    await page.getByRole('navigation', { name: 'Setup pages' }).getByRole('button', { name: 'GeoFence' }).click()
    const value = async (label: string, name: string, shown: string, kept: number) => {
      const f = page.getByRole('spinbutton', { name: label })
      if (!(await f.isVisible())) return
      await f.fill(shown)
      await f.press('Enter')
      await expect.poll(async () => (await sent(page, 'params.write')).flatMap((p) => p.values!).filter((v) => v.name === name).at(-1)?.value).toBeCloseTo(kept, 1)
      seen.push(name)
    }
    const seen: string[] = []
    await page.waitForTimeout(500)
    await value('No higher than, limit', 'FENCE_ALT_MAX', '400', 121.92)
    await value('No lower than, limit', 'FENCE_ALT_MIN', '100', 30.48)
    await value('No farther from home than, limit', 'FENCE_RADIUS', '1000', 304.8)
    await value('Stop before it by', 'FENCE_MARGIN', '10', 3.048)
    await value('RTL altitude', 'RTL_ALT', '100', 3048)
    expect(seen.length).toBeGreaterThan(2)
  })
  test('on the map of FLY: a copter has Takeoff in Misc, and its altitude is in meters whatever the units', async ({ started: { page } }) => {
    await page.getByRole('application', { name: 'Map', exact: true }).click({ button: 'right', position: { x: 300, y: 300 } })
    for (const name of ['Misc', 'Takeoff']) await page.getByRole('menuitem', { name, exact: true }).click()
    const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog'))
    await expect(dialog).toContainText('Enter Takeoff Alt (m)')
    await dialog.getByRole('textbox').fill('12')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await sent(page, 'vehicle.command')).at(-1)?.params?.[6]).toBe(12)
  })
})
