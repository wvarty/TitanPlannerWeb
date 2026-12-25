/**
 * Themes in the app: the three that come with it, and one that is only files in the data folder and changes about everything a theme can,
 * with nothing in the app that knows of it. docs/themes.md
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { call, expect, go, resize, shot, test } from './app.ts'

const token = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(`--tk-${n}`).trim().toLowerCase(), name)
const folder = async (page: Page) => join(((await page.evaluate(call, ['desktop', 'app.info', {}] as const)) as { dataDir: string }).dataDir, 'themes')
const put = async (page: Page, id: string, files: Record<string, string | object>) => {
  const to = join(await folder(page), id)
  await mkdir(to, { recursive: true })
  for (const [name, text] of Object.entries(files)) await writeFile(join(to, name), typeof text === 'string' ? text : JSON.stringify(text))
}
const use = (page: Page, values: Record<string, string>) => page.evaluate(call, ['desktop', 'settings.set', { values }] as const)
const again = async (page: Page) => { await page.reload(); await page.locator('.app').waitFor() }
const left = (page: Page) => page.locator('.stage-area').evaluate((e) => e.getBoundingClientRect().left)
const pageWidth = (page: Page) => page.locator('main.screen:visible').evaluate((e) => e.getBoundingClientRect().width)
const connection = (page: Page) => page.locator('.top .conn')
const loud = {
  version: 1, name: 'Loud', extends: 'snipes',
  tokens: { palette: { lime: '#B6FF00' }, dashboard: { gap: '14px', padding: '10px', radius: '20px' }, nav: { width: '96px' }, map: { route: { line: '{palette.lime}', width: 7 } }, icon: { stroke: 3 } },
  dark: { accent: { color: '{palette.lime}', text: '#000000' }, surface: { panel: '#2A0033' } }, light: { accent: { color: '#3A5200' } },
  panels: { nav: { mode: 'push', reveal: 'hover' }, connection: { mode: 'overlay' } }, tile: { align: 'start', unit: 'number', range: 'bar', numbers: 'alike' }, hud: { view: 'legacy' },
}

test.use({ query: 'fake=1' })
test.describe('Titan Dynamics', () => {
  test('the screens hide with a vehicle there, and the connection panel lies over the page', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeHidden()
    await expect.poll(() => left(page)).toBe(6)
    const width = await pageWidth(page)
    await connection(page).click()
    await expect(page.locator('.conn-panel')).toBeVisible()
    await page.waitForTimeout(500)
    expect(await pageWidth(page)).toBe(width)
    expect(await token(page, 'accent-color')).toBe('#ff911b')
    await shot(page, 'theme-td')
    await page.getByRole('main', { name: 'FLY' }).locator('.hud').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'HUD Style' }).hover()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Titan', exact: true })).toHaveAttribute('aria-checked', 'true')
  })
})
test.describe('Snipes', () => {
  test.use({ settings: { ui_theme_id: 'snipes' } })
  test('the screens stay, the connection panel makes room, and a narrow window has it over the page', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()
    expect(await left(page)).toBe(68)
    const width = await pageWidth(page)
    await connection(page).click()
    await expect.poll(() => pageWidth(page)).toBe(width - 336 - 6)
    expect(await token(page, 'accent-color')).toBe('#3cc8ff')
    const tile = page.locator('.dash>.tile').first()
    await expect(tile).toHaveCSS('border-radius', '6px')
    await expect(tile).toHaveClass(/\bmid\b/)
    await shot(page, 'theme-snipes')
    await connection(page).click()
    await expect.poll(() => pageWidth(page)).toBe(width)
    await resize(page, 1100, 800)
    const narrow = await pageWidth(page)
    await connection(page).click()
    await page.waitForTimeout(500)
    expect(await pageWidth(page)).toBe(narrow)
  })
})
test.describe('Recon', () => {
  test.use({ settings: { maplast_lat: '-27.7642', maplast_lng: '153.3306', maplast_zoom: '15.5' } })
  test('is chosen in the Theme list', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await go(page, 'SETTINGS')
    await page.getByRole('combobox', { name: 'Theme', exact: true }).click()
    await expect(page.getByRole('option')).toHaveText(['Titan Dynamics', 'Snipes', 'Recon', 'Burnt Kermit', 'Glacier', 'Neon Dusk'])
    await page.getByRole('option', { name: 'Recon' }).click()
    await expect.poll(() => token(page, 'accent-color')).toBe('#c8f031')
    expect(await token(page, 'surface-window')).toBe('#050606')
    await expect(page.getByText('Theme not applied')).toHaveCount(0)
    await go(page, 'FLY')
    await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()
    // what is live is the accent, also in the Connection panel; a waypoint is a square; its HUD comes with it
    const accent = 'rgb(200, 240, 49)'
    await expect(page.locator('.top .armed')).toHaveCSS('background-color', accent)
    await expect(page.locator('.wpm.active').first()).toHaveCSS('border-radius', '2px')
    await expect(page.locator('[data-part="mission-mark"][data-state="next"]')).toHaveCSS('background-color', accent)
    await expect(page.locator('.dash .num').first()).toHaveCSS('font-family', /^"Barlow Semi Condensed"/)
    expect(await page.evaluate(async () => { await document.fonts.ready; return ['600 12px Barlow', '600 12px "Barlow Semi Condensed"'].map((f) => document.fonts.check(f)) })).toEqual([true, true])
    await shot(page, 'theme-recon')
    // a trend is beside its number, not through it
    const over = await page.locator('.dash>.tile:has([data-part="tile-trend"])').evaluateAll((all) => all.filter((t) => { const text = document.createRange(); text.selectNodeContents(t.querySelector('.num')!); return text.getBoundingClientRect().right > t.querySelector('[data-part="tile-trend"]')!.getBoundingClientRect().left }).length)
    expect(over).toBe(0)
    await page.getByRole('main', { name: 'FLY' }).locator('.hud').first().click({ button: 'right' })
    await expect(page.getByRole('menuitemcheckbox', { name: '3D Ground Mesh' })).toBeVisible()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Alt Ground Color' })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'HUD Style' }).hover()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Recon', exact: true })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await connection(page).click()
    await expect(page.locator('.vcard .tag.armed')).toHaveCSS('background-color', accent)
    // the page makes room for the panel
    const map = page.getByRole('application', { name: 'Map', exact: true }), panel = page.getByRole('complementary', { name: 'Connection' })
    await expect.poll(async () => { const m = (await map.boundingBox())!, p = (await panel.boundingBox())!; return m.x + m.width <= p.x }).toBe(true)
    await shot(page, 'theme-recon-connection')
  })
})
test.describe('one of files', () => {
  test('changes colors, measures, panels, tiles, the HUD and the map, and follows its files as they are saved', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await put(page, 'loud', { 'theme.json': loud, 'theme.css': '[data-part="button"]{text-transform:uppercase}.chip[data-guard]{display:none}' })
    await use(page, { ui_theme_id: 'loud' })
    await again(page)
    await expect.poll(() => token(page, 'accent-color')).toBe('#b6ff00')
    expect([await token(page, 'surface-panel'), await token(page, 'nav-width'), await token(page, 'map-route-width')]).toEqual(['#2a0033', '96px', '7'])
    await expect(page.locator('.dash>.tile').first()).toHaveCSS('border-radius', '20px')
    await expect(page.locator('.dash>.tile').first()).not.toHaveClass(/\bmid\b/)
    // hidden until asked for, and then the page makes room
    await expect.poll(() => left(page)).toBe(6)
    await page.getByRole('button', { name: 'Show the screens' }).click()
    await expect.poll(() => left(page)).toBe(96)
    // what no theme can hide
    await expect(page.locator('.top .chip[data-guard]')).toBeVisible()
    await shot(page, 'theme-loud')
    await page.mouse.click(700, 500)
    // saved again: no restart
    await put(page, 'loud', { 'theme.json': { ...loud, dark: { ...loud.dark, accent: { color: '#00E5FF', text: '#000000' } } } })
    await expect.poll(() => token(page, 'accent-color')).toBe('#00e5ff')
    // a mistake is said, and the last good one stays
    await put(page, 'loud', { 'theme.json': '{ "version": 1, "name": "Loud", ' })
    await expect(page.locator('.toast', { hasText: 'Theme not applied' })).toContainText('not valid JSON')
    expect(await token(page, 'accent-color')).toBe('#00e5ff')
    await put(page, 'loud', { 'theme.json': loud })
    await expect.poll(() => token(page, 'accent-color')).toBe('#b6ff00')
  })
  test('is chosen in SETTINGS, live, in dark and in light', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await put(page, 'loud', { 'theme.json': loud })
    await put(page, 'wrong', { 'theme.json': { version: 1, name: 'Wrong', dark: { accent: { colour: '#FFF' } }, light: {} } })
    await again(page)
    await go(page, 'SETTINGS')
    const pick = async (name: string) => { await page.getByRole('combobox', { name: 'Theme', exact: true }).click(); await page.getByRole('option', { name, exact: true }).click() }
    await pick('Snipes')
    await expect.poll(() => token(page, 'accent-color')).toBe('#3cc8ff')
    await pick('Loud')
    await expect.poll(() => token(page, 'accent-color')).toBe('#b6ff00')
    await page.getByRole('combobox', { name: 'Light or dark' }).click()
    await page.getByRole('option', { name: 'Light', exact: true }).click()
    await expect.poll(() => token(page, 'accent-color')).toBe('#3a5200')
    await pick('wrong (error)')
    await expect(page.getByRole('main', { name: 'SETTINGS' }).getByRole('alert')).toContainText('there is no token accent.colour')
    expect(await token(page, 'accent-color')).toBe('#3a5200')
    await pick('Titan Dynamics')
    await expect.poll(() => token(page, 'accent-color')).toBe('#9d5d17')
  })
})
test.describe('a theme that is chosen', () => {
  test.use({ settings: { HUD_Style: 'Titan' } })
  test('sets its HUD, which can be changed after and stays so until the next theme', async ({ started: { page, userData } }) => {
    const style = async () => (JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['HUD_Style']
    const theme = async (name: string) => {
      await go(page, 'SETTINGS')
      await page.getByRole('combobox', { name: 'Theme', exact: true }).click()
      await page.getByRole('option', { name, exact: true }).click()
      await go(page, 'FLY')
    }
    const styles = page.getByRole('menu').last().getByRole('menuitemcheckbox')
    const menu = async () => {
      await page.getByRole('main', { name: 'FLY' }).locator('.hud').first().click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'HUD Style' }).click()
      await expect(styles).toHaveText(['Titan', 'Snipes', 'Recon', 'Legacy'])
    }
    const item = (name: string) => page.getByRole('menuitemcheckbox', { name, exact: true })
    const close = async () => {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
    await resize(page, 1440, 900)
    await theme('Snipes')
    await expect.poll(style).toBe('Snipes')
    await menu()
    await expect(item('Snipes')).toBeChecked()
    await item('Legacy').click()
    await expect.poll(style).toBe('Legacy')
    await close()
    await theme('Recon')
    await expect.poll(style).toBe('Recon')
    await menu()
    await expect(item('Recon')).toBeChecked()
    await expect(item('Legacy')).not.toBeChecked()
  })
})
test.describe('Auto hide left panel when connected', () => {
  test.use({ settings: { ui_theme_id: 'recon' } })
  test('is off where the theme keeps the panel, hides it when ticked, and is the theme’s again with the next theme', async ({ started: { page, userData } }) => {
    const kept = async () => (JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['auto_hide_left_panel']
    const bar = page.getByRole('navigation', { name: 'Screens' }), box = page.getByRole('checkbox', { name: 'Auto hide left panel when connected' })
    const theme = async (name: string) => {
      await page.getByRole('combobox', { name: 'Theme', exact: true }).click()
      await page.getByRole('option', { name, exact: true }).click()
    }
    await resize(page, 1440, 900)
    await go(page, 'SETTINGS')
    await expect(box).not.toBeChecked()
    await expect(bar).toBeVisible()
    await box.click()
    await expect(box).toBeChecked()
    await page.mouse.move(700, 4)
    await expect(bar).toBeHidden({ timeout: 15_000 })
    await expect.poll(kept).toBe('True')
    await shot(page, 'auto-hide')
    await theme('Snipes')
    await expect(box).not.toBeChecked()
    await expect(bar).toBeVisible()
    await expect.poll(kept).toBeUndefined()
    // Titan Dynamics hides it by itself, until it is told not to
    await theme('Titan Dynamics')
    await expect(box).toBeChecked()
    await box.click()
    await expect(bar).toBeVisible()
    await expect.poll(kept).toBe('False')
  })
})
test.describe('Recon’s HUD', () => {
  test.use({ settings: { ui_theme_id: 'recon' } })
  test('holds the waypoint flown to in its picture, and in Auto alone', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    const be = (state: object) => page.evaluate((s) => { (globalThis as { fakeState?: object }).fakeState = s }, state)
    // the accent under the tape and between the scales, where nothing else has it
    const marked = () => page.getByRole('main', { name: 'FLY' }).locator('.hud canvas').first().evaluate((el) => {
      const c = el as HTMLCanvasElement, { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      let on = 0
      for (let y = Math.floor(c.height * 0.2); y < c.height * 0.85; y++) for (let x = Math.floor(c.width * 0.2); x < c.width * 0.8; x++) { const i = (y * c.width + x) * 4; if (data[i]! > 170 && data[i + 1]! > 210 && data[i + 2]! < 90) on++ }
      return on
    })
    // it circles, and has this one before it some ten seconds from the start
    await be({ wpno: 3 })
    await expect.poll(marked, { timeout: 25_000, intervals: [100] }).toBeGreaterThan(150)
    await page.waitForTimeout(1500)
    await shot(page, 'hud-recon-waypoint')
    // HUD Items takes it away and brings it back
    const flip = async () => {
      await page.getByRole('main', { name: 'FLY' }).locator('.hud').first().click({ button: 'right' })
      await expect(page.getByRole('menuitemcheckbox', { name: 'Alt Ground Color' })).toHaveCount(0)
      await page.getByRole('menuitem', { name: 'HUD Items' }).click()
      await page.getByRole('menuitemcheckbox', { name: 'WP Distance', exact: true }).click()
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
    await flip()
    await expect.poll(marked).toBe(0)
    await shot(page, 'hud-recon-items')
    await flip()
    await expect.poll(marked).toBeGreaterThan(150)
    await be({ mode: 'Loiter' })
    await expect.poll(marked).toBe(0)
  })
})
test.describe('a dashboard tile’s color', () => {
  const kept = [{ Value: 'alt', Color: '#FF80FF' }, { Value: 'wp_dist', Color: 'Orange' }, { Value: 'DistToHome', Color: 'LimeGreen' }]
  test.use({ settings: { ui_theme_id: 'recon', Dashboard_Tiles: JSON.stringify(kept) } })
  test('is the same in every theme; Reset alone takes the theme’s, which then stay', async ({ started: { page, userData } }) => {
    const tiles = page.getByRole('main', { name: 'FLY' }).locator('.dash>.tile')
    const colors = () => tiles.locator('.value').evaluateAll((all) => all.map((e) => getComputedStyle(e).color))
    const saved = async () => (JSON.parse((JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['Dashboard_Tiles']!) as { Value: string; Color: string }[])
    const theme = async (name: string) => {
      await go(page, 'SETTINGS')
      await page.getByRole('combobox', { name: 'Theme', exact: true }).click()
      await page.getByRole('option', { name, exact: true }).click()
      await go(page, 'FLY')
    }
    await resize(page, 1440, 900)
    const picked = ['rgb(255, 128, 255)', 'rgb(255, 165, 0)', 'rgb(50, 205, 50)']
    await expect.poll(colors).toEqual(picked)
    await shot(page, 'tiles-picked')
    for (const name of ['Snipes', 'Titan Dynamics', 'Recon']) {
      await theme(name)
      await expect.poll(colors, name).toEqual(picked)
    }
    const reset = async () => {
      await tiles.first().click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Reset' }).click()
      await expect(tiles).toHaveCount(15)
    }
    await reset()
    await expect.poll(async () => (await saved()).filter((t) => t.Color).map((t) => [t.Value, t.Color])).toEqual([])
    await shot(page, 'tiles-reset')
    const written = JSON.stringify(await saved())
    await theme('Snipes')
    // the text's color, Dist to WP's as Altitude's
    await expect.poll(async () => { const c = await colors(); return c.length === 15 && c[7] === c[0] }).toBe(true)
    expect(JSON.stringify(await saved())).toBe(written)
    await reset()
    await expect.poll(async () => (await saved()).find((t) => t.Value === 'alt')?.Color).toBe('#0080C0')
  })
})
