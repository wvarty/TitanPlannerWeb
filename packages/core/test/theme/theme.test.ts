/** TP's themes, read, and the interface's colors worked out from them. */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blend, contrast, hex, readable, readColor, type Rgb } from '../../src/theme/color.ts'
import { hudColors, isDark, isThemeFile, parseTheme, themeName, themeTokens } from '../../src/theme/index.ts'

const load = (name: string) => parseTheme(readFileSync(new URL(`../../data/themes/${name}.mpsystheme`, import.meta.url), 'utf8'))
const file = (colors: string) => `<?xml version="1.0"?><ThemeColorTable><colors>${colors}</colors><iconSet>BurnKermitIconSet</iconSet></ThemeColorTable>`
const item = (name: string, web: string) => `<ThemeColor><strColorItemName>x</strColorItemName><clrColor Web="${web}" /><strVariableName>${name}</strVariableName></ThemeColor>`

test('colors by name and number, as .NET reads them', () => {
  expect(['White', 'WhiteSmoke', 'LightGrey', '#9bb824', '#fff', 'ButtonFace', 'nonsense', ''].map((c) => { const v = readColor(c); return v && hex(v) }))
    .toEqual(['#FFFFFF', '#F5F5F5', '#D3D3D3', '#9BB824', '#FFFFFF', '#F0F0F0', undefined, undefined])
  expect(hex(blend([0, 0, 0], [255, 255, 255], 0.5))).toBe('#808080')
})
test('a color is taken toward the text as far as it must be to be read', () => {
  const page: Rgb = [0xEE, 0xEE, 0xEE], c = readable([0xFF, 0xFF, 0x99], page, [0, 0, 0])
  expect(contrast(c, page)).toBeGreaterThanOrEqual(4.5)
  expect(readable([0, 0, 0], page, [0, 0, 0])).toEqual([0, 0, 0])
})
describe('files', () => {
  test('TP\u2019s default', () => {
    const t = load('TitanDynamics')
    expect(isDark(t)).toBe(true)
    expect(themeTokens(t)).toMatchObject({ '--k': '#101112', '--p1': '#1E1F20', '--p3': '#38393A', '--t1': '#FFFFFF', '--cy': '#FF911B', '--on-cy': '#522507', '--sel': '#834514' })
    expect(hudColors(t)).toEqual({ text: '#F8F8F8', target: '#FF911B', sky: ['#4A90C9', '#9DC4DB'], ground: ['#8BA51E', '#364205'] })
  })
  test('the colors that tokens.css starts with are the default\u2019s', () => {
    const css = readFileSync(new URL('../../../ui/src/theme/tokens.css', import.meta.url), 'utf8'), at = css.indexOf('[data-theme="light"]{')
    for (const [part, light] of [[css.slice(0, at), false], [css.slice(at), true]] as const)
      for (const [k, v] of Object.entries(themeTokens(load('TitanDynamics'), light))) expect.soft(new RegExp(`(?<=[{;\\s])${k}:([^;}]*)`).exec(part)?.[1], `${k} ${light ? 'light' : 'dark'}`).toBe(v)
  })
  test('a light one is light, with no other side', () => {
    const t = load('HighContrast')
    expect(isDark(t)).toBe(false)
    expect(themeTokens(t, true)).toEqual(themeTokens(t))
  })
  test('what is written on what can be read, in each', () => {
    for (const name of ['TitanDynamics', 'BurntKermit', 'HighContrast']) {
      const c = Object.fromEntries(Object.entries(themeTokens(load(name))).map(([k, v]) => [k, readColor(v)!]))
      for (const [text, back] of [['--t1', '--p3'], ['--t2', '--p2'], ['--t3', '--p2'], ['--cy', '--p2'], ['--on-cy', '--cy'], ['--on-sel', '--sel'], ['--nav', '--k']] as const) expect.soft(contrast(c[text]!, c[back]!), `${name} ${text} on ${back}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  test('one that leaves colors out has TP\u2019s for them, and one that can\u2019t be read is black', () => {
    const t = parseTheme(`\uFEFF${file(item('ButBG', '#112233') + item('TextColor', 'what') + item('Unknown', 'Red'))}`)
    expect([t.ButBG, t.TextColor, t.HudGroundTop]).toEqual([[0x11, 0x22, 0x33], [0, 0, 0], [0x9B, 0xB8, 0x24]])
  })
  test('one of a single color, and what is no theme', () => {
    expect(parseTheme(file(item('ButBG', 'Red'))).ButBG).toEqual([255, 0, 0])
    for (const bad of ['', 'hello', '<a/>', '<ThemeColorTable/>']) expect(() => parseTheme(bad)).toThrow('not a theme')
  })
  test('panels are told apart, though a file has one gray for all', () => {
    const same = ['BGColor', 'ControlBGColor', 'BSVButtonAreaBGColor', 'BGColorTextBox'].map((n) => item(n, '#303030')).join('')
    const c = themeTokens(parseTheme(file(same)))
    expect(new Set([c['--k'], c['--p1'], c['--p2'], c['--p3'], c['--p4']]).size).toBe(5)
  })
  test('names', () => {
    expect(['TitanDynamics.mpsystheme', 'BurntKermit.mpsystheme', 'myTheme.mpusertheme'].map(themeName)).toEqual(['Titan Dynamics', 'Burnt Kermit', 'myTheme'])
    expect(['a.mpsystheme', 'My one.MPUSERTHEME', '../a.mpsystheme', 'a.xml', '.mpsystheme'].map(isThemeFile)).toEqual([true, true, false, false, false])
  })
})
