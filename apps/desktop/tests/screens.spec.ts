/**
 * Every screen and main page, dark and light: no console error, nothing wider than its place, no text cut off or on top of other text,
 * no squashed control, readable text. Each is kept in test-results/screens/<theme>; with TPN_SHEETS they are put together in contact sheets
 * beside the mocks (test-results/screens/sheets).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type Page } from '@playwright/test'
import { expect, go, rail, resize, test } from './app.ts'

/** another theme than the standard one: TPN_THEME=snipes */
const themeId = process.env['TPN_THEME'] ?? ''
const out = join(import.meta.dirname, '..', 'test-results', themeId ? `screens-${themeId}` : 'screens')
const mocks = join(import.meta.dirname, '..', '..', '..', 'spec', 'design', 'mocks', 'png')

/** In the page: what is wrong with what it shows. */
const faults = (): string[] => {
  const found = new Set<string>()
  const shown = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.sizes, [aria-hidden=true]')
  const name = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().replace(/\s+/g, '.')}` : ''} “${(e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 40)}”`
  // a page wider than the window, or a part of it that has to be pushed sideways
  if (document.documentElement.scrollWidth > innerWidth) found.add(`the page is ${document.documentElement.scrollWidth} wide`)
  for (const e of document.querySelectorAll('.app, .screen, .body, .pageview>.scroll, .wb, .page, .top')) if (shown(e) && e.scrollWidth > e.clientWidth + 1) found.add(`${name(e).slice(0, 60)} overflows by ${e.scrollWidth - e.clientWidth}`)
  // controls keep their size, and their words
  for (const e of document.querySelectorAll('.btn, .sg, .tag, .chip, .tab, .rl, .lk, .sev')) {
    if (!shown(e)) continue
    const s = getComputedStyle(e)
    if (s.textOverflow !== 'ellipsis' && !e.querySelector('.el') && e.scrollWidth > e.clientWidth + 1 && s.display !== 'inline') found.add(`${name(e)} is cut off`)
  }
  for (const [of, w, h] of [['.ck', 16, 16], ['.sw', 32, 18], ['.ib', 0, 0], ['.disc', 0, 0], ['.dot', 8, 8]] as const) {
    for (const e of document.querySelectorAll<HTMLElement>(of)) if (shown(e) && e.offsetWidth && ((w && e.offsetWidth !== w) || (h && e.offsetHeight !== h) || (e.querySelector('svg')?.getBoundingClientRect().width ?? 9) < 8)) found.add(`${name(e)} is ${e.offsetWidth} by ${e.offsetHeight}`)
  }
  for (const i of document.querySelectorAll('input')) if (shown(i) && i.clientWidth > 1 && i.type !== 'checkbox' && i.scrollWidth > i.clientWidth + 1 && i.value.length < 16) found.add(`${name(i)} cuts off ${i.value}`)
  // what floats on a map: nothing lies on something else
  const floats = [...document.querySelectorAll('.map .over .pill, .map .over .disc, .map .over .card, .map .credit, .map .fly-wind, .map .scale')].filter((e) => shown(e) && !e.parentElement!.closest('.pill, .card') && !e.closest('.maplibregl-marker')).map((e) => ({ e, r: e.getBoundingClientRect() }))
  for (const [i, a] of floats.entries()) for (const b of floats.slice(i + 1)) if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 2) found.add(`${name(a.e)} lies on ${name(b.e)}`)
  for (const b of document.querySelectorAll('button')) if (shown(b) && !b.textContent.trim() && !b.closest('[data-tip]') && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby')) found.add(`${name(b)} has no name`)
  for (const b of document.querySelectorAll('button')) if (shown(b) && b.querySelector('svg') && !b.textContent.trim() && !b.closest('[data-tip]') && !b.matches('[role=combobox], [aria-haspopup=listbox], .mark')) found.add(`${name(b)} has no tooltip`)
  // the top bar and the strips: each thing beside the next, inside its strip. What the pinned modes have no room for wraps out of sight
  for (const strip of document.querySelectorAll('.top, .tabs, .seg, .pins')) {
    if (!shown(strip)) continue
    const box = strip.getBoundingClientRect()
    const parts = [...strip.children].filter((c) => shown(c) && !c.matches('.grow, .div') && c.getBoundingClientRect().width > 0).map((c) => ({ c, r: c.getBoundingClientRect() })).filter(({ r }) => r.top < box.bottom)
    for (const [i, { c, r }] of parts.entries()) {
      if (r.left < box.left - 1 || r.right > box.right + 1) found.add(`${name(c)} sticks out of ${strip.className}`)
      const next = parts[i + 1]
      if (next && !/absolute|fixed/.test(getComputedStyle(next.c).position) && next.r.left < r.right - 1 && next.r.top < r.bottom - 1) found.add(`${name(c)} is under ${name(next.c)}`)
    }
  }
  // readable: WCAG 3:1 for what is written, whatever its size
  // a mix of colors comes as color(srgb …), its parts from 0 to 1
  const rgba = (c: string) => {
    const n = c.match(/-?[\d.]+(e-?\d+)?/g)?.map(Number) ?? []
    return /^rgba?\(/.test(c) ? n : /^color\(srgb /.test(c) ? n.map((v, i) => (i < 3 ? v * 255 : v)) : [0, 0, 0, 0]
  }
  const light = (c: number[]) => [0, 1, 2].map((i) => c[i]! / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    const e = t.parentElement
    if (!t.textContent?.trim() || !e || !shown(e) || e.closest('svg, :disabled, .dis, .off, [aria-disabled=true], .toasts, .map, canvas')) continue
    let back: number[] | undefined, faint = 1
    const over: number[][] = []
    for (let p: Element | null = e; p; p = p.parentElement) {
      const s = getComputedStyle(p), c = rgba(s.backgroundColor)
      faint *= Number(s.opacity)
      if (s.backgroundImage !== 'none') break
      // the mark of what is chosen is a pseudo-element under its words
      const mark = getComputedStyle(p, '::before')
      if (mark.position === 'absolute' && mark.zIndex === '-1') { const m = rgba(mark.backgroundColor); if (m[3] !== 0) c.splice(0, 4, ...m) }
      if ((c[3] ?? 1) > 0) over.push(c)
      if ((c[3] ?? 1) === 1) { back = over.reduceRight((under, o) => [0, 1, 2].map((i) => o[i]! * (o[3] ?? 1) + under[i]! * (1 - (o[3] ?? 1)))); break }
    }
    if (!back || faint < 1) continue
    const [a, b] = [light(rgba(getComputedStyle(e).color)), light(back)].sort((x, y) => y - x) as [number, number]
    const ratio = (a + 0.05) / (b + 0.05)
    if (ratio < 3) found.add(`${name(e)} has a contrast of ${ratio.toFixed(1)}`)
  }
  return [...found]
}

test('what is wrong is found', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  expect(await page.evaluate(faults)).toEqual([])
  await page.evaluate(() => {
    const add = (to: string, html: string) => document.querySelector(to)!.insertAdjacentHTML('beforeend', html)
    add('.top', '<button class="chip" id="cut">Long words</button><button class="chip" id="over">Over</button><button class="ib"><svg width="16"></svg></button>')
    add('.app', '<p id="pale">Pale</p><i class="ck" id="thin"></i>')
    const style = (id: string, css: Partial<CSSStyleDeclaration>) => Object.assign(document.getElementById(id)!.style, css)
    style('cut', { width: '30px', overflow: 'hidden' })
    style('over', { marginLeft: '-20px' })
    style('pale', { position: 'absolute', color: '#222', background: '#111' })
    style('thin', { position: 'absolute', width: '9px' })
  })
  const found = (await page.evaluate(faults)).join('\n')
  for (const what of ['“Long words” is cut off', '“Long words” is under', 'has no name', 'has no tooltip', '“Pale” has a contrast', 'is 9 by 16']) expect(found).toContain(what)
})

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    // PLAN's map starts where a map was left
    test.use({ settings: { ui_theme: theme, ...(themeId && { ui_theme_id: themeId }), maplast_lat: '-27.7642', maplast_lng: '153.3306', maplast_zoom: '15.5' } })
    test.setTimeout(300_000)
    /** Keeps the picture, and says what is wrong in it. */
    const look = async (page: Page, name: string, wait = 350) => {
      now = name
      await page.mouse.move(700, 4)
      await page.waitForTimeout(wait)
      await page.screenshot({ animations: 'disabled', path: join(out, theme, `${name.replaceAll('/', '-')}.png`) })
      expect.soft(await page.evaluate(faults), `${theme}: ${name}`).toEqual([])
    }
    let now = ''
    const watch = (page: Page) => {
      const errors: string[] = []
      now = 'starting'
      // offline, a tile that isn't kept is a 404
      page.on('console', (m) => m.type() === 'error' && !(/404/.test(m.text()) && /tile|terrain|elevation/.test(m.location().url)) && errors.push(`${now}: ${m.text()} ${m.location().url}`))
      page.on('pageerror', (e) => errors.push(String(e)))
      return errors
    }
    const pages = async (page: Page, screen: 'SETUP' | 'CONFIG', only?: string[]) => {
      await go(page, screen)
      const all = page.getByRole('navigation', { name: 'Setup pages' })
      await all.locator('button').first().waitFor()
      for (const closed = all.locator('[aria-expanded=false]'); await closed.count();) await closed.first().click()
      // TP's CONFIG is SETUP's section Software: its pages alone, and SETUP's are the rest
      const config = all.locator('div.col').filter({ has: page.getByRole('button', { name: 'Software', exact: true }) })
      const list = screen === 'CONFIG' ? config : all
      const inConfig = (await config.locator('button:not([aria-expanded])').allInnerTexts()).map((t) => t.trim())
      const titles = (await list.locator('button:not([aria-expanded])').allInnerTexts()).map((t) => t.trim()).filter((t) => screen === 'CONFIG' || !inConfig.includes(t))
      expect(titles.length).toBeGreaterThan(screen === 'CONFIG' ? 3 : 5)
      for (const title of only ?? titles) {
        await list.getByRole('button', { name: title, exact: true }).click()
        await look(page, `${only ? 'plane-' : ''}${screen.toLowerCase()}-${title}`)
        // what a page asks on opening, as AM32 does of the connection
        const asks = page.locator('dialog[open]')
        if (await asks.count()) await asks.getByRole('button', { name: 'Cancel', exact: true }).click()
      }
    }

    test.describe('a quad', () => {
      // nothing is asked of the real websites
      test.use({ query: 'fake=1&flown=1', env: { TPN_WEB_TOOLS: JSON.stringify({ am32: 'http://127.0.0.1:9/', titanlrs: 'http://127.0.0.1:9/', backpack: 'http://127.0.0.1:9/', edgetx: 'http://127.0.0.1:9/' }) } })
      test('FLY with each tab', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        await look(page, 'fly', 1500)
        for (const tab of ['Actions', 'Video', 'Tuning', 'Status', 'Inspector', 'PreFlight', 'Logs']) {
          const t = page.getByRole('tab', { name: tab, exact: true })
          if (!(await t.isVisible())) {
            await page.getByRole('button', { name: /^More/ }).first().click()
            await page.getByRole('menuitem', { name: tab, exact: true }).click()
          } else await t.click()
          await look(page, `fly-${tab}`)
        }
        for (const tab of ['Messages', 'Params', 'Live Data', '3D Map']) {
          const t = page.getByRole('tab', { name: tab, exact: true })
          if ((await t.getAttribute('aria-selected')) !== 'true') await t.click()
          await look(page, `fly-under-${tab}`, 700)
        }
        expect(errors).toEqual([])
      })
      test('PLAN, SITL and HELP', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        for (const s of ['PLAN', 'SITL', 'HELP']) await go(page, s).then(() => look(page, s.toLowerCase(), 900))
        expect(errors).toEqual([])
      })
      test('every page of SETUP', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        await pages(page, 'SETUP')
        expect(errors).toEqual([])
      })
      test('every page of CONFIG', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        await pages(page, 'CONFIG')
        expect(errors).toEqual([])
      })
      test('the windows', async ({ started: { app, page } }) => {
        const errors = watch(page)
        await app.evaluate(({ dialog }) => {
          dialog.showOpenDialog = () => Promise.resolve({ canceled: true, filePaths: [] })
          dialog.showSaveDialog = () => Promise.resolve({ canceled: true, filePath: '' })
        })
        await resize(page, 1440, 900)
        const tools = page.getByRole('dialog', { name: 'Tools', exact: true })
        const open = async () => { if (!(await tools.isVisible())) await page.keyboard.press('ControlOrMeta+f').then(() => tools.waitFor()) }
        await rail(page)
        await open()
        await look(page, 'tools')
        const names = (await tools.locator('.tool button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') ?? ''))).filter((n) => n.startsWith('Open: '))
        const others = page.getByRole('dialog').or(page.getByRole('alertdialog')).filter({ hasNot: page.locator('.tools-list') })
        for (const name of names) {
          await open()
          now = name
          await tools.getByRole('button', { name, exact: true }).click()
          await others.first().waitFor({ timeout: 2000 }).catch(() => undefined)
          // by itself, over FLY
          await tools.getByRole('button', { name: 'Close', exact: true }).click({ timeout: 1500 }).catch(() => undefined)
          if (await others.count()) await look(page, `window-${name.slice(6)}`, 500)
          for (let i = 0; i < 8 && (await others.count()); i++) {
            await others.last().getByRole('button', { name: /^(Cancel|No|OK|Close.*)$/ }).first().click({ timeout: 3000 }).catch(() => page.keyboard.press('Escape'))
            await page.waitForTimeout(150)
          }
          await go(page, 'FLY')
        }
        expect(errors).toEqual([])
      })
      test('the top bar’s menus, the connection panel and dialogs', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        await page.getByRole('button', { name: /^Flight mode/ }).click()
        await look(page, 'mode-list')
        await page.keyboard.press('Escape')
        await page.locator('.top').getByRole('button', { name: /GPS/ }).first().click()
        await look(page, 'gps')
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: /^Connection:/ }).click()
        await look(page, 'connection')
        await page.getByRole('button', { name: /^Connection:/ }).click()
        await page.keyboard.press('ControlOrMeta+k')
        await page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).first().fill('fail')
        await look(page, 'search')
        await page.keyboard.press('Escape')
        await page.locator('.map').first().click({ button: 'right', position: { x: 300, y: 250 } })
        await look(page, 'fly-menu')
        await page.keyboard.press('Escape')
        await go(page, 'PLAN')
        await page.waitForTimeout(600)
        await page.getByRole('main', { name: 'PLAN' }).locator('.map').first().click({ button: 'right', position: { x: 500, y: 250 } })
        await look(page, 'plan-menu')
        expect(errors).toEqual([])
      })
      test('the six screens at 1920, 1366, 1024 and 800', async ({ started: { page } }) => {
        const errors = watch(page)
        for (const width of [1920, 1366, 1024, 800]) {
          await resize(page, width, { 1920: 1080, 1366: 768, 1024: 768, 800: 1100 }[width]!)
          for (const s of ['FLY', 'PLAN', 'SETUP', 'SITL', 'HELP', 'SETTINGS']) await go(page, s).then(() => look(page, `${width}-${s.toLowerCase()}`, 600))
        }
        await page.getByRole('button', { name: /^Connection:/ }).click()
        await look(page, '800-connection')
        expect(errors).toEqual([])
      })
    })
    test.describe('three vehicles, a plane in front', () => {
      test.use({ query: 'fake=3' })
      test('what a quad doesn’t have', async ({ started: { page } }) => {
        const errors = watch(page)
        await resize(page, 1440, 900)
        await look(page, 'plane-fly', 1200)
        for (const tab of ['Gauges', 'Transponder', 'Swarm']) {
          await page.getByRole('button', { name: /^(\+|Add.*)$/ }).first().click()
          await page.getByRole('menuitem', { name: new RegExp(`${tab}$`) }).click()
          await look(page, `plane-fly-${tab}`)
        }
        await page.getByRole('button', { name: /^Connection:/ }).click()
        await look(page, 'plane-connection')
        await page.getByRole('button', { name: /^Connection:/ }).click()
        await pages(page, 'SETUP', ['Control Surfaces'])
        await pages(page, 'CONFIG', ['Basic Tuning'])
        expect(errors).toEqual([])
      })
    })
    test('nothing connected', async ({ started: { page } }) => {
      const errors = watch(page)
      await resize(page, 1440, 900)
      for (const s of ['FLY', 'PLAN', 'SETUP', 'SITL', 'SETTINGS']) await go(page, s).then(() => look(page, `none-${s.toLowerCase()}`, 600))
      await page.getByRole('button', { name: /^Connection/ }).click()
      await look(page, 'none-connection')
      expect(errors).toEqual([])
    })
  })
}

/** Six to a sheet, drawn in a page: `TPN_SHEETS=1`. */
test.describe('contact sheets', () => {
  test.skip(!process.env['TPN_SHEETS'], 'only for looking at')
  test('ours and the mocks’', async () => {
    test.setTimeout(300_000)
    // a browser's path, where Playwright's own is not installed
    const browser = await chromium.launch(process.env['TPN_CHROMIUM'] ? { executablePath: process.env['TPN_CHROMIUM'] } : {})
    const page = await browser.newPage({ viewport: { width: 1920, height: 1290 } })
    await mkdir(join(out, 'sheets'), { recursive: true })
    for (const [kind, dir] of [['dark', join(out, 'dark')], ['light', join(out, 'light')], ['mock-dark', join(mocks, 'dark')], ['mock-light', join(mocks, 'light')]] as const) {
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(png|jpg)$/.test(f)).sort() : []
      const index: string[] = []
      for (let i = 0; i < files.length; i += 6) {
        const some = files.slice(i, i + 6)
        await page.setContent(`<body style="margin:0;background:#777;font:600 13px sans-serif;display:grid;grid-template-columns:repeat(3,640px);align-content:start">${some.map((f) => `<figure style="margin:0;height:645px;padding:2px;box-sizing:border-box;overflow:hidden">${f}<img style="display:block;max-width:636px;max-height:622px" src="data:image/${f.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(join(dir, f)).toString('base64')}"></figure>`).join('')}`)
        await page.waitForFunction(() => [...document.images].every((m) => m.complete))
        const sheet = `${kind}-${String(i / 6 + 1).padStart(2, '0')}`
        await page.screenshot({ path: join(out, 'sheets', `${sheet}.png`), type: 'png' })
        index.push(`${sheet}: ${some.join(', ')}`)
      }
      await writeFile(join(out, 'sheets', `${kind}.txt`), index.join('\n'))
    }
    await browser.close()
  })
})
