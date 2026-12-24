import { themeCss, type MapLook, type Panels, type Side, type Theme, type TileLayout } from '@tpn/core/theme/index.ts'
import { create } from 'zustand'
import { standard } from './builtin.ts'
import { spread } from './motion.ts'
import { useTokens } from './tokens.ts'

/** Which side of a theme shows: "system" follows the OS. */
export type Mode = Side | 'system'
// none where a part of the interface is used without a page, as a test does
const os = typeof window === 'undefined' ? undefined : window.matchMedia('(prefers-color-scheme: dark)')

/** What a theme says besides its tokens. Nothing but its settings page needs to know which one it is. */
export const useLook = create<{ light: boolean; panels: Panels; tile: TileLayout; map: MapLook; hud: string; resetColors: Theme['resetColors'][Side] }>(() => ({ light: false, panels: standard.panels, tile: standard.tile, map: standard.map, hud: standard.hud, resetColors: standard.resetColors.dark }))

let now: { theme: Theme; mode: Mode } = { theme: standard, mode: 'dark' }
let sheets: [CSSStyleSheet, CSSStyleSheet] | undefined
/** The tokens, then the theme's own styles, both over the app's and under what no theme can change (guard.css). */
function put(theme: Theme): void {
  if (!sheets) {
    sheets = [new CSSStyleSheet(), new CSSStyleSheet()]
    document.adoptedStyleSheets.push(...sheets)
  }
  sheets[0].replaceSync(`@layer theme{${themeCss(theme)}}`)
  sheets[1].replaceSync(`@layer theme{${theme.css}\n}`)
}
/** What says that a vehicle is armed, or that something is wrong, and is seen now. */
const guarded = (): Element[] => [...document.querySelectorAll('[data-guard]')].filter(seen)
function seen(e: Element): boolean {
  const r = e.getBoundingClientRect()
  return e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.width >= 8 && r.height >= 8 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
}
function show({ theme, mode }: typeof now): void {
  const root = document.documentElement, light = mode === 'system' ? os?.matches === false : mode === 'light'
  // every color at once: those of the buttons would come after the rest
  root.classList.add('recolor')
  root.dataset['theme'] = light ? 'light' : 'dark'
  put(theme)
  void root.offsetWidth
  root.classList.remove('recolor')
  useTokens.setState({ all: light ? theme.light : theme.dark })
  useLook.setState({ light, panels: theme.panels, tile: theme.tile, map: theme.map, hud: theme.hud, resetColors: theme.resetColors[light ? 'light' : 'dark'] })
}
os?.addEventListener('change', () => { if (now.mode === 'system') show(now) })

let first = true
/** `refused`: it would have hidden what must be seen, and the one before it is back. */
export function applyTheme(theme: Theme, mode: Mode, refused: (why: string) => void = () => undefined): void {
  if (!first && theme === now.theme && mode === now.mode) return
  const before = now
  now = { theme, mode }
  const change = () => {
    const must = guarded()
    show({ theme, mode })
    const gone = must.find((e) => e.isConnected && !seen(e))
    if (!gone || theme === before.theme) return
    now = { theme: before.theme, mode }
    show(now)
    refused(`${theme.id}: it hides “${(gone.getAttribute('aria-label') ?? gone.textContent).trim().slice(0, 40)}”, which has to be seen`)
  }
  // the first one is simply there; one that is changed spreads from where it was
  if (first) change()
  else spread(change)
  first = false
}
/** The window's own ground, and the text on it. */
export const windowColors = (): string => { const { all } = useTokens.getState(); return `${all['surface.window']} ${all['text.primary']}` }
