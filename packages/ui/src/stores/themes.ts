/** The themes there are: those that come with the app, and the person's own in the data folder's themes folder. docs/themes.md */
import { readTheme, resolveTheme, type Theme, type ThemeSource } from '@tgcs/core/theme/index.ts'
import { create } from 'zustand'
import { toast } from '../components/toasts.ts'
import { builtin, standard } from '../theme/builtin.ts'
import { autoHideKey, pageTransitionsKey } from '../theme/panels.ts'
import { applyTheme, windowColors, type Mode } from '../theme/theme.ts'
import { desktop } from './clients.ts'
import { onSettings, readSetting, writeSetting } from './settings.ts'

/** the chosen one's id. TP's own key, "theme", has the name of one of its files */
export const themeKey = 'ui_theme_id'
/** dark, light or the system's */
export const modeKey = 'ui_theme'
/** TP's: the HUD's style, by its label. A theme that is chosen writes its own here; none, before any was, is the theme's */
export const hudStyleKey = 'HUD_Style'
/** The HUDs' labels by the ids a theme names them by */
export const hudStyles = { titan: 'Titan', snipes: 'Snipes', recon: 'Recon', legacy: 'Legacy' } as const

export interface Entry { id: string; name: string; /** why it can't be shown */ problem?: string }
/** Reads each, so that one that is wrong says so before it is chosen. */
export function readThemes(own: readonly ThemeSource[]): { list: Entry[]; sources: ReadonlyMap<string, ThemeSource> } {
  const sources = new Map(builtin), list: Entry[] = [], mine: Entry[] = []
  // where each asks to be in the list
  const place = new Map<string, number>()
  for (const s of builtin.values()) {
    const { hidden, name, order } = readTheme(s)
    if (order !== undefined) place.set(s.id, order)
    if (!hidden) list.push({ id: s.id, name })
  }
  // all of them are known before one that extends another is put together
  for (const s of own) if (!builtin.has(s.id)) sources.set(s.id, s)
  for (const s of own) {
    try {
      if (builtin.has(s.id)) throw new Error(`${s.id}: a theme that comes with the app has this name`)
      const { hidden, order } = readTheme(s)
      if (order !== undefined) place.set(s.id, order)
      if (!hidden) mine.push({ id: s.id, name: resolveTheme(s.id, sources).name })
    } catch (e) {
      mine.push({ id: s.id, name: s.id, problem: e instanceof Error ? e.message : String(e) })
    }
  }
  // The standard one, then those that come with the app, then the person's own: each lot by the places its themes ask for, and
  // by name among those that ask for none or for the same
  const at = (e: Entry) => Number(e.id !== standard.id)
  const by = (a: Entry, b: Entry) => ((place.get(a.id) ?? 1e9) - (place.get(b.id) ?? 1e9)) || a.name.localeCompare(b.name)
  return { list: [...list.sort((a, b) => at(a) - at(b) || by(a, b)), ...mine.sort(by)], sources }
}
export const useThemes = create<{ list: Entry[]; sources: ReadonlyMap<string, ThemeSource>; refused: string | undefined }>(() => ({ ...readThemes([]), refused: undefined }))
/** The chosen one, or the standard one where that is gone. */
export const chosenTheme = (setting: string, list: readonly Entry[] = useThemes.getState().list): string => (list.some((t) => t.id === setting) ? setting : standard.id)

/** A theme that is chosen brings its HUD, whether the left panel hides and whether its screens move; what is chosen after that stays until the next theme. */
export function chooseTheme(id: string): void {
  writeSetting(themeKey, id)
  const { list, sources } = useThemes.getState()
  // one that can't be shown leaves the HUD as it is too
  if (!list.find((t) => t.id === id)?.problem) writeSetting(hudStyleKey, hudStyles[resolveTheme(id, sources).hud as keyof typeof hudStyles] ?? null)
  writeSetting(autoHideKey, null)
  writeSetting(pageTransitionsKey, null)
}

let shown: { text: string; theme: Theme } | undefined
let said = ''
/** One that can't be shown leaves the last good one there. */
function complain(why: string): void {
  useThemes.setState({ refused: why })
  if (why !== said) toast({ tone: 'caution', title: 'Theme not applied', text: why })
  said = why
}
function follow(main: boolean): void {
  const { sources, list } = useThemes.getState(), id = chosenTheme(readSetting(themeKey, ''), list), mode = readSetting(modeKey, 'dark') as Mode
  const wrong = list.find((t) => t.id === id)?.problem
  if (wrong) complain(wrong)
  else {
    // the files it is made of, as they were read: again only when one of them changed
    const text = JSON.stringify([id, ...sources.values()])
    if (shown?.text !== text) {
      shown = { text, theme: resolveTheme(id, sources) }
      said = ''
      useThemes.setState({ refused: undefined })
    }
  }
  applyTheme(shown?.theme ?? standard, mode, complain)
  // for the next start's empty window, and Windows' buttons on it
  if (main && readSetting('ui_colors', '') !== windowColors()) writeSetting('ui_colors', windowColors())
}
async function readList(): Promise<void> {
  useThemes.setState(readThemes(await desktop.call('themes.list', {})))
}
export async function startThemes(main: boolean): Promise<void> {
  await readList().catch((e: unknown) => { console.error('The themes could not be read', e) })
  follow(main)
  onSettings(() => { follow(main) })
  desktop.on('themes', () => { readList().then(() => follow(main), console.error) })
}
export const openThemesFolder = (): void => void desktop.call('shell.openDataFolder', { folder: 'themes' })
