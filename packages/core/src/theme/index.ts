/**
 * TP's themes: its .mpsystheme files and a user's own .mpusertheme, which are the same (ThemeManager.cs, ThemeColorTable), and the
 * colors this interface is made of worked out from one.
 */
import { XMLParser } from 'fast-xml-parser'
import { blend, brightness, contrast, hex, readable, readColor, type Rgb } from './color.ts'

/** The colors used here, by TP's names, with what one that a file leaves out has: ThemeColorTable.InitColors. */
const first = {
  BGColor: '#262728', ControlBGColor: '#434445', TextColor: 'White', BGColorTextBox: '#434445', ButtonTextColor: '#405704', ButBG: '#94C11F', ButBGBot: '#CDE296',
  BannerColor1: '#405704', BSVButtonAreaBGColor: '#141516', UnselectedTextColour: 'WhiteSmoke', HorizontalPBValueColor: '#94C11F', ZedGraphChartFill: '#1F1F20',
  HudText: 'LightGray', HudGroundTop: '#9BB824', HudGroundBot: '#414F07', HudSkyTop: 'Blue', HudSkyBot: 'LightBlue',
}
export type ThemeColor = keyof typeof first
export type Theme = Readonly<Record<ThemeColor, Rgb>>

export const DEFAULT_THEME = 'TitanDynamics.mpsystheme'
export const isThemeFile = (name: string): boolean => /^[^\\/:*?"<>|]+\.(mpsystheme|mpusertheme)$/i.test(name)
/** "TitanDynamics.mpsystheme" is Titan Dynamics, and one of the user's is as they named it. TP ConfigPlanner.Layout.cs ThemeText */
export function themeName(file: string): string {
  const name = file.replace(/\.[^.]*$/, '')
  return /\.mpsystheme$/i.test(file) ? name.replaceAll(/(?<=\p{Ll})(?=\p{Lu})/gu, ' ') : name
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false, isArray: (tag) => tag === 'ThemeColor' })
/** Throws on what is no theme. A color that can't be read is black, as in TP (XMLColor.cs). */
export function parseTheme(xml: string): Theme {
  interface Item { strVariableName?: string; clrColor?: { '@Web'?: string } }
  const root = parser.parse(xml.replace(/^\uFEFF/, '')) as { ThemeColorTable?: { colors?: { ThemeColor?: Item[] } } }
  const list = root.ThemeColorTable?.colors?.ThemeColor
  if (!list) throw new Error('This is not a theme file')
  const theme = Object.fromEntries(Object.entries(first).map(([k, v]) => [k, readColor(v)!])) as Record<ThemeColor, Rgb>
  for (const { strVariableName: name, clrColor } of list) if (name !== undefined && Object.hasOwn(first, name)) theme[name as ThemeColor] = readColor(clrColor?.['@Web'] ?? '') ?? [0, 0, 0]
  return theme
}

/** TP ThemeManager.cs IsDarkTheme */
export const isDark = (t: Theme): boolean => brightness(t.BGColor) < 128

const BLACK: Rgb = [0, 0, 0], WHITE: Rgb = [255, 255, 255]
const best = (back: Rgb): Rgb => (contrast(WHITE, back) >= contrast(BLACK, back) ? WHITE : BLACK)
const clear = (c: Rgb, alpha: number) => `rgba(${c.join(',')},${alpha})`

/** What is pressed or chosen, on a ground: the buttons' color and the banners'. */
function accents(t: Theme, back: Rgb, ink: Rgb): Record<string, string> {
  const cy = readable(t.ButBG, back, ink)
  // the banner's; the accent's own tint where the theme has none that stands out
  const sel = contrast(t.BannerColor1, back) >= 1.25 ? t.BannerColor1 : blend(back, t.ButBG, 0.35), on = best(sel)
  const onSel = (c: Rgb) => hex(readable(c, sel, on))
  return {
    '--cy': hex(cy), '--on-cy': hex(contrast(t.ButtonTextColor, cy) >= 4.5 ? t.ButtonTextColor : best(cy)), '--knob-on': hex(best(cy)),
    '--bar': hex(readable(t.HorizontalPBValueColor, back, ink, 3)),
    '--sel': hex(sel), '--on-sel': hex(on), '--sel-t2': hex(blend(sel, on, 0.82)), '--sel-cy': onSel(t.ButBGBot), '--sel-gn': onSel([0x32, 0xD6, 0x5C]), '--sel-yl': onSel([0xFF, 0xD4, 0x26]),
  }
}

/** the light side of a dark theme: this app's own grays, for sunlight (packages/ui/src/theme/tokens.css) */
const LIGHT_CARD: Rgb = [0xF0, 0xF3, 0xF5], LIGHT_INK: Rgb = [0x0B, 0x0E, 0x12]

/** The interface's colors, as CSS variables: a theme as it is, or a dark one's light side. */
export function themeTokens(t: Theme, light = false): Record<string, string> {
  const dark = isDark(t)
  if (light && dark) return accents(t, LIGHT_CARD, LIGHT_INK)
  const page = t.BGColor, ink = t.TextColor
  // what tells one from the next must be there, whatever the file says
  const apart = (c: Rgb, from: Rgb, otherwise: Rgb) => (Math.abs(brightness(c) - brightness(from)) >= 4 ? c : otherwise)
  const ground = apart(t.BSVButtonAreaBGColor, page, blend(page, BLACK, dark ? 0.45 : 0.1))
  const button = apart(t.ControlBGColor, page, blend(page, ink, 0.1))
  // TP Look.cs: Surface
  const card = blend(page, button, 0.5), high = blend(t.BGColorTextBox, ink, 0.12)
  const quiet = (amount: number) => hex(readable(blend(page, ink, amount), card, ink))
  return {
    '--k': hex(ground), '--p1': hex(page), '--p2': hex(card), '--p3': hex(button), '--p4': hex(apart(high, button, blend(button, ink, 0.12))),
    // Look.Line, Dim and Off
    '--sep': hex(blend(page, ink, 0.1)), '--t1': hex(ink), '--t2': quiet(0.72), '--t3': quiet(0.55), '--dis': hex(blend(page, ink, 0.38)),
    '--nav': hex(readable(t.UnselectedTextColour, ground, ink)), '--chart': hex(t.ZedGraphChartFill),
    '--float': hex(blend(page, card, 0.5)), '--raised': hex(blend(card, button, 0.5)),
    ...(dark
      ? { '--glass-dark': clear(ground, 0.4), '--glass-deep': clear(ground, 0.5) }
      : { '--glass': clear(page, 0.48), '--glass-deep': clear(page, 0.55) }),
    ...accents(t, card, ink),
  }
}

export interface HudColors { text: string; target: string; sky: readonly [string, string]; ground: readonly [string, string] }
/** The HUD's, the same in light: it is an instrument. TP ThemeColorTable.SetTheme */
export const hudColors = (t: Theme): HudColors => ({
  text: hex(t.HudText), target: hex(t.ButBG), sky: [hex(t.HudSkyTop), hex(t.HudSkyBot)], ground: [hex(t.HudGroundTop), hex(t.HudGroundBot)],
})
