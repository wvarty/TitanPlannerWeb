/** Where the tiles go and how large their texts are, by the room there is. TP Controls/Dashboard.cs. */
import { plotCells, plotColumns, type Cell } from '@tpn/core/plots/multi-plot.ts'

/** round all of them, and between them */
export const PAD = 6, GAP = 6
/** in a tile: at its sides, over its label and under its number */
export const SIDE = 10, TOP = 7, FOOT = 8
/** the shape a tile is laid out nearest: twice as wide as high */
const ASPECT = 2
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
}
/** Rows that fill the room, the last one's tiles sharing its width; with none, the place of one, to add it. */
export function arrange(count: number, width: number, height: number): Cell[] {
  const places = Math.max(1, count), room = { width: Math.max(0, width - PAD * 2), height: Math.max(0, height - PAD * 2) }
  return plotCells(places, { left: PAD, top: PAD, right: PAD + room.width, bottom: PAD + room.height }, plotColumns(places, room, GAP, ASPECT), GAP)
}
/** Alike in every tile: as large as the smallest has room for, with five figures and a short unit across it, and a bar under them. */
export function measure(cells: readonly Cell[], widthOf: WidthOf): Sizes {
  const wide = Math.min(...cells.map((c) => c.right - c.left)), high = Math.min(...cells.map((c) => c.bottom - c.top))
  const label = Math.max(11, Math.min(17, Math.round(high * 0.14))), labeled = high >= 52, line = labeled ? Math.round(label * LINE) : 0
  const byHeight = ((high - TOP - line - FOOT - 4) * 0.78) / FIGURE
  const byWidth = (wide - SIDE * 2) / ((widthOf('00000', 'number', 100) + widthOf(' ft', 'label', 42)) / 100)
  return { label, labeled, line, number: Math.max(10, Math.min(160, Math.floor(Math.min(byHeight, byWidth)))) }
}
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
/** In the app's font, as the browser has it. */
export function widthOf(text: string, font: 'label' | 'number', px: number): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return text.length * px * 0.57
  pen.font = `${font === 'number' ? 600 : 500} 100px ${getComputedStyle(document.body).fontFamily}`
  return (pen.measureText(text).width * px) / 100
}
