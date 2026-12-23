import { describe, expect, it } from 'vitest'
import { SI_UNITS, displayUnits } from '@tpn/core/util/units.ts'
import { contrast, fromBox, fromHtml, onLight, toBox } from '../src/fly/dashboard/color.ts'
import { formatDotNet, formatTimeSpan, isFormat, tileText } from '../src/fly/dashboard/format.ts'
import {
  beside, caption, columnsIn, defaults, defaultTile, fieldOf, gaugeOf, levelOf, readDashboard, resize, setTile, sourceOf, swap, writeDashboard, type Dashboard, type Tile,
} from '../src/fly/dashboard/layout.ts'
import { addToTrend, decimalsOf, trendPoints, type TrendPoint } from '../src/fly/dashboard/trend-line.ts'
import { tileUnit, unitChoices } from '../src/fly/dashboard/units.ts'

const feet = displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' })
const none = new Map<string, string>()
const kept = (d: Dashboard, before = {}, u = SI_UNITS) =>
  Object.fromEntries(Object.entries({ ...before, ...writeDashboard(d, before, u) }).filter((e): e is [string, string] => e[1] !== null))

describe('number formats, as .NET writes them', () => {
  it.each([
    [23.805, '0.00', '23.81'], [0, '0.00', '0.00'], [-0.001, '0.00', '0.00'], [-1.5, '0', '-2'], [337.6, '0', '338'], [5, '000', '005'],
    [1234567.891, '#,##0.00', '1,234,567.89'], [0.5, '#.##', '.5'], [0, '#', ''], [0.126, '0.0#', '0.13'], [2, '0.0#', '2.0'],
    [0.256, '0.0%', '25.6%'], [12345, '0,', '12'], [1234567, '0,,.0', '1.2'], [1234567, '0.0,,', '1234567.0'], [5, '0 m', '5 m'], [5, "0' deg'", '5 deg'], [5, '0\\m', '5m'],
    [-3, '0;down 0', 'down 3'], [0, '0;-0;level', 'level'], [0.001, '0.0;-0.0;level', 'level'], [123456, '00-00', '1234-56'],
    [12345, '0.00E+0', '1.23E+4'], [0.00012, '0.0e0', '1.2e-4'], [99960, '0.00E+00', '1.00E+05'],
    [1234.5, 'N1', '1,234.5'], [1234.5, 'F', '1234.50'], [0.5, 'P0', '50 %'], [1 / 3, 'G4', '0.3333'], [1 / 3, '', '0.333333333333333'], [1500, 'E2', '1.50E+003'],
    [NaN, '0.00', 'NaN'],
  ])('%s as %s', (x, format, text) => expect(formatDotNet(x, format)).toBe(text))
  it('refuses what .NET refuses', () => {
    for (const bad of ['D', 'X2', 'q']) expect(() => formatDotNet(1, bad), bad).toThrow()
    expect(tileText(1.5, 'D')).toBe('1.50')
  })
  it('times', () => {
    expect(formatTimeSpan(125.2, 'm\\:ss')).toBe('2:05')
    expect(formatTimeSpan(3725, 'h\\:mm\\:ss')).toBe('1:02:05')
    expect(formatTimeSpan(90061, "d'd 'hh\\:mm")).toBe('1d 01:01')
    expect(formatTimeSpan(1.25, 's\\:ff')).toBe('1:25')
    // minutes are those of the hour, and there is no sign
    expect(formatTimeSpan(3660, 'm\\:ss')).toBe('1:00')
    expect(formatTimeSpan(-65, 'm\\:ss')).toBe('1:05')
    expect(() => formatTimeSpan(1, 'm:ss')).toThrow()
    expect(tileText(65, 'x\\:ss')).toBe('65.00')
  })
  it('checks the format box', () => {
    for (const good of ['0.0', 'm:ss', 'hh:mm:ss', 'N0']) expect(isFormat(good), good).toBe(true)
    for (const bad of ['D', 'x:ss', 'mmm:ss']) expect(isFormat(bad), bad).toBe(false)
  })
})

describe('layout', () => {
  it('starts as DefaultQuickViewSettings.csv has it', () => {
    expect([defaults.rows, defaults.cols]).toEqual([3, 5])
    expect(defaults.tiles.map((t) => [t!.source, t!.color, t!.format])).toEqual([
      ['battery_voltage', '#ffff80', '0.00'], ['current', '#ff8080', '0.00'], ['watts', '#ff8080', '0'], ['battery_usedmah', 'Yellow', '0'], ['battery_mahperkm', 'Pink', '0.00'],
      ['airspeed', '#ff80ff', '0.00'], ['groundspeed', '#408080', '0.00'], ['verticalspeed', '#ffff80', '0.00'], ['alt', '#0080c0', '0'], ['yaw', '#8080c0', '0'],
      ['timeInAirMinSec', 'LimeGreen', '0.00'], ['distTraveled', 'Orange', '0'], ['DistToHome', 'Aqua', '0'], ['wp_dist', 'LightCoral', '0'], ['rxrssi', 'LightSteelBlue', '0'],
    ])
    expect(defaults.tiles.every((t) => t!.scale === 1 && t!.offset === 0 && !t!.gauge)).toBe(true)
    expect(readDashboard({})).toBe(defaults)
    // TP keeps the first layout's size with it; a size alone is none
    expect(readDashboard({ dashboardRows: '1', dashboardCols: '1' })).toBe(defaults)
  })
  it('reads what TP writes', () => {
    const d = readDashboard({
      dashboardRows: '2', dashboardCols: '2',
      dashboardItem0: '0|0|alt|Altitude (m)|#0080C0|0|1|0|0|0|100|0|0|50|100',
      dashboardItem1: '1|0|battery_voltage|Pack|Yellow|0.0|0.5|-1.25|1|18|25.2|1|20|21.5|23',
      dashboardItem2: '0|1|timeInAir||White|m\\:ss|1|0|0|0|100',
      dashboardItem3: '1|1|gone|Gone|White||1|0|0|0|100',
      dashboardItem4: '7|7|alt||White|0|1|0|0|0|100',
      dashboardItem5: 'rubbish',
    })
    expect(d.tiles[0]).toMatchObject({ source: 'alt', label: '', color: '#0080C0', format: '0' })
    expect(d.tiles[2]).toMatchObject({ source: 'battery_voltage', label: 'Pack', scale: 0.5, offset: -1.25, gauge: true, gaugeMin: 18, gaugeMax: 25.2, colorCoded: true, red: 20, yellow: 21.5, green: 23 })
    expect(d.tiles[1]).toMatchObject({ source: 'timeInAir', format: 'm\\:ss', colorCoded: false, red: 0, yellow: 50, green: 100 })
    // a field there is no more shows the voltage, and says so
    expect(d.tiles[3]).toMatchObject({ source: 'battery_voltage', label: '', format: '0.00' })
  })
  it('writes what TP reads', () => {
    const s = kept(setTile(defaults, 8, { ...defaults.tiles[8]!, unit: 'ft' }))
    expect(s).toMatchObject({
      dashboardRows: '3', dashboardCols: '5',
      dashboardItem0: '0|0|battery_voltage|Bat Voltage (V)|#ffff80|0.00|1|0|0|0|100|0|0|50|100||1',
      // the label for TP, which shows the settings' unit; this tile's own comes after all that TP reads
      dashboardItem8: '1|3|alt|Altitude (m)|#0080c0|0|1|0|0|0|100|0|0|50|100|ft|1',
    })
    expect(Object.keys(s)).toHaveLength(17)
    const again = readDashboard(s)
    expect(again.tiles[8]!.unit).toBe('ft')
    expect(kept(again)).toEqual(s)
    expect(writeDashboard(again, s, SI_UNITS)).toEqual({})
  })
  it('writes and removes only what changed', () => {
    const s = kept(defaults)
    expect(Object.keys(writeDashboard(swap(defaults, 0, 1), s, SI_UNITS))).toEqual(['dashboardItem0', 'dashboardItem1'])
    const smaller = writeDashboard(resize(defaults, 5, 2), s, SI_UNITS)
    expect(smaller).toEqual({ dashboardRows: '2', ...Object.fromEntries([10, 11, 12, 13, 14].map((i) => [`dashboardItem${i}`, null])) })
  })
  it('keeps more than 30 items', () => {
    const tile = defaults.tiles[0]!
    const big: Dashboard = { rows: 6, cols: 6, tiles: Array.from({ length: 36 }, () => tile) }
    expect(readDashboard(kept(big)).tiles.filter(Boolean)).toHaveLength(36)
  })
  it('gives its own labels the units of now, and leaves the user’s alone', () => {
    const s = kept(setTile(defaults, 0, { ...defaults.tiles[0]!, label: 'a|b' }))
    const d = readDashboard(s)
    expect(d.tiles[0]!.label).toBe('a/b')
    expect(d.tiles[8]!.label).toBe('')
    expect(kept(d, s, feet)['dashboardItem8']).toContain('|Altitude (ft)|')
  })
  it('moves', () => {
    const d = swap(defaults, 0, 9)
    expect([d.tiles[0]!.source, d.tiles[9]!.source, d.tiles[1]]).toEqual(['yaw', 'battery_voltage', defaults.tiles[1]])
    expect([beside(d, 0, -1, 0), beside(d, 0, 1, 0), beside(d, 4, 1, 0), beside(d, 2, 0, -1), beside(d, 2, 0, 1), beside(d, 12, 0, 1)]).toEqual([undefined, 1, undefined, undefined, 7, undefined])
  })
  it('keeps rows and columns when there are more or fewer', () => {
    const wider = resize(defaults, 6, 4)
    expect([wider.tiles[5], wider.tiles[6]!.source, wider.tiles[23]]).toEqual([undefined, 'airspeed', undefined])
    expect(resize(defaults, 2, 2).tiles.map((t) => t!.source)).toEqual(['battery_voltage', 'current', 'airspeed', 'groundspeed'])
    expect(readDashboard(kept(wider))).toEqual(wider)
  })
  it('resets a place to what TP has there', () => {
    const d = resize(defaults, 6, 4)
    expect(defaultTile(d, 7)).toBe(defaults.tiles[6])
    expect(defaultTile(d, 5)).toMatchObject({ source: 'battery_voltage', color: 'White', colorCoded: false })
    expect(defaultTile(d, 20)).toMatchObject({ source: 'battery_voltage' })
  })
  it('knows a custom field by its name', () => {
    const names = new Map([['customfield3', 'MAV_WIND']])
    expect(sourceOf('customfield3', names)).toBe('customfield:MAV_WIND')
    expect(fieldOf('customfield:MAV_WIND', names)).toBe('customfield3')
    expect(fieldOf('customfield:MAV_WIND', new Map([['customfield0', 'MAV_WIND']]))).toBe('customfield0')
    expect(fieldOf('customfield:MAV_WIND', none)).toBeUndefined()
    expect(caption({ ...defaults.tiles[0]!, source: 'customfield:MAV_WIND' }, none).text).toBe('MAV_WIND')
  })
  it('has four columns in a small window’s left side, and as many as asked for in a wider one', () => {
    expect([columnsIn(600, 5), columnsIn(480, 5), columnsIn(480, 3), columnsIn(600, 8), columnsIn(0, 5)]).toEqual([5, 4, 3, 8, 5])
  })
})

describe('gauges and colors', () => {
  const tile = (t: Partial<Tile>): Tile => ({ ...defaults.tiles[0]!, ...t })
  it('takes the color of the highest threshold reached', () => {
    const low = tile({ red: 0, yellow: 50, green: 100 })
    expect([-5, 0, 49, 50, 100, 200].map((v) => levelOf(low, v))).toEqual(['red', 'red', 'red', 'yellow', 'green', 'green'])
    const high = tile({ green: 0, yellow: 60, red: 80 })
    expect([-1, 59, 60, 80].map((v) => levelOf(high, v))).toEqual(['green', 'green', 'yellow', 'red'])
  })
  it('fills the arc, and says when the value is outside it', () => {
    const g = tile({ gaugeMin: 10, gaugeMax: 20 })
    expect([10, 15, 20, 9.9, 25].map((v) => gaugeOf(g, v))).toEqual([
      { out: false, share: 0 }, { out: false, share: 0.5 }, { out: false, share: 1 }, { out: true, share: 0 }, { out: true, share: 1 },
    ])
    expect(gaugeOf(tile({ gaugeMin: 5, gaugeMax: 5 }), 5).share).toBe(0)
    expect(gaugeOf(g, NaN).share).toBe(0)
  })
  it('can be read in the light theme, the mocks’ colors first', () => {
    expect(onLight('#FFFF80')).toBe('#806000')
    for (const c of ['#ffffff', '#00ff00', '#ffd700', '#32cd32', '#ff0000', '#adff2f']) {
      const on = onLight(c)
      if (on.startsWith('#')) expect(contrast([1, 3, 5].map((i) => parseInt(on.slice(i, i + 2), 16)), [0xf0, 0xf3, 0xf5]), c).toBeGreaterThanOrEqual(4.4)
    }
    expect(onLight('#000080')).toBe('#000080')
  })
  it('reads TP’s color box', () => {
    expect([fromBox('FF8080'), fromBox('80FF8080'), fromBox('White'), fromHtml('#FFFF8080'), toBox('#FF8080'), toBox('White')]).toEqual(['#FF8080', '#FF8080', 'White', '#FF8080', 'FF8080', 'White'])
  })
})

describe('a tile’s unit', () => {
  it('is the settings’ until it has its own', () => {
    expect(tileUnit('alt', '', feet)).toEqual({ name: 'ft', multiplier: 3.2808399 })
    expect(tileUnit('alt', 'm', feet)).toMatchObject({ name: 'm', multiplier: 1 })
    expect(tileUnit('airspeed', 'kph', feet).multiplier).toBe(3.6)
    expect(tileUnit('battery_voltage', 'ft', feet)).toEqual({ name: 'V', multiplier: 1 })
  })
  it('has choices where there is another', () => {
    expect(unitChoices('DistToHome').map((u) => u.name)).toEqual(['m', 'ft', 'km', 'mi', 'nm'])
    expect(unitChoices('airspeed').map((u) => u.name)).toEqual(['m/s', 'fps', 'kph', 'mph', 'kts'])
    expect(unitChoices('verticalspeed').at(-1)!.name).toBe('fpm')
    expect(unitChoices('battery_voltage')).toEqual([])
    expect(310.24 * unitChoices('battery_mahperkm')[1]!.multiplier).toBeCloseTo(499.28, 2)
    const f = unitChoices('efi_headtemp')[1]!
    expect(100 * f.multiplier + f.offset!).toBe(212)
  })
})

describe('a tile’s trend: TP DashboardData.cs', () => {
  it('keeps the last minute', () => {
    const points: TrendPoint[] = []
    for (let t = 0; t <= 90; t++) addToTrend(points, t, t * 1000)
    expect([points[0]!.value, points.at(-1)!.value]).toEqual([30, 90])
    addToTrend(points, NaN, 91_000)
    expect(points.at(-1)!.value).toBe(90)
  })
  it('has now at the right, and doesn’t draw a change of the last figure from top to bottom', () => {
    expect(trendPoints([{ at: 0, value: 1 }], 0, 0)).toBe('')
    expect(trendPoints([{ at: 0, value: 0 }, { at: 60_000, value: 100 }], 60_000, 0)).toBe('0.00,96.00 100.00,4.00')
    expect(trendPoints([{ at: 0, value: 20 }, { at: 60_000, value: 20.01 }], 60_000, 2)).toBe('0.00,54.60 100.00,45.40')
    expect(['0', '0.00', '0.0'].map(decimalsOf)).toEqual([0, 2, 1])
  })
  it('is kept after all that TP reads, with a unit or without', () => {
    for (const unit of ['', 'ft']) {
      const s = kept(setTile(defaults, 8, { ...defaults.tiles[8]!, unit, trend: true }))
      expect(readDashboard(s).tiles[8]).toMatchObject({ unit, trend: true })
      expect(readDashboard(s).tiles[9]!.trend).toBe(false)
    }
  })
  it('RC RSSI warns from the start', () => {
    const rssi = defaults.tiles.find((t) => t!.source === 'rxrssi')!
    expect([90, 30, 29, 15, 14].map((v) => levelOf(rssi, v))).toEqual(['green', 'green', 'yellow', 'yellow', 'red'])
  })
})
