/** The themes there are: TP's that come with the app, and the files in the data folder, which Titan Planner's own are in too. TP ThemeManager.cs GetThemesList, LoadTheme */
import { DEFAULT_THEME, isThemeFile, parseTheme, themeName, type Theme } from '@tpn/core/theme/index.ts'
import { create } from 'zustand'
import { confirm, showError } from '../components/dialogs.tsx'
import { applyTheme, windowColors, type Mode } from '../theme/theme.ts'
import { desktop } from './clients.ts'
import { onSettings, readSetting, writeSetting } from './settings.ts'

/** TP's key: the file's name */
export const themeKey = 'theme'
/** dark, light or the system's */
export const modeKey = 'ui_theme'
interface Entry { file: string; text: string }
const bundled: Entry[] = Object.entries(import.meta.glob<string>('../../../core/data/themes/*.mpsystheme', { eager: true, query: '?raw', import: 'default' }))
  .map(([path, text]) => ({ file: path.split('/').pop()!, text })).sort((a, b) => Number(b.file === DEFAULT_THEME) - Number(a.file === DEFAULT_THEME) || a.file.localeCompare(b.file))
export const useThemes = create<{ list: Entry[] }>(() => ({ list: bundled }))

// TP's setting can be "titandynamics.mpsystheme"
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const find = (file: string) => useThemes.getState().list.find((t) => same(t.file, file))
/** TP Program.cs: a custom.mpsystheme that comes with a build is the one until another is chosen */
const standard = () => (find('custom.mpsystheme') ?? find(DEFAULT_THEME)!).file
/** The chosen one's file; the standard one's where that is gone. */
export const chosenTheme = (setting: string): string => find(setting)?.file ?? standard()
export const themeOptions = (list: readonly Entry[]) => list.map(({ file }) => ({ value: file, label: themeName(file) }))

let read: { text: string; theme: Theme } | undefined
function follow(main: boolean): void {
  const { text } = find(chosenTheme(readSetting(themeKey, '')))!
  try {
    if (read?.text !== text) read = { text, theme: parseTheme(text) }
  } catch (e) {
    console.error('The theme could not be read', e)
    if (!read) return
  }
  applyTheme(read.theme, readSetting(modeKey, 'dark') as Mode)
  // for the next start's empty window, and Windows' buttons on it
  if (main && readSetting('ui_colors', '') !== windowColors()) writeSetting('ui_colors', windowColors())
}
async function readList(): Promise<void> {
  const own = await desktop.call('themes.list', {})
  useThemes.setState({ list: [...bundled.filter((b) => !own.some((o) => same(o.file, b.file))), ...own] })
}
export async function startThemes(main: boolean): Promise<void> {
  await readList().catch((e: unknown) => { console.error('The themes could not be read', e) })
  follow(main)
  onSettings(() => { follow(main) })
}

/** Takes a theme file in, and shows it. */
async function add(file: string, text: string): Promise<void> {
  if (!isThemeFile(file)) throw new Error('Choose a .mpsystheme or .mpusertheme file')
  parseTheme(text)
  const there = useThemes.getState().list.find((t) => same(t.file, file))
  if (there && there.text !== text && !(await confirm({ title: 'Replace theme?', text: `There is already a theme called ${themeName(file)}.`, action: 'Replace' }))) return
  if (there?.text !== text) await desktop.call('themes.add', { file, text })
  await readList()
  writeSetting(themeKey, file)
}
const tried = (what: Promise<void>): Promise<void> => what.catch((e: unknown) => showError('Could not load the theme', e))
export const loadTheme = (): Promise<void> => tried((async () => {
  const picked = await desktop.call('file.open', { title: 'Load Theme', filters: [{ name: 'Themes', extensions: ['mpsystheme', 'mpusertheme'] }] })
  if (picked) await add(picked.name, picked.text)
})())
export const openTheme = (path: string): Promise<void> => tried(desktop.call('file.read', { path }).then(({ name, data }) => add(name, new TextDecoder().decode(data))))
