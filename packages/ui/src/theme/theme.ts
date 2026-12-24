import { hudColors, isDark, parseTheme, themeTokens, type HudColors, type Theme } from '@tpn/core/theme/index.ts'
import { create } from 'zustand'
import { useColors, type Colors } from './colors.ts'
import { spread } from './motion.ts'

/** Which side of a dark theme shows: "system" follows the OS. A theme that is light itself has only that. */
export type Mode = 'dark' | 'light' | 'system'
// none where a part of the interface is used without a page, as a test does
const os = typeof window === 'undefined' ? undefined : window.matchMedia('(prefers-color-scheme: dark)')
const titan = parseTheme(Object.values(import.meta.glob<string>('../../../core/data/themes/TitanDynamics.mpsystheme', { eager: true, query: '?raw', import: 'default' }))[0]!)

interface Look { theme: Theme; mode: Mode }
let now: Look = { theme: titan, mode: 'dark' }
const colorsOf = (tokens: Readonly<Record<string, string>>): Colors => {
  const page = getComputedStyle(document.documentElement), of = (k: string) => tokens[k] ?? page.getPropertyValue(k).trim()
  return { ground: of('--p1'), card: of('--p2'), ink: of('--t1'), accent: of('--cy'), caution: of('--yl'), warning: of('--rd') }
}
/** `light`: what shows; `own`: the theme is light by itself, and there is nothing to switch */
export const useLook = create<{ light: boolean; own: boolean; hud: HudColors }>(() => ({ light: false, own: false, hud: hudColors(titan) }))

const isLight = ({ theme, mode }: Look) => !isDark(theme) || (mode === 'system' ? os?.matches === false : mode === 'light')
let set: string[] = []
function apply(): void {
  const root = document.documentElement, light = isLight(now), tokens = Object.entries(themeTokens(now.theme, light))
  // every color at once: those of the buttons would come after the rest
  root.classList.add('recolor')
  root.dataset['theme'] = light ? 'light' : 'dark'
  for (const k of set) root.style.removeProperty(k)
  for (const [k, v] of tokens) root.style.setProperty(k, v)
  set = tokens.map(([k]) => k)
  void root.offsetWidth
  root.classList.remove('recolor')
  useLook.setState({ light, own: !isDark(now.theme), hud: hudColors(now.theme) })
  useColors.setState(colorsOf(Object.fromEntries(tokens)))
}
os?.addEventListener('change', () => { if (now.mode === 'system') apply() })

let first = true
export function applyTheme(theme: Theme, mode: Mode): void {
  if (!first && theme === now.theme && mode === now.mode) return
  now = { theme, mode }
  // the first one is simply there; one that is changed spreads from where it was
  if (first) apply()
  else spread(apply)
  first = false
}
/** The window's own ground, and the text on it. */
export const windowColors = (): string => ['--k', '--t1'].map((k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim()).join(' ')
