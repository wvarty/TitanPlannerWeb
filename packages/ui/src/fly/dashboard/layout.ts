import { formatDouble, tryParseDouble, tryParseInt } from '@tpn/core/mission/dotnet.ts'
import { fieldInfo, nameAndUnit } from '@tpn/core/state/field-info.ts'
import { displayUnits, type DisplayUnits, type DistanceUnit, type SpeedUnit } from '@tpn/core/util/units.ts'

export interface Tile {
  /** a CurrentState field, or "customfield:MAV_NAME" */
  source: string
  /** empty: the field's own name and unit, whatever the units are now */
  label: string
  /** as ColorTranslator.FromHtml reads it: "#FFFF80", "White" */
  color: string
  format: string
  scale: number
  offset: number
  gauge: boolean
  gaugeMin: number
  gaugeMax: number
  colorCoded: boolean
  red: number
  yellow: number
  green: number
  /** this tile's own unit; empty follows the settings. Not in TP, which ignores it. */
  unit: string
  /** the last minute's line behind the number. TP keeps it in its Dashboard_Tiles */
  trend: boolean
}
export interface Dashboard {
  rows: number
  cols: number
  /** row by row; undefined where nothing has been chosen yet */
  tiles: readonly (Tile | undefined)[]
}

/** TP Resources/DefaultQuickViewSettings.csv: field|color|label|scale|format, all but the field optional */
const DEFAULTS = `
battery_voltage|#ffff80,current|#ff8080,watts|#ff8080|||0,battery_usedmah||||0,battery_mahperkm
airspeed|#ff80ff,groundspeed|#408080,verticalspeed|#ffff80,alt|#0080c0|||0,yaw|#8080c0|||0
timeInAirMinSec,distTraveled||||0,DistToHome||||0,wp_dist||||0,rxrssi||||0`
const blank: Tile = {
  source: 'battery_voltage', label: '', color: 'White', format: '0.00', scale: 1, offset: 0, gauge: false, gaugeMin: 0, gaugeMax: 100,
  colorCoded: false, red: 0, yellow: 50, green: 100, unit: '', trend: false,
}
/**
 * TP FlightData.cs colorsForDefaultQuickView: setQuickViewRowsCols gives each new tile one of these at random, and a
 * tile the file gives no color keeps it. Here they are taken in turn instead, so the dashboard does not change colors
 * each time it is reset, and without Blue, which cannot be read on the dark background (decisions F-27).
 */
export const PALETTE = ['Yellow', 'Pink', 'LimeGreen', 'Orange', 'Aqua', 'LightCoral', 'LightSteelBlue', 'DarkKhaki', 'LightYellow', 'Violet',
  'YellowGreen', 'OrangeRed', 'Tomato', 'Teal', 'CornflowerBlue'] as const
/** TP LoadQuickViewDefaultsFromCSV. */
function parseDefaults(csv: string): Dashboard {
  let next = 0
  const lines = csv.split('\n').filter((l) => l.trim() && !l.trimStart().startsWith('#')).map((l) => l.split(','))
  const cols = Math.max(...lines.map((l) => l.length))
  const tiles = lines.flatMap((cells) => Array.from({ length: cols }, (_, i): Tile | undefined => {
    const [field = '', color = '', label = '', scale = '', format = ''] = (cells[i] ?? '').split('|').map((s) => s.trim())
    return field ? { ...blank, source: field, label, color: color || PALETTE[next++ % PALETTE.length]!, scale: tryParseDouble(scale) ?? 1, format: format || blank.format } : undefined
  }))
  return { rows: lines.length, cols, tiles }
}
const first = parseDefaults(DEFAULTS)
/** With what TP's DashboardTiles.cs has from the start: a trend for four of them, and RC RSSI a caution under 30 % and a warning under 15 %. */
export const defaults: Dashboard = {
  ...first,
  tiles: first.tiles.map((t) => t && {
    ...t, trend: ['alt', 'groundspeed', 'airspeed', 'battery_voltage'].includes(t.source), ...(t.source === 'rxrssi' && { colorCoded: true, red: 0, yellow: 15, green: 30 }),
  }),
}

/** More than this in one direction cannot be read; TP takes any number. */
export const MOST = 20
const size = (text: string | undefined, otherwise: number) => Math.min(MOST, Math.max(1, tryParseInt(text) ?? otherwise))
const CUSTOM = 'customfield:'
type Settings = Readonly<Record<string, string>>

/** TP saves the label it made itself as text, "Altitude (m)", and would show that with feet chosen. One such is no label of the user's. */
const everyUnit: readonly DisplayUnits[] = (['Meters', 'Feet'] satisfies DistanceUnit[]).flatMap((d) =>
  (['meters_per_second', 'fps', 'kph', 'mph', 'knots'] satisfies SpeedUnit[]).map((speedunits) => displayUnits({ distunits: d, altunits: d, speedunits })))
const isOwnLabel = (field: string, label: string) => everyUnit.some((u) => nameAndUnit(field, u) === label)

function parseTile(text: string): { row: number; col: number; tile: Tile } | undefined {
  const p = text.split('|')
  if (p.length < 11) return undefined
  const row = tryParseInt(p[0]), col = tryParseInt(p[1])
  if (row === undefined || col === undefined) return undefined
  const num = (i: number, otherwise: number) => tryParseDouble(p[i]) ?? otherwise
  const coded = p.length >= 15
  const known = Object.hasOwn(fieldInfo, p[2]!) || p[2]!.startsWith(CUSTOM)
  const source = known ? p[2]! : blank.source
  const label = p[3]!
  return {
    row, col,
    tile: {
      source,
      // TP names a field it does not know, or none, after the voltage it shows instead
      label: !known || isOwnLabel(source, label) ? '' : label,
      color: p[4] || blank.color, format: p[5] || blank.format, scale: num(6, 1), offset: num(7, 0),
      gauge: p[8] === '1', gaugeMin: num(9, 0), gaugeMax: num(10, 100),
      colorCoded: coded && p[11] === '1', red: coded ? num(12, 0) : 0, yellow: coded ? num(13, 0) : 50, green: coded ? num(14, 0) : 100,
      unit: p[15] ?? '', trend: p[16] === '1',
    },
  }
}
const itemsOf = (s: Settings) => Object.keys(s).filter((k) => /^dashboardItem\d+$/.test(k))

/** The layout the settings hold, TP's first one when they hold none. TP FlightData.cs LoadDashboardItems. */
export function readDashboard(s: Settings): Dashboard {
  if (s['dashboardItem0'] === undefined) return defaults
  const rows = size(s['dashboardRows'], 3), cols = size(s['dashboardCols'], 5)
  const tiles: (Tile | undefined)[] = Array.from({ length: rows * cols })
  for (const key of itemsOf(s)) {
    const item = parseTile(s[key]!)
    if (item && item.row >= 0 && item.row < rows && item.col >= 0 && item.col < cols) tiles[item.row * cols + item.col] = item.tile
  }
  return { rows, cols, tiles }
}

/** What to write, null for a key to remove, and only what differs. TP SaveQuickViewArrangement. */
export function writeDashboard(d: Dashboard, before: Settings, u: DisplayUnits): Record<string, string | null> {
  const next: Record<string, string> = { dashboardRows: String(d.rows), dashboardCols: String(d.cols) }
  let index = 0
  for (const [at, t] of d.tiles.entries()) {
    if (!t) continue
    const flag = (b: boolean) => (b ? '1' : '0')
    const name = t.source.startsWith(CUSTOM) ? t.source.slice(CUSTOM.length) : nameAndUnit(t.source, u)
    const parts = [
      String(Math.floor(at / d.cols)), String(at % d.cols), t.source, t.label || name, t.color, t.format, formatDouble(t.scale), formatDouble(t.offset),
      flag(t.gauge), formatDouble(t.gaugeMin), formatDouble(t.gaugeMax), flag(t.colorCoded), formatDouble(t.red), formatDouble(t.yellow), formatDouble(t.green),
      ...(t.unit || t.trend ? [t.unit] : []), ...(t.trend ? ['1'] : []),
    ]
    // a bar in a label would move every part after it
    next[`dashboardItem${index++}`] = parts.map((p) => p.replaceAll('|', '/')).join('|')
  }
  const changed: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(next)) if (before[k] !== v) changed[k] = v
  for (const k of itemsOf(before)) if (!(k in next)) changed[k] = null
  return changed
}

/** Other numbers of rows and columns. A tile stays in its row and column, and goes if there is no such place any more. */
export function resize(d: Dashboard, cols: number, rows: number): Dashboard {
  const tiles = Array.from({ length: rows * cols }, (_, i) => {
    const row = Math.floor(i / cols), col = i % cols
    return row < d.rows && col < d.cols ? d.tiles[row * d.cols + col] : undefined
  })
  return { rows, cols, tiles }
}
export function setTile(d: Dashboard, at: number, tile: Tile): Dashboard {
  return { ...d, tiles: d.tiles.map((t, i) => (i === at ? tile : t)) }
}
/** The two change places. TP SwapQuickViews. */
export function swap(d: Dashboard, a: number, b: number): Dashboard {
  return { ...d, tiles: d.tiles.map((t, i) => (i === a ? d.tiles[b] : i === b ? d.tiles[a] : t)) }
}
/** The place beside one, or undefined at the edge. TP MoveQuickView. */
export function beside(d: Dashboard, at: number, dCol: number, dRow: number): number | undefined {
  const col = (at % d.cols) + dCol, row = Math.floor(at / d.cols) + dRow
  return col < 0 || col >= d.cols || row < 0 || row >= d.rows ? undefined : row * d.cols + col
}
/** What TP starts with in that row and column; the voltage in white outside its layout. TP ResetQuickViewToDefault. */
export function defaultTile(d: Dashboard, at: number): Tile {
  const col = at % d.cols, row = Math.floor(at / d.cols)
  return (col < defaults.cols ? defaults.tiles[row * defaults.cols + col] : undefined) ?? blank
}

/** The field a tile reads. A custom field is kept by its name, since which of the 20 it has changes. */
export function fieldOf(source: string, customNames: ReadonlyMap<string, string>): string | undefined {
  if (!source.startsWith(CUSTOM)) return source
  const name = source.slice(CUSTOM.length)
  for (const [field, n] of customNames) if (n === name) return field
  return undefined
}
export const sourceOf = (field: string, customNames: ReadonlyMap<string, string>): string => {
  const name = customNames.get(field)
  return name === undefined ? field : CUSTOM + name
}
/** A tile's caption and its unit apart, for the unit to be a drop-down. One with a label of its own has only that. */
export function caption(t: Tile, customNames: ReadonlyMap<string, string>): { text: string; own: boolean } {
  if (t.label) return { text: t.label, own: true }
  if (t.source.startsWith(CUSTOM)) return { text: t.source.slice(CUSTOM.length), own: true }
  const name = customNames.get(t.source)
  return name === undefined ? { text: fieldInfo[t.source]?.text ?? t.source, own: false } : { text: name, own: true }
}
/** Whether the tile shows the field as it is, so that its unit is known. */
export const isPlain = (t: Tile): boolean => t.scale === 1 && t.offset === 0

export type Level = 'red' | 'yellow' | 'green'
/** The color of the highest threshold the value has reached; of the lowest one below them all. TP GetEffectiveColor. */
export function levelOf(t: Tile, value: number): Level {
  const steps = ([['red', t.red], ['yellow', t.yellow], ['green', t.green]] as [Level, number][]).sort((a, b) => a[1] - b[1])
  return steps.findLast(([, at]) => value >= at)?.[0] ?? steps[0]![0]
}
/** Whether a gauge blinks, and how much of its arc is filled: 0 to 1. TP DrawGauge. */
export function gaugeOf(t: Tile, value: number): { out: boolean; share: number } {
  const range = t.gaugeMax - t.gaugeMin
  const share = range > 0 ? (Math.max(t.gaugeMin, Math.min(t.gaugeMax, value)) - t.gaugeMin) / range : 0
  return { out: value < t.gaugeMin || value > t.gaugeMax, share: Number.isFinite(share) ? share : 0 }
}
/** How many columns fit: five become four in the narrower left side of a small window. Wider panels keep what was asked for. */
export const columnsIn = (width: number, cols: number): number => (width > 0 && width < 560 ? Math.min(cols, Math.max(1, Math.floor(width / 100))) : cols)
