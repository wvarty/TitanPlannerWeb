/** Themes: the format, how one is made from others, and what one can't do. docs/themes.md */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, parseColor, withAlpha } from '../../src/theme/color.ts'
import { kindOf, readTheme, resolveTheme, ruled, themeCss, tokenVar, type ThemeSource } from '../../src/theme/index.ts'
import { themeJsonSchema } from '../../src/theme/schema.ts'

const at = new URL('../../data/themes/', import.meta.url)
const text = (path: string) => readFileSync(new URL(path, at), 'utf8')
const builtin: ThemeSource[] = [{ id: 'base', json: text('base/theme.json') }, { id: 'td', json: text('td/theme.json') }, { id: 'snipes', json: text('snipes/theme.json'), css: text('snipes/theme.css') }, { id: 'recon', json: text('recon/theme.json'), css: text('recon/theme.css') }, { id: 'burnt-kermit', json: text('burnt-kermit/theme.json'), css: text('burnt-kermit/theme.css') }, { id: 'glacier', json: text('glacier/theme.json'), css: text('glacier/theme.css') }, { id: 'neon-dusk', json: text('neon-dusk/theme.json'), css: text('neon-dusk/theme.css') }]
const theme = (id: string, file: object, css?: string): ThemeSource => ({ id, json: JSON.stringify({ version: 1, name: id, dark: {}, light: {}, ...file }), css })
const resolve = (...own: ThemeSource[]) => resolveTheme(own[0]!.id, new Map([...builtin, ...own].map((s) => [s.id, s])))
const why = (...own: ThemeSource[]): string => { try { resolve(...own); return '' } catch (e) { return (e as Error).message } }
/** where a color is round the wheel of hues, in degrees */
function hue(color: string): number {
  const [r, g, b] = parseColor(color)!.rgb.map((v) => v / 255) as [number, number, number]
  const most = Math.max(r, g, b), spread = most - Math.min(r, g, b)
  if (spread === 0) return 0
  const at = most === r ? ((g - b) / spread) % 6 : most === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return (at * 60 + 360) % 360
}

describe('the themes that come with the app', () => {
  it('are whole, in dark and in light', () => {
    for (const id of ['td', 'snipes', 'recon', 'burnt-kermit', 'glacier', 'neon-dusk']) {
      const t = resolveTheme(id, new Map(builtin.map((s) => [s.id, s])))
      expect(Object.keys(t.dark).filter((k) => !k.startsWith('palette.')).sort()).toEqual(Object.keys(t.light).filter((k) => !k.startsWith('palette.')).sort())
      expect(t.dark['surface.panel']).not.toBe(t.light['surface.panel'])
      expect(Object.values(t.dark).filter((v) => /[{}]/.test(String(v)))).toEqual([])
    }
  })
  it('Glacier and Neon Dusk are Titan Dynamics in other colors: its HUD and its panels, with screens that move as they change, and armed keeps the warning\u2019s color, which is not the accent', () => {
    const [td, glacier, neon] = ['td', 'glacier', 'neon-dusk'].map((id) => resolveTheme(id, new Map(builtin.map((s) => [s.id, s])))) as [ReturnType<typeof resolve>, ReturnType<typeof resolve>, ReturnType<typeof resolve>]
    for (const t of [glacier, neon]) {
      expect(td.panels.screens).toBeUndefined()
      expect([t.hud, t.panels]).toEqual([td.hud, { ...td.panels, screens: { transition: true } }])
      for (const side of [t.dark, t.light]) {
        expect(side['status.armed']).toBe(side['status.warning'])
        expect(side['status.armed']).not.toBe(side['accent.color'])
        // an accent that is told from what warns: far from it round the wheel of hues
        const apart = Math.abs(hue(String(side['accent.color'])) - hue(String(side['status.warning'])))
        expect(Math.min(apart, 360 - apart)).toBeGreaterThan(50)
      }
    }
    expect([glacier.name, glacier.dark['accent.color'], glacier.light['accent.color']]).toEqual(['Glacier', '#00F0FF', '#007E94'])
    expect([neon.name, neon.dark['accent.color'], neon.light['accent.color'], neon.dark['font.figures']]).toEqual(['Neon Dusk', '#F45CFF', '#A316B8', "'Barlow Semi Condensed', 'Barlow', sans-serif"])
    // Reset gives the dashboard each one's own colors
    expect([glacier.resetColors.dark['alt'], glacier.resetColors.dark['wp_dist'], neon.resetColors.dark['airspeed'], neon.resetColors.dark['default']]).toEqual(['#00F0FF', '#C6FF3D', '#F45CFF', '#19F0FF'])
    // and neither is Snipes in another name: Glacier's accent is another cyan, on teal and not on Snipes' black
    const snipes = resolveTheme('snipes', new Map(builtin.map((s) => [s.id, s])))
    expect([glacier.dark['accent.color'], glacier.dark['surface.panel'], glacier.hud]).not.toEqual([snipes.dark['accent.color'], snipes.dark['surface.panel'], snipes.hud])
  })
  it('Burnt Kermit is Mission Planner’s: its theme file’s colors, its buttons and its HUD', () => {
    // ../TitanPlanner/BurntKermit.mpsystheme, by its names
    const t = resolveTheme('burnt-kermit', new Map(builtin.map((s) => [s.id, s])))
    expect([t.name, t.hud]).toEqual(['Burnt Kermit', 'legacy'])
    // BGColor, ControlBGColor, BSVButtonAreaBGColor, TextColor, ZedGraphChartFill
    expect([t.dark['surface.panel'], t.dark['surface.control'], t.dark['surface.window'], t.dark['text.primary'], t.dark['surface.chart']]).toEqual(['#262728', '#434445', '#141516', '#FFFFFF', '#1F1F20'])
    // ButBG and ButtonTextColor, in dark and in light; BannerColor1 for what is chosen; HorizontalPBValueColor
    for (const side of [t.dark, t.light]) expect([side['button.primary'], side['button.primaryText'], side['selection.background']]).toEqual(['#94C11F', '#405704', '#405704'])
    expect([t.dark['accent.color'], t.dark['accent.bar']]).toEqual(['#94C11F', '#94C11F'])
    // HudText, HudSkyTop and HudSkyBot (Blue, LightBlue), HudGroundTop and HudGroundBot
    expect([t.dark['hud.text'], t.dark['hud.skyTop'], t.dark['hud.skyBottom'], t.dark['hud.groundTop'], t.dark['hud.groundBottom']]).toEqual(['#D3D3D3', '#0000FF', '#ADD8E6', '#9BB824', '#414F07'])
    // MyButton.cs: the gradient to ButBGBot, and its outline; what warns in red text keeps the app's own ground
    expect(t.css).toContain('linear-gradient(var(--tk-button-primary),#CDE296)')
    expect(t.css).toContain('inset 0 0 0 1px #799429')
    expect(t.css).not.toMatch(/danger/)
    expect(t.dark['button.background']).toBe(t.dark['surface.control'])
    // the screens stay where Mission Planner has its menu, and a tile is a number under its name
    expect([t.panels.nav.reveal, t.tile.align, t.tile.unit, t.tile.range]).toEqual(['always', 'center', 'label', 'none'])
  })
  it('Titan Dynamics and Snipes have nothing of what only Recon changes', () => {
    const [td, snipes, recon] = ['td', 'snipes', 'recon'].map((id) => resolveTheme(id, new Map(builtin.map((s) => [s.id, s])))) as [ReturnType<typeof resolve>, ReturnType<typeof resolve>, ReturnType<typeof resolve>]
    for (const t of [td, snipes]) {
      expect(t.resetColors).toEqual({ dark: {}, light: {} })
      expect(t.tile.trend).toBe('behind')
      for (const side of [t.dark, t.light]) {
        expect(['map.imagery.saturation', 'map.imagery.contrast', 'map.imagery.brightness', 'map.waypoint.radius', 'map.zoom.line', 'dashboard.numberMax'].map((k) => side[k])).toEqual([0, 0, 1, '50%', '4px', '160px'])
        for (const [k, same] of [['status.armed', 'status.warning'], ['text.onArmed', 'text.onStatus'], ['status.disarmed', 'status.warning'], ['status.connected', 'status.good'], ['font.figures', 'font.body'], ['map.route.done', 'map.route.line'], ['map.route.flown', 'map.route.active']] as const) expect(side[k], k).toBe(side[same])
      }
    }
    expect([recon.tile.trend, recon.dark['status.armed'], recon.light['status.armed']]).toEqual(['beside', '#C8F031', '#476000'])
  })
  it('have the schema an editor reads as it is made now: node tools/themes/schema.ts', () => {
    expect(JSON.parse(text('theme.schema.json'))).toEqual(JSON.parse(JSON.stringify(themeJsonSchema(text('base/theme.json')))))
  })
})

describe('a theme from a file', () => {
  it('has what it extends, and its own over that', () => {
    const t = resolve(theme('mine', { extends: 'snipes', tokens: { palette: { blood: '#C00' }, map: { track: '{palette.blood}' } }, light: { accent: { color: '#125FB3' } }, tile: { range: 'bar' } }, '.x{color:red}'))
    expect([t.dark['map.track'], t.light['map.track']]).toEqual(['#C00', '#C00'])
    expect(t.tile).toEqual({ align: 'center', unit: 'label', range: 'bar', numbers: 'fit', level: 'number', columns: 5, trend: 'behind' })
    expect(t.hud).toBe('snipes')
    // the styles too, its own last
    expect(t.css.indexOf('.wpm')).toBeLessThan(t.css.indexOf('.x{'))
  })
  it('what refers to a token it changes follows, also where the base has it', () => {
    const t = resolve(theme('mine', { extends: 'td', dark: { accent: { color: '#33CCAA', text: '#000000' } } }))
    expect([t.dark['icon.tile'], t.dark['reading.text']]).toEqual(['#33CCAA', '#33CCAA'])
    expect(t.light['icon.tile']).not.toBe('#33CCAA')
  })
  it('a color can be had at an opacity', () => {
    const t = resolve(theme('mine', { tokens: { palette: { a: '#102030' }, map: { track: '{palette.a / 40%}' } } }))
    expect(parseColor(String(t.dark['map.track']))).toEqual({ rgb: [16, 32, 48], alpha: 0.4 })
  })
  it('has colors for the dashboard’s Reset, a token’s as it is on each side', () => {
    const of = (resetColors: Record<string, string>) => resolve(theme('mine', { extends: 'td', dark: { accent: { color: '#33CCAA', text: '#000000' } }, light: { accent: { color: '#125FB3' } }, dashboard: { resetColors } })).resetColors
    expect(of({ default: '', alt: 'Orange', wp_dist: '{accent.color}' })).toEqual({ dark: { default: '', alt: '#FFA500', wp_dist: '#33CCAA' }, light: { default: '', alt: '#FFA500', wp_dist: '#125FB3' } })
    for (const wrong of ['nothing', '{accent.none}', '{nav.width}']) expect(() => of({ alt: wrong })).toThrow('dashboard.resetColors.alt must be a color')
  })
  it('extends the base where it says nothing', () => {
    expect(resolve(theme('mine', {})).dark['map.track']).toBe(resolveTheme('base', new Map(builtin.map((s) => [s.id, s]))).dark['map.track'])
  })
  it('without one of its sides is none', () => {
    expect(why({ id: 'half', json: JSON.stringify({ version: 1, name: 'Half', dark: {} }) })).toContain('it has no "light"')
  })
})

describe('what is wrong is said, with its place', () => {
  it.each([
    ['not JSON', { id: 'a', json: '{' }, 'theme.json is not valid JSON'],
    ['another version', theme('a', { version: 2 }), '"version": 1'],
    ['a key there isn’t', theme('a', { colours: {} }), 'colours'],
    ['a token there isn’t', theme('a', { tokens: { map: { trak: '#FFF' } } }), 'there is no token map.trak'],
    ['a color that isn’t one', theme('a', { dark: { accent: { color: 'orangeish' } } }), 'accent.color must be a color'],
    ['a length that isn’t one', theme('a', { tokens: { dashboard: { gap: 4 } } }), 'dashboard.gap must be a length'],
    ['a reference to nothing', theme('a', { tokens: { map: { track: '{palette.none}' } } }), 'map.track refers to palette.none'],
    ['a circle', theme('a', { tokens: { palette: { a: '{palette.b}', b: '{palette.a}' } } }), 'goes round in a circle'],
    ['a theme to extend that isn’t there', theme('a', { extends: 'gone' }), 'there is no theme gone to extend'],
    ['itself', theme('a', { extends: 'a' }), 'go round in a circle'],
    ['a rule for what can’t be asked', theme('a', { panels: { nav: { when: { raining: { mode: 'push' } } } } }), 'panels.nav.when'],
    ['more than a value', theme('a', { tokens: { shadow: { side: '0 0 0 red;} body{display:none' } } }), 'shadow.side can\u2019t be'.replace('\u2019', "'")],
    ['another sheet', theme('a', {}, '@import "http://example.com/x.css";'), "can't import"],
    ['a picture from elsewhere', theme('a', {}, '.x{background:url(https://example.com/x.png)}'), 'pictures written into it'],
    ['the same, spelled another way', theme('a', {}, '.x{background:u\\72l(https://example.com/x.png)}'), 'pictures written into it'],
    ['a layer of its own', theme('a', {}, '@layer guard{.x{color:red}}'), "can't have layers"],
  ])('%s', (_, source, words) => { expect(why(source)).toContain(words) })
  it('a picture that is in the file is one', () => {
    expect(why(theme('a', {}, '.x{background:url("data:image/png;base64,AAAA")}'))).toBe('')
  })
})

describe('what must be read can be, whatever a theme does', () => {
  it.each([
    ['text on a panel', { dark: { text: { primary: '#333333' } } }, 'text.primary can\'t be read on surface.'],
    ['what is wrong', { dark: { status: { warning: '#222222' } } }, 'on status.warning in dark'],
    ['in light as well', { light: { text: { primary: '#EEEEEE' } } }, 'in light'],
    ['a color nobody sees', { dark: { status: { warning: '#FF000000' } } }, 'can\'t be read'],
  ])('%s', (_, file, words) => { expect(why(theme('a', file))).toContain(words) })
})

describe('the parts', () => {
  it('a value’s kind', () => {
    expect(['#FFF', 'rgba(0,0,0,.5)', 'red', 4, '4px', '0.2s', '120ms', '0 0 #0000'].map(kindOf)).toEqual(['color', 'color', 'color', 'number', 'length', 'time', 'time', 'text'])
    expect(withAlpha('#102030', 0.5)).toMatch(/^(#10203080|rgba?\()/)
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0)
  })
  it('the styles of each that comes with the app name only variables that are there', () => {
    // a theme's palette is not among them, so a color from it would be no color at all, and what it painted would be bare
    const all = new Map(builtin.map((s) => [s.id, s]))
    for (const s of builtin) {
      if (!s.css) continue
      const t = resolveTheme(s.id, all), there = new Set([...themeCss(t).matchAll(/(--tk-[\w-]+):/g)].map((m) => m[1]))
      const used = [...new Set([...t.css.matchAll(/var\(\s*(--tk-[\w-]+)/g)].map((m) => m[1]!))]
      expect(used.filter((v) => !there.has(v)), s.id).toEqual([])
    }
  })
  it('a token’s name in the styles, and no palette there', () => {
    expect(tokenVar('map.track')).toBe('--tk-map-track')
    const css = themeCss(resolve(theme('mine', {})))
    expect(css).toMatch(/^:root\{color-scheme:dark;.*--tk-map-track:/)
    expect(css).toContain('[data-theme="light"]{color-scheme:light;')
    expect(css).not.toContain('--tk-palette')
  })
  it('a panel’s rules: what is so now goes over the rest, the last of them most', () => {
    const rules = { mode: 'push' as const, when: { connected: { mode: 'overlay' as const, reveal: 'hover' as const }, narrow: { reveal: 'always' as const } } }
    const now = (connected: boolean, narrow = false) => ruled<{ mode?: 'push' | 'overlay' | undefined; reveal?: 'always' | 'hover' | undefined }>(rules, { connected, armed: false, narrow }, { mode: 'push', reveal: 'always' })
    expect(now(false)).toEqual({ mode: 'push', reveal: 'always' })
    expect(now(true)).toEqual({ mode: 'overlay', reveal: 'hover' })
    expect(now(true, true)).toEqual({ mode: 'overlay', reveal: 'always' })
    expect(ruled(undefined, { connected: true, armed: true, narrow: true }, { mode: 'push' })).toEqual({ mode: 'push' })
  })
  it('a file says its own version and name', () => {
    expect(readTheme(theme('a', { name: 'A' }))).toMatchObject({ version: 1, name: 'A' })
  })
})
