/** Where the dashboard's tiles go and how they look: TP Controls/Dashboard.cs. Their values, units and settings are core's (packages/core/test/dashboard). */
import { describe, expect, it } from 'vitest'
import { blend, brightness, contrast, hex, readColor, type Rgb } from '@tgcs/core/theme/color.ts'
import { arrange as arrangeIn, CLOSE, LEAST, fitNumber, fitTile, measure, nearest, roomFor, unitGap, unitPx, type WidthOf } from '../src/fly/dashboard/arrange.ts'
import { lookOf, type Theme } from '../src/fly/dashboard/look.ts'
import { addToTrend, leastSpan, trendPoints, TREND_MS, type TrendPoint } from '../src/fly/dashboard/trend-line.ts'

/** a font whose figures are 0.6 of its size wide, and its letters 0.55 */
const widthOf: WidthOf = (text, font, px) => text.length * px * (font === 'number' ? 0.6 : 0.55)
const PAD = 6, GAP = 6
const arrange = (count: number, width: number, height: number) => arrangeIn(count, width, height, { pad: PAD, gap: GAP, columns: 0 })
const rowsOf = (cells: ReturnType<typeof arrange>) => [...new Set(cells.map((c) => c.top))].map((top) => cells.filter((c) => c.top === top))

describe('the tiles fill the room', () => {
  it('wide and low: two rows, the last one’s tiles sharing its width', () => {
    const cells = arrange(15, 1500, 160), [first, last] = rowsOf(cells) as [typeof cells, typeof cells]
    expect(rowsOf(cells).map((r) => r.length)).toEqual([8, 7])
    // to the edges, with the same room between them and round them
    for (const row of [first, last]) expect([row[0]!.left, row.at(-1)!.right]).toEqual([PAD, 1500 - PAD])
    expect([first[1]!.left - first[0]!.right, last[0]!.top - first[0]!.bottom, first[0]!.top, last[0]!.bottom]).toEqual([GAP, GAP, PAD, 160 - PAD])
    expect(last[0]!.right - last[0]!.left).toBeGreaterThan(first[0]!.right - first[0]!.left)
  })
  it('to the edges in a theme with no room round them, but for the line under the tabs', () => {
    const cells = arrangeIn(15, 900, 420, { pad: 0, gap: 2, columns: 0 })
    expect([cells[0]!.left, cells[0]!.top, cells.at(-1)!.right, cells.at(-1)!.bottom]).toEqual([0, 2, 900, 420])
  })
  it('narrow and tall: full rows of three, where rows of two would leave the last alone', () => {
    const rows = rowsOf(arrange(15, 420, 700))
    expect(rows.map((r) => r.length)).toEqual([3, 3, 3, 3, 3])
    expect([rows.at(-1)![0]!.left, rows.at(-1)!.at(-1)!.right]).toEqual([PAD, 420 - PAD])
    // seven are one under the other there, each across the whole width
    const seven = rowsOf(arrange(7, 420, 700))
    expect(seven.map((r) => r.length)).toEqual([1, 1, 1, 1, 1, 1, 1])
    // thirteen can't be in full rows: each row still reaches from side to side
    for (const row of rowsOf(arrange(13, 1235, 680))) expect([row[0]!.left, row.at(-1)!.right]).toEqual([PAD, 1235 - PAD])
  })
  it('each is as near twice as wide as high as their count allows', () => {
    expect(rowsOf(arrange(15, 900, 300)).map((r) => r.length)).toEqual([5, 5, 5])
    expect(rowsOf(arrange(15, 420, 420)).map((r) => r.length)).toEqual([3, 3, 3, 3, 3])
    expect(rowsOf(arrange(15, 1500, 60)).map((r) => r.length)).toEqual([15])
    expect(rowsOf(arrange(7, 600, 200)).map((r) => r.length)).toEqual([4, 3])
    // every row as long, where that is not much further from the shape: 4, 4, 4 and 3 would be nearer it here
    expect(rowsOf(arrange(15, 1235, 680)).map((r) => r.length)).toEqual([3, 3, 3, 3, 3])
    expect(rowsOf(arrange(12, 1235, 680)).map((r) => r.length)).toEqual([3, 3, 3, 3])
    // where they can't be, they differ by one, the longer ones first
    expect(rowsOf(arrange(13, 1235, 680)).map((r) => r.length)).toEqual([4, 3, 3, 3])
    expect(rowsOf(arrange(11, 900, 300)).map((r) => r.length)).toEqual([4, 4, 3])
  })
  it('or in the theme’s columns, fewer in a narrow panel, and each stays in its own', () => {
    const rows = (count: number, width: number) => rowsOf(arrangeIn(count, width, 448, { pad: 4, gap: 4, columns: 5 }))
    expect(rows(15, 649).map((r) => r.length)).toEqual([5, 5, 5])
    expect(rows(15, 1800).map((r) => r.length)).toEqual([5, 5, 5])
    const narrow = rows(15, 420)
    expect(narrow.map((r) => r.length)).toEqual([4, 4, 4, 3])
    expect(narrow[3]!.map((c) => c.left)).toEqual(narrow[0]!.slice(0, 3).map((c) => c.left))
    expect([rows(6, 649), rows(3, 649)].map((all) => all.map((r) => r.length))).toEqual([[3, 3], [3]])
  })
  it('with none there is the place of one, to add it', () => {
    expect(arrange(0, 300, 200)).toEqual(arrange(1, 300, 200))
    expect(arrange(1, 300, 200)).toEqual([{ left: PAD, top: PAD, right: 300 - PAD, bottom: 200 - PAD }])
  })
})

describe('the texts are alike in every tile', () => {
  it('as large as the smallest has room for', () => {
    // 71 high: a label of 11 in a line of 15, and what is left for the figures
    expect(measure(arrange(15, 1500, 160), widthOf)).toEqual({ label: 11, labeled: true, line: 15, number: 40 })
    // 173 wide: five figures and a unit across it
    const narrow = measure(arrange(15, 900, 300), widthOf)
    expect(narrow).toEqual({ label: 13, labeled: true, line: 18, number: 41 })
  })
  it('a tile too low for a label has its number alone', () => {
    expect(measure(arrange(15, 300, 240), widthOf)).toMatchObject({ labeled: false, line: 0 })
    expect(measure(arrange(15, 1500, 60), widthOf)).toMatchObject({ labeled: false, line: 0, number: 19 })
  })
  it('under a finger every tile keeps its label, and those there is no room for are scrolled', () => {
    const room = { pad: 0, gap: 2, columns: 0 }, cells = arrangeIn(15, 440, 240, room), low = measure(cells, widthOf, { low: true })
    expect(rowsOf(cells)).toHaveLength(5)
    expect(low).toMatchObject({ labeled: true, low: true, label: 11 })
    expect(low.number).toBeGreaterThanOrEqual(18)
    expect(roomFor(15, 440, 240, room)).toEqual({ height: 240, room })
    const all = roomFor(30, 440, 240, room), many = arrangeIn(30, 440, all.height, all.room)
    expect(all.height).toBeGreaterThan(240)
    expect(rowsOf(many).map((r) => r.length)).toEqual(Array(10).fill(3))
    expect(Math.min(...many.map((c) => c.bottom - c.top))).toBeGreaterThanOrEqual(LEAST)
    // three across on the smaller phones too, in a theme with room round its tiles
    for (const width of [360, 390, 440]) expect(roomFor(15, width, 265, { pad: 6, gap: 6, columns: 0 }).room.columns).toBe(0)
    // with room enough it is as with a mouse
    expect(measure(arrange(15, 900, 300), widthOf, { low: true })).toEqual(measure(arrange(15, 900, 300), widthOf))
  })
  it('never smaller than can be read, nor larger than a tile of TP’s', () => {
    expect(measure([{ left: 0, top: 0, right: 3000, bottom: 2000 }], widthOf)).toEqual({ label: 17, labeled: true, line: 23, number: 160 })
    // no larger than the theme has them, and with room for a trend at their right
    expect(measure([{ left: 0, top: 0, right: 3000, bottom: 2000 }], widthOf, { most: 38 }).number).toBe(38)
    const beside = [{ left: 0, top: 0, right: 200, bottom: 400 }]
    expect(measure(beside, widthOf, { trend: 1.42 }).number).toBeLessThan(measure(beside, widthOf).number)
    expect(measure([{ left: 0, top: 0, right: 40, bottom: 20 }], widthOf)).toMatchObject({ label: 11, labeled: false, number: 10 })
  })
  it('a number too long for its tile is smaller, alone', () => {
    const across = (text: string, unit: string, px: number) => widthOf(text, 'number', px) + unitGap(px) + widthOf(unit, 'label', unitPx(px))
    expect(fitNumber('12', 'ft', 40, 100, widthOf)).toBe(40)
    const px = fitNumber('12,345', 'ft', 40, 100, widthOf)
    expect(px).toBeLessThan(40)
    expect(across('12,345', 'ft', px)).toBeLessThanOrEqual(100)
    expect(across('12,345', 'ft', px + 2)).toBeGreaterThan(100)
    // degrees go with the number
    expect(fitNumber('274', '°', 40, 4 * 40 * 0.6, widthOf)).toBe(40)
    expect(fitNumber('274', '°', 40, 4 * 40 * 0.6 - 1, widthOf)).toBeLessThan(40)
    expect(fitNumber('1234567890', 'ft', 40, 20, widthOf)).toBe(9)
  })
  it('a unit is smaller than its number, and near it', () => {
    expect([unitPx(40), unitPx(12), unitGap(40), unitGap(10)]).toEqual([17, 9, 5, 2])
  })
})

describe('a tile as large as it has room for', () => {
  const fit = (o: Partial<Parameters<typeof fitTile>[0]> = {}) => fitTile({ width: 180, height: 90, label: 'Altitude', beside: { em: 0, px: 1 }, longest: 4, ...o }, widthOf)
  it('has its number by its width or its height, whichever is less', () => {
    const wide = 180 - CLOSE.side * 2
    expect(fit().number).toBeCloseTo(Math.min(wide * 0.352, (wide * 1.5) / 4, (90 - CLOSE.top - CLOSE.foot - fit().line) * 0.8))
    expect(fit({ longest: 9 }).number).toBeCloseTo((wide * 1.5) / 9)
    expect(fit({ height: 50 }).number).toBeLessThan(fit().number)
  })
  it('has its label smaller where it is long, with its unit in the same line', () => {
    expect(fit({ width: 90, label: 'Distance to Home' }).label).toBeLessThan(fit().label)
    expect(fit({ width: 90, beside: { em: 2, px: 17 } }).label).toBeLessThan(fit({ width: 90 }).label)
    expect(fit({ width: 40, label: 'Distance to Home' }).label).toBe(8.5)
  })
  it('too low for both, the number alone', () => { expect(fit({ height: 30 })).toMatchObject({ labeled: false, line: 0 }) })
})

describe('a tile that is dragged', () => {
  const cells = arrange(4, 400, 200)
  it('goes to the place under the pointer, or the nearest one', () => {
    expect(rowsOf(cells).map((r) => r.length)).toEqual([2, 2])
    expect([nearest(cells, 20, 20), nearest(cells, 390, 20), nearest(cells, 20, 190), nearest(cells, 390, 190)]).toEqual([0, 1, 2, 3])
    expect([nearest(cells, -50, -50), nearest(cells, 900, 900), nearest(cells, 200, 100)]).toEqual([0, 3, 0])
  })
})

describe('the trend', () => {
  it('is of the last minute', () => {
    const points: TrendPoint[] = []
    for (const at of [0, 20_000, 40_000]) addToTrend(points, at / 1000, at)
    addToTrend(points, NaN, 50_000)
    expect(points.map((p) => p.at)).toEqual([0, 20_000, 40_000])
    addToTrend(points, 70, 70_000)
    expect(points.map((p) => p.at)).toEqual([20_000, 40_000, 70_000])
    addToTrend(points, 0, 70_000 + TREND_MS + 1)
    expect(points).toHaveLength(1)
  })
  it('has now at the right, and what rises going up', () => {
    const room = { width: 206, height: 46 }
    const line = trendPoints([{ at: 0, value: 0 }, { at: 30_000, value: 50 }, { at: 60_000, value: 100 }], 60_000, room, 1)
    expect(line.map(([x]) => x)).toEqual([3, 103, 203])
    expect(line.map(([, y]) => y)).toEqual([43, 23, 3])
    expect(trendPoints([{ at: 0, value: 1 }], 0, room, 1)).toEqual([])
    expect(trendPoints([{ at: 0, value: 1 }, { at: 1, value: 2 }], 1, { width: 6, height: 46 }, 1)).toEqual([])
  })
  it('doesn’t draw the last figure’s flicker from the top to the bottom', () => {
    const line = trendPoints([{ at: 0, value: 12.04 }, { at: 60_000, value: 12.06 }], 60_000, { width: 206, height: 46 }, leastSpan(1))
    // a fiftieth of the least span, about the middle
    expect(line.map(([, y]) => +y.toFixed(1))).toEqual([23.4, 22.6])
    expect([leastSpan(0), leastSpan(1), leastSpan(2)]).toEqual([10, 1, 0.1])
    // in the base unit, as feet shown of meters
    expect(leastSpan(0, 3.2808399)).toBeCloseTo(3.048, 3)
  })
})

describe('a tile’s colors', () => {
  const of = (c: string): Rgb => readColor(c)!
  const theme: Theme = { card: of('#2B2C2D'), ink: of('#FFFFFF'), accent: of('#FF911B'), caution: of('#FFD426'), warning: of('#FF4B3E'), label: 'auto', unit: 'auto', edge: 0.12, hover: 0.3, trend: 0.34, tinted: 0.75, area: 1, dot: true, offline: 0, contrast: 3 }
  const look = (o: Partial<Parameters<typeof lookOf>[1]> = {}) => lookOf(theme, { color: '', mark: undefined, level: 'normal', live: true, ...o })
  it('are the theme’s, with no data dimmed', () => {
    expect(look()).toMatchObject({ back: '#2B2C2D', ink: '#FFFFFF', number: '#FFFFFF', alert: undefined, edge: hex(blend(theme.card, theme.ink, 0.12)), bar: '#FF911B' })
    const off = look({ live: false }), faint = lookOf({ ...theme, offline: 0.5 }, { color: '#ff8080', mark: undefined, level: 'normal', live: false })
    // or as much of its own as the theme keeps
    expect(faint.number).toBe(hex(blend(theme.card, readColor('#ff8080')!, 0.5)))
    expect([off.number, off.unit]).toEqual([hex(blend(theme.card, theme.ink, 0.38)), hex(blend(theme.card, theme.ink, 0.38))])
  })
  it('its own color is made to read on the card, and is the bar’s and the trend’s', () => {
    const blue = look({ color: 'Blue' })
    expect(contrast(of(blue.number), theme.card)).toBeGreaterThanOrEqual(3)
    expect([blue.bar, blue.dot]).toEqual([blue.number, blue.number])
    // one that isn't a color is none
    expect(look({ color: 'nothing' }).number).toBe('#FFFFFF')
  })
  it('past a level the ground goes toward the level’s color, more for a warning', () => {
    const [caution, warning] = [look({ level: 'caution' }), look({ level: 'warning' })]
    expect([caution.back, warning.back]).toEqual([hex(blend(theme.card, theme.caution, 0.26)), hex(blend(theme.card, theme.warning, 0.4))])
    expect([caution.alert, warning.alert, caution.edge, warning.bar]).toEqual(['#FFD426', '#FF4B3E', '#FFD426', '#FF4B3E'])
    // the mark on the triangle reads on it
    expect([brightness(of(caution.alertInk)) < 128, brightness(of(warning.alertInk)) > 128]).toEqual([true, true])
  })
  it('past a level the number alone has its color, by the theme', () => {
    const warning = look({ level: 'warning', color: 'Blue', only: true })
    expect(warning).toMatchObject({ back: '#2B2C2D', number: '#FF4B3E', alert: undefined })
  })
  it('are what a theme has for the label, the unit and the trend, but for those on a warning’s ground', () => {
    const t = { ...theme, label: '#B2B8BF', unit: '#3CC8FF', dot: false, area: 0 }, plain = { color: '', mark: undefined, level: 'normal', live: true } as const
    expect(lookOf(t, plain)).toMatchObject({ quiet: '#B2B8BF', unit: '#3CC8FF', dot: undefined, trendFill: '#2B2C2D' })
    const marked = lookOf(t, { ...plain, mark: 'yellow' })
    expect([marked.quiet, marked.unit]).not.toContain('#3CC8FF')
    expect(brightness(of(marked.unit))).toBeLessThan(128)
  })
  it('a warning of the Warning Manager is the ground, with black or white on it', () => {
    const [yellow, red] = [look({ mark: 'yellow', color: 'Blue' }), look({ mark: 'red' })]
    expect([yellow.back, red.back]).toEqual(['#FFFF00', '#FF0000'])
    expect([brightness(of(yellow.ink)) < 128, red.ink]).toEqual([true, '#FFFFFF'])
    // the tile's own color wouldn't read there
    expect(yellow.number).toBe(yellow.ink)
  })
})
