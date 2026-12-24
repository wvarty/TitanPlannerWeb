/** The onboard OSD's screens and their items, from the names of the vehicle's parameters. TP ExtLibs/OSDConfigurator. */

/** Something shown on a screen: the names of its parameters. */
export interface OsdItem {
  readonly name: string
  readonly enabled: string
  readonly x: string
  readonly y: string
  /** all of it: whether it is shown, where, and then the rest */
  readonly options: readonly string[]
}
export interface OsdScreen {
  readonly number: number
  /** "Screen 1" */
  readonly name: string
  /** what is the screen's and no item's */
  readonly options: readonly string[]
  readonly items: readonly OsdItem[]
}
export interface OsdConfig {
  readonly options: readonly string[]
  readonly screens: readonly OsdScreen[]
}
type ValueOf = (name: string) => number | undefined

/** OSD1_BAT_VOLT_EN: the item BAT_VOLT and _EN. TP SplitIntoThree. */
function split(name: string): [item: string, suffix: string] | undefined {
  const parts = name.split('_')
  return parts.length < 3 ? undefined : [parts.slice(1, -1).join('_'), parts.at(-1)!]
}
/** An item has all of _EN, _X and _Y; what else is named after it goes with it, and the rest is the screen's. TP ConfigFactory.cs. */
function makeScreen(number: number, all: readonly string[]): OsdScreen | undefined {
  const own = all.filter((n) => n.startsWith(`OSD${number}_`))
  if (own.length === 0) return undefined
  const items = new Map<string, Map<string, string>>()
  for (const n of own) {
    const [item, suffix] = split(n) ?? []
    if (item === undefined || suffix === undefined) continue
    const of = items.get(item) ?? new Map<string, string>()
    items.set(item, of.set(suffix, n))
  }
  const whole = [...items].filter(([, of]) => ['EN', 'X', 'Y'].every((s) => of.has(s)))
  const taken = new Set(whole.flatMap(([, of]) => [...of.values()]))
  return {
    number, name: `Screen ${number}`, options: own.filter((n) => !taken.has(n)),
    items: whole.map(([name, of]) => {
      const [enabled, x, y] = [of.get('EN')!, of.get('X')!, of.get('Y')!]
      return { name, enabled, x, y, options: [enabled, x, y, ...[...of.values()].filter((n) => n !== enabled && n !== x && n !== y)] }
    }).sort((a, b) => (a.name < b.name ? -1 : 1)),
  }
}
export function osdConfig(names: Iterable<string>): OsdConfig {
  const all = [...names].filter((n) => n.startsWith('OSD'))
  return { options: all.filter((n) => n.startsWith('OSD_')), screens: [1, 2, 3, 4, 5, 6].flatMap((i) => makeScreen(i, all) ?? []) }
}

/** A vehicle lists a screen's items while it is in use, and otherwise one or two of them. TP OsdScreenView.cs. */
export const screenInUse = (s: OsdScreen, value: ValueOf): boolean =>
  s.items.length > 4 || s.options.some((n) => n.endsWith('_ENABLE') && (value(n) ?? 0) > 0)
/** What a digital link draws is finer than analog video. */
export const isDigital = (s: OsdScreen, value: ValueOf): boolean => s.options.some((n) => n.endsWith('_TXT_RES') && (value(n) ?? 0) > 0)

/** One screen's layout put on another: each item's settings on the item of that name. TP OSDScreen.CopyTo. */
export function pasteLayout(from: OsdScreen, to: OsdScreen, value: ValueOf): [name: string, value: number][] {
  if (from.number === to.number) return []
  const have = new Set(to.items.flatMap((i) => i.options))
  return from.items.flatMap((i) => i.options.flatMap((n): [string, number][] => {
    const target = `OSD${to.number}${n.slice(4)}`, v = value(n)
    return have.has(target) && v !== undefined ? [[target, v]] : []
  }))
}

export interface Grid { readonly columns: number; readonly rows: number }
export const ANALOG: Grid = { columns: 30, rows: 16 }
export const DIGITAL: Grid = { columns: 60, rows: 22 }
/** The text resolutions by their values, where the documentation doesn't list them. TP OsdScreenView.cs Resolutions */
const RESOLUTIONS: Readonly<Record<number, Grid>> = { 0: ANALOG, 1: { columns: 50, rows: 18 }, 2: DIGITAL, 3: { columns: 53, rows: 20 } }
/**
 * The screen's own resolution, as its setting chooses it: 30 by 16 for analog video, finer for a digital link. `choices`: what
 * the setting's values are called, "50x18", where that is documented. TP OsdScreenView.cs Grid.
 */
export function screenGrid(s: OsdScreen, value: ValueOf, choices: readonly { value: number; name: string }[] = []): Grid {
  const setting = s.options.find((n) => n.endsWith('_TXT_RES'))
  if (!setting) return ANALOG
  const now = Math.trunc(value(setting) ?? 0)
  const size = /(\d+)\s*[xX\u00D7]\s*(\d+)/.exec(choices.find((c) => c.value === now)?.name ?? '')
  return size ? { columns: Number(size[1]), rows: Number(size[2]) } : RESOLUTIONS[now] ?? ANALOG
}
/** The lines drawn on them: what NTSC leaves of PAL's rows, and DJI's smaller screen. */
export const NTSC_ROWS = 13
export const DJI: Grid = { columns: 50, rows: 18 }
/** A place on the screen, also for one dragged past its edge. TP Visualizer.ToOSDLocation. */
export const onScreen = (column: number, row: number, grid: Grid): { x: number; y: number } =>
  ({ x: Math.max(0, Math.min(grid.columns - 1, Math.round(column))), y: Math.max(0, Math.min(grid.rows - 1, Math.round(row))) })

/** The slot of a screen of parameters: OSD5_PARAM1_EN is screen 5's first. */
export function slotOf(item: OsdItem): { screen: number; index: number } | undefined {
  const m = /^OSD([56])_PARAM(\d)_/.exec(item.enabled)
  return m ? { screen: Number(m[1]), index: Number(m[2]) } : undefined
}
