/** The dashboard's tiles: the ones it starts with, as they are kept, and those of the dashboard before them. TP Utilities/DashboardTiles.cs. */
import { tryParseDouble, tryParseInt } from '../mission/dotnet.ts'
import { blend, contrast, readColor, type Rgb } from '../theme/color.ts'
import { unitsOf, type PlannerUnits } from './units.ts'
import { bare, baseOfShown, decimalsIn, hasUnits, isMeasure, unitFor, valueOf } from './values.ts'

/** Which way past its levels a value is a caution and then a warning. */
export type AlertWhen = 'Never' | 'Below' | 'Above'
export type TileLevel = 'normal' | 'caution' | 'warning'
/** Levels and the bar's ends are in the value's base unit. */
export interface DashboardTile {
  value: string
  /** empty: its value's */
  label: string
  /** by its key; empty: the planner's, or its value's own */
  unit: string
  /** -1: its unit's */
  decimals: number
  /** as HTML has it; empty: the text's */
  color: string
  bar: boolean
  barFrom: number
  barTo: number
  /** the bar's range as an arc round the number instead. Not in TP's file, where it is left out unless it is on */
  gauge: boolean
  /** a line of the last minute's readings behind its number */
  trend: boolean
  alert: AlertWhen
  /** NaN for none */
  caution: number
  warning: number
}
const blank: DashboardTile = { value: '', label: '', unit: '', decimals: -1, color: '', bar: false, barFrom: 0, barTo: 100, gauge: false, trend: false, alert: 'Never', caution: 0, warning: 0 }
export const tileOf = (value: string, more: Partial<DashboardTile> = {}): DashboardTile => ({ ...blank, value, ...more })

/** How a reading in the base unit stands against the levels. */
export function levelOf(t: DashboardTile, value: number): TileLevel {
  if (t.alert === 'Never') return 'normal'
  const past = (level: number) => (t.alert === 'Below' ? value < level : value > level)
  return past(t.warning) ? 'warning' : past(t.caution) ? 'caution' : 'normal'
}
/** How far along its bar a reading in the base unit is, from 0 to 1. */
export const barPart = (t: DashboardTile, value: number): number => (Number.isNaN(value) || t.barTo === t.barFrom ? 0 : Math.max(0, Math.min(1, (value - t.barFrom) / (t.barTo - t.barFrom))))

/** The setting they are kept in. */
export const SETTING = 'Dashboard_Tiles'
/** The colors the dashboard before gave its tiles, one of which a tile added takes. */
export const COLORS = ['Blue', 'Yellow', 'Pink', 'LimeGreen', 'Orange', 'Aqua', 'LightCoral', 'LightSteelBlue', 'DarkKhaki', 'LightYellow', 'Violet', 'YellowGreen',
  'OrangeRed', 'Tomato', 'Teal', 'CornflowerBlue'] as const
/** What it starts with: how the vehicle flies, where it is going, and its battery. */
export const defaults: readonly DashboardTile[] = [
  tileOf('alt', { color: '#0080C0', trend: true }), tileOf('groundspeed', { color: '#408080', trend: true }), tileOf('airspeed', { color: '#FF80FF', trend: true }),
  tileOf('verticalspeed', { color: '#FFFF80', bar: true, barFrom: -10, barTo: 10 }), tileOf('yaw', { color: '#8080C0' }), tileOf('timeInAir', { color: 'LightSteelBlue' }),
  tileOf('DistToHome', { color: 'LimeGreen' }), tileOf('wp_dist', { color: 'Orange' }), tileOf('distTraveled', { color: 'YellowGreen' }),
  // of the radio's own report, by the maintainer, where TP has the receiver's rxrssi. Its levels are near the weakest that TitanLRS hears at 200 Hz, -111 dBm
  tileOf('mlrs_rssi_down1', { label: 'Downlink RSSI', color: 'Aqua', bar: true, barFrom: -110, barTo: -40, alert: 'Below', caution: -95, warning: -105 }), tileOf('battery_voltage', { color: '#FFFF80', trend: true }),
  tileOf('current', { color: '#FF8080' }), tileOf('watts', { color: '#FF8080' }), tileOf('battery_usedmah', { color: 'Violet' }), tileOf('battery_whperkm', { color: 'CornflowerBlue' }),
]
/** What Reset gives: the ones it starts with, in the colors a theme has for that, by their values, `default` for the rest. From then on they are the person's. */
export const resetTiles = (colors: Readonly<Record<string, string>>): DashboardTile[] => defaults.map((t) => ({ ...t, color: colors[t.value] ?? colors['default'] ?? t.color }))
/** For a tile added: the value's color in the tiles it starts with, else the one of COLORS the fewest tiles have. */
export function colorFor(value: string, tiles: readonly DashboardTile[]): string {
  const own = defaults.find((t) => t.value === value)
  if (own) return own.color
  const used = tiles.map((t) => String(readColor(t.color)))
  const count = (c: string) => used.filter((u) => u === String(readColor(c))).length
  return COLORS.reduce<string>((best, c) => (count(c) < count(best) ? c : best), COLORS[0])
}
/** As near as it can be that reads on a background: toward black or white, whichever that is further from, until it stands out 3:1, as for large text. */
export function readableOn(color: Rgb, back: Rgb, least = 3): Rgb {
  if (contrast(color, back) >= least) return color
  const white: Rgb = [255, 255, 255], black: Rgb = [0, 0, 0], toward = contrast(white, back) >= contrast(black, back) ? white : black
  for (let step = 1; step < 40; step++) {
    const nearer = blend(color, toward, step / 40)
    if (contrast(nearer, back) >= least) return nearer
  }
  return toward
}

/** As Newtonsoft writes TP's class. */
const names = { value: 'Value', label: 'Label', unit: 'Unit', decimals: 'Decimals', color: 'Color', bar: 'Bar', barFrom: 'BarFrom', barTo: 'BarTo', gauge: 'Gauge', trend: 'Trend', alert: 'Alert', caution: 'Caution', warning: 'Warning' } as const
type Key = keyof typeof names
export const writeTiles = (tiles: readonly DashboardTile[]): string =>
  JSON.stringify(tiles.map((t) => Object.fromEntries((Object.keys(names) as Key[]).filter((k) => k !== 'gauge' || t.gauge).map((k) => [names[k], typeof t[k] === 'number' && !Number.isFinite(t[k]) ? String(t[k]) : t[k]]))))
const alerts: readonly AlertWhen[] = ['Never', 'Below', 'Above']
/** The tiles as kept; undefined where there are none kept, or they can't be read. */
export function readTiles(text: string | undefined): DashboardTile[] | undefined {
  let list: unknown
  try {
    list = JSON.parse(text ?? '')
  } catch {
    return undefined
  }
  if (!Array.isArray(list)) return undefined
  return list.flatMap((one: unknown): DashboardTile[] => {
    if (typeof one !== 'object' || one === null) return []
    const kept = new Map(Object.entries(one).map(([k, v]) => [k.toLowerCase(), v as unknown]))
    const get = (k: Key) => kept.get(k.toLowerCase())
    const words = (k: 'value' | 'label' | 'unit' | 'color') => { const v = get(k); return typeof v === 'string' ? v : blank[k] }
    const number = (k: 'decimals' | 'barFrom' | 'barTo' | 'caution' | 'warning') => { const v = get(k); return typeof v === 'number' ? v : typeof v === 'string' && v ? Number(v) : blank[k] }
    const flag = (k: 'bar' | 'gauge' | 'trend') => get(k) === true
    const alert = get('alert')
    const value = words('value')
    return value ? [{
      value, label: words('label'), unit: words('unit'), decimals: number('decimals'), color: words('color'), bar: flag('bar'), barFrom: number('barFrom'), barTo: number('barTo'), gauge: flag('gauge'), trend: flag('trend'),
      alert: alerts.find((a, i) => (typeof alert === 'string' ? a.toLowerCase() === alert.toLowerCase() : i === alert)) ?? 'Never', caution: number('caution'), warning: number('warning'),
    }] : []
  })
}
/** The tiles kept, else those of the dashboard before, else the ones it starts with. */
export function loadTiles(settings: Readonly<Record<string, string>>, planner: PlannerUnits): readonly DashboardTile[] {
  const old = Object.keys(settings).filter((k) => /^dashboardItem\d+$/.test(k)).sort((a, b) => Number(a.slice(13)) - Number(b.slice(13))).map((k) => settings[k]!)
  return readTiles(settings[SETTING]) ?? fromOld(old, planner) ?? defaults
}

/** A tile in place of another, more or fewer of them, and one moved to another place, those between moving up one. */
export const replaceTile = (tiles: readonly DashboardTile[], at: number, tile: DashboardTile): DashboardTile[] => tiles.with(at, tile)
export const insertTile = (tiles: readonly DashboardTile[], at: number, tile: DashboardTile): DashboardTile[] => tiles.toSpliced(Math.max(0, Math.min(tiles.length, at)), 0, tile)
export const removeTile = (tiles: readonly DashboardTile[], at: number): DashboardTile[] => tiles.toSpliced(at, 1)
export function moveTile<T>(tiles: readonly T[], from: number, to: number): T[] {
  return from === to || tiles[from] === undefined ? [...tiles] : tiles.toSpliced(from, 1).toSpliced(to, 0, tiles[from])
}

/** the dashboard before's own tiles, in their rows; one left as it was is given the new ones */
const oldDefaults = ['battery_voltage', 'current', 'watts', 'battery_usedmah', 'battery_mahperkm', 'airspeed', 'groundspeed', 'verticalspeed', 'alt', 'yaw',
  'timeInAirMinSec', 'distTraveled', 'DistToHome', 'wp_dist', 'rxrssi']
/** row|col|value|label|color|format|scale|offset|gauge|from|to and, later, |colored|red|yellow|green, its levels in the units it showed; this planner's own after them: |unit|trend */
interface Old {
  row: number; column: number; value: string; label: string; color: string; format: string; scale: number; offset: number
  gauge: boolean; gaugeFrom: number; gaugeTo: number; colored: boolean; red: number; yellow: number; green: number; unit: string; trend: boolean
}
/** the units' names that this planner's dashboard had before, as TP's keys */
const oldUnits: Readonly<Record<string, string>> = { fps: 'ft/s', kph: 'km/h', kts: 'kn', nm: 'nmi', fpm: 'ft/min', ms: 'm/s' }

function parseOld(item: string): Old | undefined {
  const p = item.split('|').map((s) => s.trim()), row = tryParseInt(p[0]), column = tryParseInt(p[1])
  if (p.length < 11 || row === undefined || column === undefined || !p[2]) return undefined
  const number = (i: number, otherwise: number) => tryParseDouble(p[i]) ?? otherwise
  const full = p.length >= 15
  return {
    row, column, value: p[2], label: p[3]!, color: p[4]!, format: p[5]!, scale: number(6, 1) || 1, offset: number(7, 0), gauge: p[8] === '1', gaugeFrom: number(9, 0), gaugeTo: number(10, 100),
    colored: full && p[11] === '1', red: full ? number(12, 0) : 0, yellow: full ? number(13, 50) : 50, green: full ? number(14, 100) : 100, unit: p[15] ?? '', trend: p[16] === '1',
  }
}
/** The label it was given at first: its value's own, with whatever units it had then. */
function isOwnLabel(o: Old): boolean {
  const value = valueOf(o.value)
  return !o.label || o.label === o.value || (value !== undefined && bare(o.label).toLowerCase() === bare(value.ownText).toLowerCase())
}
/** None for white, which every one had unless given another. */
function colorOf(o: Old): string {
  const color = readColor(o.color)
  return !color || color.every((v) => v === 255) ? '' : o.color
}
/** The RC RSSI of this planner's dashboard before, which warned from the start. */
const isOldRssi = (o: Old) => o.value === 'rxrssi' && o.red === 0 && o.yellow === 15 && o.green === 30

/**
 * The tiles of the dashboard before, in its rows, each as it showed: its scale as a unit, its gauge, its three colors as levels. One left as it started
 * is given the new tiles, in the colors it had them. Undefined for none.
 */
export function fromOld(items: readonly string[], planner: PlannerUnits): DashboardTile[] | undefined {
  const old = items.flatMap((i) => parseOld(i) ?? []).sort((a, b) => a.row - b.row || a.column - b.column)
  if (old.length === 0) return undefined
  const plain = (o: Old) => o.scale === 1 && o.offset === 0 && !o.gauge && (!o.colored || isOldRssi(o)) && !o.unit
  if (old.map((o) => o.value).join() === oldDefaults.join() && old.every((o) => plain(o) && isOwnLabel(o))) {
    return defaults.map((t) => { const was = old.find((o) => o.value === t.value); return was ? { ...t, color: colorOf(was) } : t })
  }
  const own = old.flatMap((o) => convert(o, planner) ?? [])
  return own.length > 0 ? own : undefined
}
function convert(o: Old, planner: PlannerUnits): DashboardTile | undefined {
  const value = valueOf(o.value)
  if (!value) return undefined
  const tile = tileOf(o.value, { label: isOwnLabel(o) ? '' : o.label, color: colorOf(o), trend: o.trend && isMeasure(value) })
  // what it showed, in the value's base unit
  const base = (shown: number) => baseOfShown(value, (shown - o.offset) / o.scale, planner)
  const own = oldUnits[o.unit] ?? o.unit
  if (own && unitsOf(value.quantity).some((u) => u.key === own)) tile.unit = own
  else if (hasUnits(value) && (o.scale !== 1 || o.offset !== 0)) {
    // a unit it was scaled to
    const perBase = o.scale / baseOfShown(value, 1, planner)
    const unit = unitsOf(value.quantity).find((u) => Math.abs(u.perBase - perBase) <= Math.abs(perBase) * 1e-3 && Math.abs(u.offset - o.offset) < 1e-6)
    if (unit && unit.key !== unitFor(value, '', planner)?.key) tile.unit = unit.key
  }
  // its decimals, where they were chosen: every one had two, which few have now
  if (o.format && o.format !== '0.00' && !o.format.includes(':') && isMeasure(value)) {
    const point = o.format.indexOf('.')
    tile.decimals = point < 0 ? 0 : [...o.format.slice(point + 1)].filter((c) => c === '0' || c === '#').length
    if (tile.decimals === decimalsIn(value, unitFor(value, tile.unit, planner))) tile.decimals = -1
  }
  if (o.gauge && isMeasure(value)) Object.assign(tile, { gauge: true, barFrom: base(o.gaugeFrom), barTo: base(o.gaugeTo) })
  // red below yellow below green, or the other way, each from its level up
  if (o.colored && isMeasure(value)) {
    if (o.red <= o.yellow && o.yellow <= o.green) Object.assign(tile, { alert: 'Below', warning: base(o.yellow), caution: base(o.green) })
    else if (o.red >= o.yellow && o.yellow >= o.green) Object.assign(tile, { alert: 'Above', warning: base(o.red), caution: base(o.yellow) })
  }
  return tile
}
