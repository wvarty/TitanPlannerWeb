/** Themes: the format, how one is made from others, and what one can't do. docs/themes.md */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, parseColor, withAlpha } from '../../src/theme/color.ts'
import { kindOf, readTheme, resolveTheme, ruled, themeCss, tokenVar, type ThemeSource } from '../../src/theme/index.ts'
import { themeJsonSchema } from '../../src/theme/schema.ts'

const at = new URL('../../data/themes/', import.meta.url)
const text = (path: string) => readFileSync(new URL(path, at), 'utf8')
const builtin: ThemeSource[] = [{ id: 'base', json: text('base/theme.json') }, { id: 'td', json: text('td/theme.json') }, { id: 'snipes', json: text('snipes/theme.json'), css: text('snipes/theme.css') }, { id: 'recon', json: text('recon/theme.json'), css: text('recon/theme.css') }]
const theme = (id: string, file: object, css?: string): ThemeSource => ({ id, json: JSON.stringify({ version: 1, name: id, dark: {}, light: {}, ...file }), css })
const resolve = (...own: ThemeSource[]) => resolveTheme(own[0]!.id, new Map([...builtin, ...own].map((s) => [s.id, s])))
const why = (...own: ThemeSource[]): string => { try { resolve(...own); return '' } catch (e) { return (e as Error).message } }

describe('the themes that come with the app', () => {
  it('are whole, in dark and in light', () => {
    for (const id of ['td', 'snipes', 'recon']) {
      const t = resolveTheme(id, new Map(builtin.map((s) => [s.id, s])))
      expect(Object.keys(t.dark).filter((k) => !k.startsWith('palette.')).sort()).toEqual(Object.keys(t.light).filter((k) => !k.startsWith('palette.')).sort())
      expect(t.dark['surface.panel']).not.toBe(t.light['surface.panel'])
      expect(Object.values(t.dark).filter((v) => /[{}]/.test(String(v)))).toEqual([])
    }
  })
  it('Titan Dynamics and Snipes have nothing of what only Recon changes', () => {
    const [td, snipes, recon] = ['td', 'snipes', 'recon'].map((id) => resolveTheme(id, new Map(builtin.map((s) => [s.id, s])))) as [ReturnType<typeof resolve>, ReturnType<typeof resolve>, ReturnType<typeof resolve>]
    for (const t of [td, snipes]) {
      expect(t.resetColors).toEqual({ dark: {}, light: {} })
      expect([t.map.vehicle, t.tile.trend]).toEqual(['picture', 'behind'])
      for (const side of [t.dark, t.light]) {
        expect(['map.imagery.saturation', 'map.imagery.contrast', 'map.imagery.brightness', 'map.waypoint.radius', 'map.zoom.line', 'dashboard.numberMax'].map((k) => side[k])).toEqual([0, 0, 1, '50%', '4px', '160px'])
        for (const [k, same] of [['status.armed', 'status.warning'], ['text.onArmed', 'text.onStatus'], ['status.disarmed', 'status.warning'], ['status.connected', 'status.good'], ['font.figures', 'font.body'], ['map.route.done', 'map.route.line'], ['map.route.flown', 'map.route.active']] as const) expect(side[k], k).toBe(side[same])
      }
    }
    expect([recon.map.vehicle, recon.tile.trend, recon.dark['status.armed'], recon.light['status.armed']]).toEqual(['arrow', 'beside', '#C8F031', '#476000'])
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
