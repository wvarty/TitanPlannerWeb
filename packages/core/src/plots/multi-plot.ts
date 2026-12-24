/** The Multi Plot's graphs as they are remembered, and how they share the window. TP Utilities/MultiPlotGraph.cs, MultiPlotGrid.cs and StatusValues.cs. */
import { fieldInfo, nameAndUnit } from '../state/field-info.ts'
import { unitMultiplier, type DisplayUnits } from '../util/units.ts'

export type Plotted =
  | { status: string; derivative: boolean }
  | { sysid: number; compid: number; msgid: number; field: string; derivative: boolean }

/** Letters and digits, or _: what the saved text can hold without its separators. */
const isName = (s: string) => /^[\p{L}\p{Nd}_]+$/u.test(s)
const whole = (s: string, max: number): number | undefined => (/^\d+$/.test(s) && Number(s) <= max ? Number(s) : undefined)

/** Undefined for text that isn't one. */
export function parsePlot(text: string | null | undefined): Plotted | undefined {
  let t = (text ?? '').trim()
  const derivative = t.endsWith(';d')
  if (derivative) t = t.slice(0, -2)
  if (t.startsWith('status:')) return isName(t.slice(7)) ? { status: t.slice(7), derivative } : undefined
  if (!t.startsWith('mavlink:')) return undefined
  const [a = '', b = '', c = '', field = '', ...more] = t.slice(8).split(':')
  const sysid = whole(a, 0xffffffff), compid = whole(b, 255), msgid = whole(c, 0xffffffff)
  if (more.length || sysid === undefined || compid === undefined || msgid === undefined || !isName(field)) return undefined
  return { sysid, compid, msgid, field, derivative }
}
/** What it graphs: the same for two graphs of the same thing. */
export const plotId = (p: Plotted): string => ('status' in p ? `status:${p.status}` : `mavlink:${p.sysid}:${p.compid}:${p.msgid}:${p.field}`)
export const formatPlot = (p: Plotted): string => plotId(p) + (p.derivative ? ';d' : '')
export const parsePlots = (saved: string | null | undefined): Plotted[] => (saved ?? '').split('|').flatMap((t) => parsePlot(t) ?? [])
export const formatPlots = (list: readonly Plotted[]): string => list.map(formatPlot).join('|')

export interface Size { width: number; height: number }
export interface Cell { left: number; top: number; right: number; bottom: number }
/** the shape each graph is laid out nearest: 5 wide by 3 high */
const ASPECT = 5 / 3

/**
 * The columns that make each graph nearest to 5:3; ties go to fewer empty places, then to fewer columns. An even count
 * is split evenly, so that every row is full. Never more columns than the rows need: 15 go in rows of 5, not of 7, 7 and 1.
 * 0 for none, 1 when there is no space to measure.
 */
export function plotColumns(count: number, area: Size, gap = 0, aspect = ASPECT): number {
  if (count <= 0) return 0
  let best = { columns: 1, score: Infinity, empty: Infinity }
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    if ((count % 2 === 0 && count % columns !== 0) || Math.ceil(count / rows) !== columns) continue
    const width = (area.width - gap * (columns - 1)) / columns, height = (area.height - gap * (rows - 1)) / rows
    if (width <= 0 || height <= 0) continue
    // twice too wide is as bad as twice too tall
    const score = Math.abs(Math.log(width / height / aspect)), empty = rows * columns - count
    if (score < best.score - 1e-9 || (Math.abs(score - best.score) <= 1e-9 && empty < best.empty)) best = { columns, score, empty }
  }
  return best.columns
}
/** .NET's Math.Round, for what isn't negative: a half goes to the even neighbor. */
const roundEven = (x: number) => (x % 1 === 0.5 ? 2 * Math.round(x / 2) : Math.round(x))
/** Where each graph goes: rows of `columns`, the last row's sharing its width. They tile the area to the pixel. */
export function plotCells(count: number, area: Cell, columns: number, gap = 0): Cell[] {
  if (count <= 0 || columns <= 0) return []
  const across = Math.min(columns, count), rows = Math.ceil(count / across)
  // as if each place had a gap after it, the last one's past the end
  const edge = (start: number, length: number, parts: number, n: number) => start + (n >= parts ? length + gap : roundEven((n * (length + gap)) / parts))
  const width = area.right - area.left, height = area.bottom - area.top
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / across), column = i % across
    const inRow = row === rows - 1 ? count - across * (rows - 1) : across
    const left = edge(area.left, width, inRow, column), top = edge(area.top, height, rows, row)
    return { left, top, right: Math.max(left, edge(area.left, width, inRow, column + 1) - gap), bottom: Math.max(top, edge(area.top, height, rows, row + 1) - gap) }
  })
}

/** Whether a Status value is a number, or yes or no (1 and 0). */
export const isPlottable = (name: string): boolean => Object.hasOwn(fieldInfo, name) && ['float', 'int', 'bool'].includes(fieldInfo[name]!.type)
/** By name, whatever the case. */
export const plottable = (): string[] => Object.keys(fieldInfo).filter(isPlottable).sort((a, b) => {
  const x = a.toUpperCase(), y = b.toUpperCase()
  return x < y ? -1 : x > y ? 1 : 0
})
/** In the display's units; NaN, a gap in the line, when there is none. */
export function plotValue(name: string, value: unknown, units: DisplayUnits): number {
  if (typeof value === 'boolean') return value ? 1 : 0
  return typeof value === 'number' ? value * unitMultiplier(units, fieldInfo[name]?.unit ?? '') : NaN
}
/** The brackets at the end: "m" for "Altitude (m)". */
export function unitsOf(text: string | null | undefined): string {
  const t = (text ?? '').trim(), open = t.lastIndexOf('(')
  return t.endsWith(')') && open >= 0 ? t.slice(open + 1, -1).trim() : ''
}
export const plotUnits = (name: string, units: DisplayUnits, customNames?: ReadonlyMap<string, string>): string => unitsOf(nameAndUnit(name, units, customNames))

/** The names Live Data graphs, as TP keeps them in Tuning_Graph_Selected: "roll|customfield0MAV_X|". */
export const MAX_LIVE = 20
export function parseLive(saved: string): { names: string[]; custom: Map<string, string> } {
  const names: string[] = [], custom = new Map<string, string>()
  for (const option of saved.split('|')) {
    if (!option) continue
    const [, field, label] = /^(customfield\d*)(.*)$/.exec(option) ?? [undefined, option, '']
    if (field !== option) custom.set(field!, label!)
    if (!names.includes(field!) && names.length < MAX_LIVE) names.push(field!)
  }
  return { names, custom }
}
export const formatLive = (names: readonly string[], custom: ReadonlyMap<string, string>): string =>
  names.map((n) => `${n}${n.startsWith('customfield') ? custom.get(n) ?? '' : ''}|`).join('')
