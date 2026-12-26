/** Where the tiles go and how large their texts are, by the room there is. TP Controls/Dashboard.cs. */
import { token } from '../../theme/tokens.ts'
import { plotCells, type Cell } from '@tgcs/core/plots/multi-plot.ts'

/** round all of them, and between them: the theme's */
export interface Room { pad: number; gap: number; /** the most in a row; 0: as many as leave each nearest twice as wide as high */ columns: number }
const ASPECT = 2
/**
 * What rows of unlike length cost, in the same measure as a tile's shape, where twice too wide or twice too high is 0.69: a
 * grid whose rows all have as many tiles is taken unless one that hasn't is that much nearer the shape. By the maintainer;
 * TP's goes by the shape alone, and has full rows only for an even number of tiles.
 */
const RAGGED = 0.5
/** the narrowest a tile of a theme's columns gets before there are fewer of them, in a panel narrower than WIDE */
const NARROW = 100, WIDE = 560
/** in a tile: at its sides, over its label and under its number */
export const SIDE = 10, TOP = 7, FOOT = 8
/** the same where a tile is too low for those and is to have its label all the same: under a finger, which has no tip that says it */
export const LOW = { side: SIDE, top: 3, foot: 3 }
/** the lowest a tile gets there; more of them are scrolled */
export const LEAST = 42
/** and the narrowest, for a label with its unit, where the tiles would otherwise be put in more columns */
const LEAST_WIDE = 110
/** a bar and the room over it */
const BAR_LOW = 5
/** a figure's height in its font's size, and a line's */
const FIGURE = 0.72, LINE = 1.36
/** a unit beside its number */
const UNIT = 0.42

/** How wide a text is in a font of so many pixels. */
export type WidthOf = (text: string, font: 'label' | 'number', px: number) => number
export interface Sizes {
  label: number
  /** too low for a label: the number alone */
  labeled: boolean
  /** the label's height */
  line: number
  number: number
  /** little room over the label and under the number: LOW */
  low?: true
}
/**
 * How many rows the tiles are in: those that leave each nearest twice as wide as high, with every row as long wherever that
 * is not much further from it (RAGGED).
 */
export function gridRows(count: number, room: { width: number; height: number }, gap: number): number {
  let best = { rows: 1, score: Infinity }
  for (let rows = 1; rows <= count; rows++) {
    const across = Math.ceil(count / rows)
    // as many rows with fewer in each is the same grid with a row left empty
    if (Math.ceil(count / across) !== rows) continue
    const width = (room.width - gap * (across - 1)) / across, height = (room.height - gap * (rows - 1)) / rows
    if (width <= 0 || height <= 0) continue
    const score = Math.abs(Math.log(width / height / ASPECT)) + (count % rows ? RAGGED : 0)
    if (score < best.score - 1e-9) best = { rows, score }
  }
  return best.rows
}
/**
 * Rows that fill the room; with none, the place of one, to add it. Each row's tiles share its width: where the rows can't all be
 * as long they differ by one, the longer ones first. With the theme's columns the tiles stay in theirs, as few rows as those allow.
 */
export function arrange(count: number, width: number, height: number, { pad, gap, columns }: Room): Cell[] {
  const places = Math.max(1, count), top = Math.max(pad, gap), room = { width: Math.max(0, width - pad * 2), height: Math.max(0, height - top - pad) }
  // as far from the tabs over them as from each other, in a theme with no room round them too
  const area = { left: pad, top, right: pad + room.width, bottom: top + room.height }
  if (!columns) {
    const rows = gridRows(places, room, gap), least = Math.floor(places / rows), longer = places - least * rows
    // a band for each row, then its tiles across it
    return plotCells(rows, area, 1, gap).flatMap((band, row) => plotCells(least + (row < longer ? 1 : 0), band, places, gap))
  }
  const most = width < WIDE ? Math.min(columns, Math.max(1, Math.floor(width / NARROW))) : columns
  const rows = Math.ceil(places / most), across = Math.ceil(places / rows)
  return plotCells(rows * across, area, across, gap).slice(0, places)
}
/** Alike in every tile: as large as the smallest has room for, with five figures and a short unit across it, and a bar under them. */
export function measure(cells: readonly Cell[], widthOf: WidthOf, { most = 160, trend = 0, low = false }: { /** the largest a number gets */ most?: number; /** what a trend beside the number takes, in the number's size */ trend?: number; /** with its label, however low */ low?: boolean } = {}): Sizes {
  const wide = Math.min(...cells.map((c) => c.right - c.left)), high = Math.min(...cells.map((c) => c.bottom - c.top))
  const tight = low && high < 52
  const label = Math.max(11, Math.min(17, Math.round(high * 0.14))), labeled = tight || high >= 52, line = labeled ? Math.round(label * LINE) : 0
  const byHeight = tight ? ((high - LOW.top - line - LOW.foot - BAR_LOW) * 0.88) / FIGURE : ((high - TOP - line - FOOT - 4) * 0.78) / FIGURE
  const byWidth = (wide - SIDE * 2) / ((widthOf('00000', 'number', 100) + widthOf(' ft', 'label', 42)) / 100 + trend)
  return { label, labeled, line, number: Math.max(10, Math.min(most, Math.floor(Math.min(byHeight, byWidth)))), ...(tight && { low: true }) }
}
/** Under a finger: columns as wide as a label needs, and the height for the lowest tile to be LEAST, that of the room or more. */
export function roomFor(count: number, width: number, height: number, room: Room): { height: number; room: Room } {
  if (width <= 0 || height <= 0) return { height, room }
  const narrow = arrange(count, width, height, room).some((c) => c.right - c.left < LEAST_WIDE)
  const its = narrow ? { ...room, columns: Math.max(1, Math.floor((width - room.pad * 2 + room.gap) / (LEAST_WIDE + room.gap))) } : room
  let h = height
  while (arrange(count, width, h, its).some((c) => c.bottom - c.top < LEAST)) h += 4
  return { height: h, room: its }
}
/** what is round a tile's texts where they are as large as it has room for */
export const CLOSE = { side: 4, top: 3, foot: 3 }
/**
 * Each tile's own: the label as large as it fits with the unit beside it, up to a quarter of the height, and the number the rest. `longest`
 * is the most figures the number has had, so that it doesn't change back and forth between 99.9 and 100.0.
 */
export function fitTile({ width, height, label, beside, longest }: { width: number; height: number; label: string; /** the unit's width and the gap, for a label of 1 px, and what doesn't grow with it */ beside: { em: number; px: number }; longest: number }, widthOf: WidthOf): Sizes {
  const wide = width - CLOSE.side * 2, high = height - CLOSE.top - CLOSE.foot, labeled = high > 26
  const ems = Math.max(1, widthOf(label, 'label', 100) / 100 + beside.em), most = Math.min(15, Math.max(12, wide * 0.111))
  const size = Math.max(8.5, Math.min((wide - beside.px) / ems, high * 0.25, most)), line = labeled ? size * 1.25 : 0
  return { label: size, labeled, line, number: Math.max(8, Math.min(wide * 0.352, (wide * 1.5) / Math.max(4, longest), (high - line) * 0.8)) }
}
/** a trend beside the number: its size in the number's, the gap before it, and the least that is one */
export const BESIDE = { width: 1.42, height: 0.58, gap: 8, least: 24 }
/** where a line's baseline is under the middle of it, in the font's size */
export const BASELINE = 0.39
export const unitPx = (number: number): number => Math.max(9, Math.round(number * UNIT))
export const unitGap = (number: number): number => Math.max(2, Math.floor(number / 8))
/** The number's size, smaller only where it is too long for its tile. */
export function fitNumber(text: string, symbol: string, size: number, room: number, widthOf: WidthOf): number {
  let px = size
  for (let tries = 0; tries < 3; tries++) {
    // degrees go with the number, as 274°
    const wide = symbol === '°' ? widthOf(text + symbol, 'number', px) : widthOf(text, 'number', px) + (symbol ? unitGap(px) + widthOf(symbol, 'label', unitPx(px)) : 0)
    if (wide <= room || px <= 9) break
    px = Math.max(9, Math.floor((px * room) / wide))
  }
  return px
}
/** The place nearest a point, for a tile dragged between them. */
export function nearest(cells: readonly Cell[], x: number, y: number): number {
  let best = -1, least = Infinity
  for (const [i, c] of cells.entries()) {
    const dx = Math.max(0, c.left - x, x - c.right), dy = Math.max(0, c.top - y, y - c.bottom), far = dx * dx + dy * dy
    if (far < least) [best, least] = [i, far]
  }
  return best
}

let pen: CanvasRenderingContext2D | null | undefined
/** In the theme's fonts, as the browser has them. */
export function widthOf(text: string, font: 'label' | 'number', px: number): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return text.length * px * 0.57
  pen.font = font === 'number' ? `${token('dashboard.numberWeight')} 100px ${token('font.figures')}` : `${token('dashboard.labelWeight')} 100px ${getComputedStyle(document.body).fontFamily}`
  return (pen.measureText(text).width * px) / 100
}
