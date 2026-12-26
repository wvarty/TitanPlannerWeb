/** TP's own tests of its dashboard, MissionPlannerTests/Utilities/DashboardTests.cs, and what this planner's dashboard before it kept. */
import { describe, expect, it } from 'vitest'
import {
  barPart, colorFor, COLORS, defaults, fromOld, insertTile, levelOf, loadTiles, moveTile, readableOn, readTiles, removeTile, resetTiles, SETTING, tileOf, writeTiles, type DashboardTile,
} from '../../src/dashboard/tiles.ts'
import { clockText, defaultUnit, findUnit, fromBase, NONE, numberText, plannerUnits, toBase, type PlannerUnits, type Quantity } from '../../src/dashboard/units.ts'
import { allValues, baseOf, baseOfShown, CUSTOM, decimalsIn, fieldOf, hasUnits, isMeasure, symbolIn, unitFor, valueOf, valueText } from '../../src/dashboard/values.ts'
import { contrast, readColor, type Rgb } from '../../src/theme/color.ts'
import { displayUnits, SI_UNITS } from '../../src/util/units.ts'

const FEET = 3.2808399
const metric = plannerUnits(SI_UNITS), imperial = plannerUnits(displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' }))
const none = new Map<string, string>()
const value = (name: string) => valueOf(name)!

describe('units', () => {
  const key = (q: Quantity, p: PlannerUnits, long = false) => defaultUnit(q, p, long)?.key
  it('the planner’s are the default', () => {
    expect([key('distance', metric), key('distance', imperial), key('altitude', imperial), key('speed', imperial), key('climb', imperial)]).toEqual(['m', 'ft', 'ft', 'kn', 'kn'])
    expect((['kph', 'mph', 'fps'] as const).map((speedunits) => key('speed', plannerUnits(displayUnits({ speedunits }))))).toEqual(['km/h', 'mph', 'ft/s'])
    // those the planner has no setting for
    expect([key('temperature', imperial), key('time', imperial), key('none', metric)]).toEqual(['C', 'clock', undefined])
  })
  it('a long way is in the longer unit', () => {
    expect([key('distance', metric, true), key('distance', imperial, true), key('altitude', imperial, true)]).toEqual(['km', 'mi', 'ft'])
  })
  it('one is found by its key; none, or one of another quantity, is the default', () => {
    expect([findUnit('distance', 'nmi', metric)!.key, findUnit('distance', '', imperial)!.key, findUnit('distance', 'kn', imperial)!.key]).toEqual(['nmi', 'ft', 'ft'])
  })
  it('they convert', () => {
    const ft = findUnit('distance', 'ft', metric)!, f = findUnit('temperature', 'F', metric)!
    expect(fromBase(ft, 100)).toBeCloseTo(328.08399, 6)
    expect(toBase(ft, fromBase(ft, 100))).toBeCloseTo(100, 9)
    expect([fromBase(f, 100), toBase(f, -40)]).toEqual([212, -40])
    expect(fromBase(findUnit('climb', 'ft/min', metric)!, 1)).toBeCloseTo(196.850394, 6)
    expect(fromBase(findUnit('speed', 'kn', metric)!, 1852 / 3600)).toBeCloseTo(1, 9)
    expect(fromBase(findUnit('pressure', 'inHg', metric)!, 1013.25)).toBeCloseTo(29.92, 2)
  })
  it('numbers are written to their decimals', () => {
    expect([[12.345, 2], [12345.6, 0], [-0.2, 0], [-0.04, 1], [-0.06, 1], [NaN, 1]].map(([v, d]) => numberText(v!, d!))).toEqual(['12.35', '12,346', '0', '0.0', '-0.1', NONE])
  })
  it('time is as a clock shows it', () => {
    expect([0, 59.9, 245, 3845, -90, -0.5].map(clockText)).toEqual(['0:00', '0:59', '4:05', '1:04:05', '-1:30', '0:00'])
  })
})

describe('values', () => {
  it('one in the planner’s units is taken back to its base', () => {
    const alt = value('alt')
    expect(alt).toMatchObject({ quantity: 'altitude', label: 'Altitude', group: 'Position' })
    // 100 m: TP's CurrentState has them in feet, and the state here in meters
    expect(baseOfShown(alt, 100 * FEET, imperial)).toBeCloseTo(100, 3)
    expect(baseOf(alt, 100, imperial)).toBe(100)
    const text = (key: string) => { const u = unitFor(alt, key, imperial); return `${valueText(alt, 100, u, decimalsIn(alt, u))} ${u!.key}` }
    expect([text(''), text('m')]).toEqual(['328 ft', '100.0 m'])
  })
  it('one in a unit of its own is scaled', () => {
    const board = value('boardvoltage'), accuracy = value('gpsh_acc'), range = value('battery_kmleft')
    expect([symbolIn(board, unitFor(board, '', metric)), hasUnits(board)]).toEqual(['V', false])
    expect(baseOf(board, 5100, metric)).toBeCloseTo(5.1, 9)
    // whatever the planner is set to
    expect([baseOf(accuracy, 1.5, imperial), unitFor(accuracy, '', imperial)!.key, decimalsIn(accuracy, unitFor(accuracy, '', imperial))]).toEqual([1.5, 'ft', 2])
    // kilometers, as a long way
    expect([baseOf(range, 2.5, imperial), unitFor(range, '', imperial)!.key]).toEqual([2500, 'mi'])
  })
  it('one can have a unit of its own by default', () => {
    const fpm = value('verticalspeed_fpm'), own = unitFor(fpm, '', metric)!
    expect([own.key, unitFor(fpm, 'm/s', metric)!.key]).toEqual(['ft/min', 'm/s'])
    expect(fromBase(own, baseOf(fpm, 500, metric))).toBeCloseTo(500, 6)
  })
  it('time in minutes and seconds is seconds', () => {
    const t = value('timeInAirMinSec')
    expect([baseOf(t, 4.05, metric), valueText(t, baseOf(t, 4.05, metric), unitFor(t, '', metric), 0)]).toEqual([245, '4:05'])
  })
  it('some are names or words', () => {
    const fix = value('gpsstatus'), armed = value('armed')
    expect([3, 6, 12].map((n) => valueText(fix, n, undefined, 0))).toEqual(['3D Fix', 'RTK Fixed', '12'])
    expect([isMeasure(fix), armed.yesNo, valueText(armed, 1, undefined, 0), valueText(armed, baseOf(armed, false, metric), undefined, 0), value('mode').text]).toEqual([false, true, 'Yes', 'No', true])
  })
  it('numbered ones are named by their number', () => {
    expect(['battery_voltage2', 'battery_remainmin', 'ch9out', 'vibeclip0'].map((n) => value(n).label)).toEqual(['Battery 2 Voltage', 'Battery Time Left', 'Servo 9', 'IMU 1 Clipping'])
    expect([baseOf(value('battery_remainmin3'), 2, metric), value('esc3_temp').quantity]).toEqual([120, 'temperature'])
    // centimeters
    expect(baseOf(value('rangefinder2'), 123, metric)).toBeCloseTo(1.23, 9)
  })
  it('a radio’s report has a group of its own, and what the radio doesn’t know is a dash', () => {
    const link = allValues(none).filter((v) => v.group === 'Radio Link')
    expect(link).toHaveLength(26)
    expect(link.slice(0, 3).map((v) => [v.label, v.symbol])).toEqual([['Uplink LQ', '%'], ['Uplink MAVLink LQ', '%'], ['Uplink RSSI 1', 'dBm']])
    expect([NaN, -62].map((n) => valueText(value('mlrs_rssi_up1'), n, undefined, 0))).toEqual(['--', '-62'])
    expect([valueText(value('mlrs_antenna_tx'), 3, undefined, 0), value('mlrs_mode').text, valueText(value('mlrs_frequency1'), baseOf(value('mlrs_frequency1'), 915e6, metric), undefined, 1)]).toEqual(['1 + 2', true, '915.0'])
  })
  it('others are known by their label', () => {
    expect(value('magfield')).toMatchObject({ label: 'Mag Field', quantity: 'none', group: 'Sensors' })
  })
  it('what can’t be shown is none', () => {
    expect(['nothing_like_this', 'Location', 'message', ''].map(valueOf)).toEqual([undefined, undefined, undefined, undefined])
  })
  it('all are listed by group', () => {
    const all = allValues(none), groups = all.map((v) => v.group).filter((g, i) => i === 0 || all[i - 1]!.group !== g)
    expect(all.length).toBeGreaterThan(300)
    expect([all[0]!.group, all[0]!.name]).toEqual(['Position', 'alt'])
    expect([all.some((v) => v.name === 'mode'), all.some((v) => v.name.startsWith('customfield'))]).toEqual([true, false])
    // a group's values are together
    expect(new Set(groups).size).toBe(groups.length)
  })
  it('a vehicle’s own is found by its name', () => {
    expect(value(`${CUSTOM}MAV_TEMP`)).toMatchObject({ label: 'TEMP', group: 'Vehicle’s Own' })
    const names = new Map([['customfield3', 'MAV_TEMP']])
    expect([fieldOf(`${CUSTOM}MAV_TEMP`, names), fieldOf(`${CUSTOM}MAV_OTHER`, names), fieldOf('alt', names)]).toEqual(['customfield3', undefined, 'alt'])
    expect(allValues(names).some((v) => v.name === `${CUSTOM}MAV_TEMP`)).toBe(true)
  })
})

describe('tiles', () => {
  it('levels are cautions and warnings', () => {
    const levels = (t: Partial<DashboardTile>, ...values: number[]) => values.map((v) => levelOf(tileOf('alt', t), v))
    expect(levels({ alert: 'Below', caution: 30, warning: 20 }, 50, 25, 10, NaN)).toEqual(['normal', 'caution', 'warning', 'normal'])
    expect(levels({ alert: 'Above', caution: 100, warning: 120 }, 90, 110, 130)).toEqual(['normal', 'caution', 'warning'])
    expect(levels({ caution: 1, warning: 2 }, 5)).toEqual(['normal'])
    // a level left empty is none
    expect(levels({ alert: 'Above', caution: 100, warning: NaN }, 50, 150)).toEqual(['normal', 'caution'])
  })
  it('a bar goes from its start to its end', () => {
    expect([5, 15, 25, NaN].map((v) => barPart(tileOf('alt', { bar: true, barFrom: 10, barTo: 20 }), v))).toEqual([0, 0.5, 1, 0])
  })
  it('are kept and read back', () => {
    const tiles = [
      tileOf('alt', { label: 'AGL', unit: 'ft', decimals: 1, color: 'orange', bar: true, barTo: 120, trend: true, alert: 'Above', caution: 100, warning: 120 }),
      tileOf('mode'), tileOf('current', { alert: 'Above', caution: NaN, warning: 40 }),
    ]
    expect(readTiles(writeTiles(tiles))).toEqual(tiles)
    expect([readTiles('[]'), readTiles('not tiles'), readTiles(''), readTiles(undefined)]).toEqual([[], undefined, undefined, undefined])
  })
  it('none starts as a gauge; one that is made one is kept so', () => {
    expect(defaults.some((t) => t.gauge)).toBe(false)
    expect(writeTiles(defaults)).not.toContain('Gauge')
    const tiles = [tileOf('verticalspeed', { gauge: true, barFrom: -10, barTo: 10 })]
    expect(readTiles(writeTiles(tiles))).toEqual(tiles)
  })
  it('Reset gives them the colors asked for, and else those they start with', () => {
    expect(resetTiles({})).toEqual(defaults)
    const tiles = resetTiles({ default: '', wp_dist: '#C8F031' })
    expect(tiles.map((t) => ({ ...t, color: '' }))).toEqual(defaults.map((t) => ({ ...t, color: '' })))
    expect(tiles.filter((t) => t.color).map((t) => [t.value, t.color])).toEqual([['wp_dist', '#C8F031']])
  })
  it('are read as TP writes them', () => {
    const text = '[{"Value":"current","Label":"","Unit":"","Decimals":-1,"Color":"#FF8080","Bar":true,"BarFrom":0.0,"BarTo":60.0,"Trend":true,"Alert":"Above","Caution":"NaN","Warning":40.0}]'
    expect(readTiles(text)).toEqual([tileOf('current', { color: '#FF8080', bar: true, barTo: 60, trend: true, alert: 'Above', caution: NaN, warning: 40 })])
    expect(JSON.parse(writeTiles(readTiles(text)!))).toEqual(JSON.parse(text))
  })
  it('the kept ones come first, then the dashboard before, then those it starts with', () => {
    const old = { dashboardItem0: '0|0|alt|Alt|White|0|1|0|0|0|100' }
    expect(loadTiles({ [SETTING]: writeTiles([tileOf('mode')]), ...old }, metric).map((t) => t.value)).toEqual(['mode'])
    expect(loadTiles(old, metric).map((t) => t.value)).toEqual(['alt'])
    expect(loadTiles({}, metric)).toBe(defaults)
  })
  it('are added, removed and moved, those between moving up', () => {
    const list = ['a', 'b', 'c', 'd'].map((v) => tileOf(v)), names = (t: readonly DashboardTile[]) => t.map((x) => x.value).join('')
    expect([names(moveTile(list, 0, 2)), names(moveTile(list, 3, 1)), names(moveTile(list, 1, 1)), names(removeTile(list, 1)), names(insertTile(list, 9, tileOf('e')))]).toEqual(['bcad', 'adbc', 'abcd', 'acd', 'abcde'])
  })

  const labeled = [
    'battery_voltage|Bat Voltage (V)', 'current|Bat Current (Amps)', 'watts|Bat Watts', 'battery_usedmah|Bat used (mah)', 'battery_mahperkm|Bat efficiency (mah/km)', 'airspeed|AirSpeed (kts)',
    'groundspeed|GroundSpeed (kts)', 'verticalspeed|Vertical Speed (kts)', 'alt|Altitude (ft)', 'yaw|Heading (°)', 'timeInAirMinSec|Time in Air (min.sec)', 'distTraveled|Dist Traveled (ft)',
    'DistToHome|Dist to Home (ft)', 'wp_dist|Dist to WP (ft)', 'rxrssi|RX Rssi',
  ]
  // each in a color of its own, but one left white
  const left = (rssi = '0|0|50|100') => labeled.map((a, i) => `${Math.floor(i / 5)}|${i % 5}|${a}|${a.startsWith('rxrssi') ? 'White' : '#FFFF80'}|0.00|1|0|0|0|100|${a.startsWith('rxrssi') ? rssi : '0|0|50|100'}`).reverse()
  it('a dashboard left as it started gets the new ones, in the colors it had them', () => {
    // this planner's own before warned of a weak RC RSSI from the start
    for (const old of [left(), left('1|0|15|30')]) {
      const tiles = fromOld(old, imperial)!
      expect(tiles.map((t) => ({ ...t, color: '' }))).toEqual(defaults.map((t) => ({ ...t, color: '' })))
      // white is none, and the new ones have theirs
      for (const [i, t] of tiles.entries()) expect(t.color, t.value).toBe(t.value === 'rxrssi' ? '' : t.value === 'timeInAir' || t.value === 'battery_whperkm' ? defaults[i]!.color : '#FFFF80')
    }
  })
  it('a changed one is kept as it showed', () => {
    const tiles = fromOld([
      // in feet, though the planner has meters, colored by levels: red under 50 ft, yellow under 100 ft
      '0|1|alt|Height|Red|0.0|3.2808399|0|1|0|400|1|0|50|100',
      // red over 100 %, yellow over 80 %
      '0|0|battery_remaining|Bat Remaining (%)|White|0|1|0|0|0|100|1|100|80|0',
      // a value there is no more
      '1|0|gone_now|Gone|White|0.00|1|0|0|0|100',
      // as it was before it kept colors, with a clock
      '1|1|timeInAir|Time in Air (sec)|White|mm\\:ss|1|0|0|0|100',
    ], metric)!
    expect(tiles).toHaveLength(3)
    expect(tiles[0]).toMatchObject({ value: 'battery_remaining', label: '', decimals: -1, alert: 'Above', warning: 100, caution: 80, color: '' })
    // one decimal more than feet have
    expect(tiles[1]).toMatchObject({ value: 'alt', label: 'Height', color: 'Red', unit: 'ft', decimals: 1, bar: false, gauge: true, barFrom: 0, alert: 'Below' })
    expect([tiles[1]!.barTo, tiles[1]!.warning, tiles[1]!.caution].map((v) => +v.toFixed(6))).toEqual([400, 50, 100].map((v) => +(v / FEET).toFixed(6)))
    expect(tiles[2]).toMatchObject({ value: 'timeInAir', unit: '', decimals: -1, color: '' })
  })
  it('this planner’s own unit and trend of a tile are kept', () => {
    const [alt, speed, volt] = fromOld(['0|0|alt|Altitude (m)|#0080c0|0|1|0|0|0|100|0|0|50|100|ft|1', '0|1|airspeed||White|0.00|1|0|0|0|100|0|0|50|100|kts', '0|2|battery_voltage||White|0.00|1|0|0|0|100|0|0|50|100|ft|1'], metric)!
    expect([alt!.unit, alt!.trend, speed!.unit, speed!.trend, volt!.unit, volt!.trend]).toEqual(['ft', true, 'kn', false, '', true])
  })
  it('chosen decimals are kept, and the unit’s own are none', () => {
    const decimals = (format: string) => fromOld([`0|0|groundspeed|GroundSpeed (m/s)|White|${format}|1|0|0|0|100`], metric)![0]!.decimals
    expect([decimals('0.000'), decimals('0.0')]).toEqual([3, -1])
  })
  it('no old tiles are none', () => {
    expect([[], ['broken'], ['0|0|gone_now|Gone|White|0.00|1|0|0|0|100']].map((old) => fromOld(old, metric))).toEqual([undefined, undefined, undefined])
  })
  it('colors are read as HTML has them', () => {
    expect([readColor('#FFFF80'), readColor('LightSteelBlue'), readColor(''), readColor('not a color')]).toEqual([[255, 255, 128], [176, 196, 222], undefined, undefined])
    expect([...COLORS, ...defaults.map((t) => t.color)].every((c) => readColor(c))).toBe(true)
  })
  it('one added takes a color', () => {
    // a value of the tiles it starts with, its color there; another, the first color no tile has, whatever its name is written as
    expect([colorFor('alt', []), colorFor('battery_remaining', [tileOf('alt', { color: 'blue' }), tileOf('yaw', { color: '#FFFF00' })])]).toEqual(['#0080C0', 'Pink'])
  })
  it('a color is made to read', () => {
    const dark: Rgb = [0x2d, 0x2e, 0x30], pale: Rgb = [255, 255, 128]
    expect(readableOn(pale, dark)).toEqual(pale)
    // pale yellow on white is darkened, blue on a dark card lightened, just enough
    for (const [color, back] of [[pale, [255, 255, 255]], [[0, 0, 255], dark]] as [Rgb, Rgb][]) {
      const c = contrast(readableOn(color, back), back)
      expect(c).toBeGreaterThanOrEqual(3)
      expect(c).toBeLessThan(3.6)
    }
  })
})
