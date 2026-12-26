import { describe, expect, it, test } from 'vitest'
import { messageByName, type FieldDef } from '@tgcs/core/mavlink/payload.ts'
import { componentName, dateText, fieldKeyName, fieldKeyTitle, fieldsOf, fieldValues, formatBandwidth, formatField, formatRate, isGraphable, isText, matches } from '../src/fly/inspector/fields.ts'
import { csvName, csvOf, graphUnits, keptPoints, makeGraph, roomFor, smoothChoice, timeTicks } from '../src/fly/inspector/graph.ts'
import { derivative, holdRange, linearFit, movingAverage, summarize, graphNumber, onLeastSteps, valueSteps } from '../src/fly/inspector/series-analysis.ts'

const field = (message: string, name: string): FieldDef => {
  const f = fieldsOf(messageByName(message)!).find((x) => x.name === name)
  if (!f) throw new Error(`${message} has no ${name}`)
  return f
}

describe('SeriesAnalysisTests', () => {
  test('AMovingAverageIsCenteredAndNarrowsAtTheEnds', () => expect(movingAverage([1, 2, 3, 4, 5], 3)).toEqual([1.5, 2, 3, 4, 4.5]))
  test('AWindowOfOneLeavesTheReadings', () => expect(movingAverage([3, -1, 7], 1)).toEqual([3, -1, 7]))
  test('AMovingAverageSkipsGapsAndKeepsThem', () => expect(movingAverage([1, NaN, 3], 3)).toEqual([1, NaN, 3]))
  test('AMovingAverageOnlyUsesTheCount', () => expect(movingAverage([2, 4], 5)).toEqual([3, 3]))
  test('TheDerivativeIsTheChangePerSecond', () => expect(derivative([0, 0.5, 1.5], [10, 11, 9])).toEqual([NaN, 2, -2]))
  // from the first reading, the one kept at that time
  test('TheDerivativeSkipsReadingsAtTheSameTime', () => expect(derivative([0, 0, 1], [0, 5, 3])).toEqual([NaN, NaN, 3]))
  test('TheDerivativeStepsOverGaps', () => expect(derivative([0, 1, 2], [0, NaN, 4])).toEqual([NaN, NaN, 2]))
  test('TheBestFitOfALineIsThatLine', () => {
    const fit = linearFit([0, 1, 2, 3], [1, 3, 5, 7])!
    expect(fit.slope).toBeCloseTo(2, 9)
    expect(fit.intercept).toBeCloseTo(1, 9)
  })
  test('TheBestFitGoesThroughTheMiddleOfNoise', () => {
    const fit = linearFit([0, 1, 2, 3], [1, -1, 1, -1])!
    expect(fit.slope).toBeCloseTo(-0.4, 9)
    expect(fit.intercept).toBeCloseTo(0.6, 9)
  })
  test('TheBestFitHoldsForLargeTimes', () => expect(linearFit([1e9, 1e9 + 1, 1e9 + 2], [5, 5.5, 6])!.slope).toBeCloseTo(0.5, 6))
  test('NoBestFitWithoutTwoTimes', () => {
    expect(linearFit([1], [2])).toBeUndefined()
    expect(linearFit([1, 1], [2, 3])).toBeUndefined()
    expect(linearFit([1, 2], [2, NaN])).toBeUndefined()
  })
  test('AnAxisOfReadingsARoundingErrorApartIsAStepEitherSide', () => {
    expect(onLeastSteps(12.6, 12.600000000000001)).toEqual([12.599, 12.601])
    expect(onLeastSteps(0.0024, 0.0031)).toEqual([0.002, 0.004])
    // ends on steps stay where they are
    expect(onLeastSteps(12.599, 12.6)).toEqual([12.599, 12.6])
  })
  test('AValueHasThreeDecimalsAtMost', () => {
    expect([0.0028031, 123456.78949, -0.0001, 12.600000000000001, -2.5, 1e21, NaN].map(graphNumber)).toEqual(['0.003', '123456.789', '0', '12.6', '-2.5', '1e+21', 'NaN'])
    // half a thousandth goes away from zero, on either side
    expect([0.0625, -0.0625].map(graphNumber)).toEqual(['0.063', '-0.063'])
    // and no step of the axis needs more
    expect(valueSteps.every((s) => Number(graphNumber(s)) === s)).toBe(true)
  })
  test('ASummaryHasTheLastLowestHighestMeanAndDeviation', () => {
    const s = summarize([2, 4, NaN, 4, 4, 5, 5, 7, 9])
    expect(s).toMatchObject({ count: 8, last: 9, min: 2, max: 9 })
    expect(s.mean).toBeCloseTo(5, 9)
    expect(s.stdDev).toBeCloseTo(Math.sqrt(32 / 7), 9)
  })
  test('TheAxisIsHeldWhileTheReadingsStayInIt', () => {
    expect(holdRange(10, 20, 11, 19)).toEqual([10, 20])
    expect(holdRange(10, 20, 10, 15)).toEqual([10, 20])
  })
  test('TheAxisWidensForReadingsBeyondIt', () => expect(holdRange(10, 20, 12, 22)).toEqual([10, 22]))
  test('TheAxisTakesTheReadingsWhenTheyMoveFarAway', () => expect(holdRange(10, 20, 100, 110)).toEqual([100, 110]))
  test('TheAxisNarrowsWhenTheReadingsUseUnderHalfOfIt', () => expect(holdRange(10, 20, 14, 16)).toEqual([14, 16]))
  test('NothingHeldTakesTheReadings', () => {
    expect(holdRange(0, 0, 1, 2)).toEqual([1, 2])
    expect(holdRange(NaN, 5, 1, 2)).toEqual([1, 2])
  })
  test('ASummaryOfNothingHasNoValues', () => expect(summarize([NaN])).toMatchObject({ count: 0, mean: NaN, stdDev: 0 }))
})

describe('MAVLinkFieldsTests', () => {
  test('ANumberIsItsValueAndUnits', () => {
    const roll = field('ATTITUDE', 'roll')
    expect(formatField(roll, { roll: 0.5 })).toBe('0.5')
    expect(fieldValues(roll, { roll: 0.5 })).toEqual([0.5])
    expect(roll.units).toBe('rad')
  })
  test('WhatCanBeGraphedIsKnownFromTheFieldsType', () => {
    expect(isGraphable(field('ATTITUDE', 'roll'))).toBe(true)
    expect(isGraphable(field('ESC_TELEMETRY_1_TO_4', 'temperature'))).toBe(true)
    expect(isGraphable(field('PARAM_VALUE', 'param_id'))).toBe(false)
    expect(isGraphable(field('FILE_TRANSFER_PROTOCOL', 'payload'))).toBe(false)
  })
  test('TextIsReadToItsEndAndNotGraphed', () => {
    const f = field('PARAM_VALUE', 'param_id'), data = { param_id: 'RATE_RLL_P\0\0' }
    expect(isText(f)).toBe(true)
    expect(formatField(f, data)).toBe('RATE_RLL_P')
    expect(fieldValues(f, data)).toBeUndefined()
  })
  test('AnArrayIsALinePerElement', () => {
    const f = field('BATTERY_STATUS', 'voltages'), voltages = Array.from({ length: 10 }, (_, i) => (i + 1) * 1000)
    expect(fieldValues(f, { voltages })).toEqual(voltages)
    expect(formatField(f, { voltages })).toMatch(/^1000, 2000, 3000/)
  })
  test('APayloadIsListedInPartAndNotGraphed', () => {
    const f = field('FILE_TRANSFER_PROTOCOL', 'payload'), data = { payload: Array<number>(251).fill(0) }
    expect(fieldValues(f, data)).toBeUndefined()
    expect(formatField(f, data)).toMatch(/… \(251\)$/)
  })
  test('UnixTimeIsADate', () => expect(formatField(field('SYSTEM_TIME', 'time_unix_usec'), { time_unix_usec: 1700000000000000n })).toBe('2023-11-14 22:13:20.000 UTC'))
  test('AGraphIsTitledByItsFieldAndSender', () => {
    const key = { vehicle: 'x/1/1', sysid: 1, compid: 1, msgid: 30, message: 'ATTITUDE', field: 'roll' }
    expect(fieldKeyName(key)).toBe('ATTITUDE.roll')
    expect(fieldKeyTitle(key)).toBe('ATTITUDE.roll, System 1, Comp 1 AUTOPILOT1')
    expect(fieldKeyTitle({ ...key, compid: 99 })).toBe(`ATTITUDE.roll, System 1, Comp 99${componentName(99) ? ` ${componentName(99)}` : ''}`)
    expect(componentName(1)).toBe('AUTOPILOT1')
  })
})

describe('inspector values', () => {
  it('has 7 digits of a float, as .NET writes it, and all of a whole number', () => {
    expect(formatField(field('ATTITUDE', 'roll'), { roll: Math.fround(0.1) })).toBe('0.1')
    expect(formatField(field('ATTITUDE', 'roll'), { roll: Math.fround(1.23456e-7) })).toBe('1.23456E-07')
    expect(formatField(field('GLOBAL_POSITION_INT', 'lat'), { lat: -277654321 })).toBe('-277654321')
    expect(formatField(field('SYSTEM_TIME', 'time_unix_usec'), { time_unix_usec: 0n })).toBe('0')
    expect(formatField(field('ATTITUDE', 'roll'), undefined)).toBe('')
  })
  it('writes rates and bandwidth as TP does', () => {
    expect(formatRate(9.96)).toBe('10.0 Hz')
    expect(formatBandwidth(0)).toBe('0 B/s')
    expect(formatBandwidth(999)).toBe('999 B/s')
    expect(formatBandwidth(1000)).toBe('1.0 kB/s')
  })
  it('lists fields by name, in ordinal order', () => {
    expect(fieldsOf(messageByName('ATTITUDE')!).map((f) => f.name)).toEqual(['pitch', 'pitchspeed', 'roll', 'rollspeed', 'time_boot_ms', 'yaw', 'yawspeed'])
  })
  it('finds a message by its name whole, or by its fields those', () => {
    const fields = fieldsOf(messageByName('ATTITUDE')!)
    expect(matches('ATTITUDE', fields, 'attit')).toBe(fields)
    expect(matches('ATTITUDE', fields, ' ROLL ')!.map((f) => f.name)).toEqual(['roll', 'rollspeed'])
    expect(matches('ATTITUDE', fields, 'volt')).toBeUndefined()
    expect(matches('ATTITUDE', fields, '')).toBe(fields)
  })
})

describe('graph', () => {
  const at = (s: number, ...values: number[]) => ({ time: 1_700_000_000_000 + s * 1000, values })
  const plain = { window: 1, bestFit: false, derivative: false }
  it('is a line for each element, with what is missing as a gap', () => {
    const g = makeGraph('volt', [at(0, 1, 5), at(1, 2), at(2, NaN, 7)], plain)
    expect(g.lines.map((l) => l.name)).toEqual(['volt[0]', 'volt[1]'])
    expect(g.lines.map((l) => l.raw)).toEqual([[1, 2, null], [5, null, 7]])
    expect([g.min, g.max]).toEqual([1, 7])
  })
  it('sums up the readings, not their average', () => {
    const g = makeGraph('roll', [at(0, 0), at(1, 3), at(2, 0)], { ...plain, window: 5 })
    expect(g.lines[0]!.smooth).toEqual([1, 1, 1])
    expect(g.lines[0]!.stats.map((s) => `${s.name} ${s.value}`)).toEqual(['Last 0', 'Lowest 0', 'Highest 3', 'Mean 1', 'Std dev 1.732'])
  })
  it('fits the rate of change when that is what is shown', () => {
    const g = makeGraph('alt', [at(0, 0), at(1, 1), at(2, 4), at(3, 9)], { window: 1, bestFit: true, derivative: true })
    expect(g.lines[0]!.raw).toEqual([null, 1, 3, 5])
    expect(g.lines[0]!.stats.at(-1)).toEqual({ name: 'Slope', value: '+2/s' })
    expect(g.lines[0]!.fit![0]).toBeNull()
    expect(g.lines[0]!.fit![3]).toBeCloseTo(5, 9)
  })
  it('has nothing to say of no readings', () => expect(makeGraph('roll', [], plain)).toMatchObject({ x: [], lines: [] }))
  it('names the units of a rate', () => expect([graphUnits('rad', false), graphUnits('rad', true), graphUnits('', true)]).toEqual(['rad', 'rad/s', 'per second']))
  it('keeps the settings in their limits', () => {
    expect([keptPoints(1), keptPoints(250.9), keptPoints(1e9)]).toEqual([10, 250, 20000])
    expect([smoothChoice(-1), smoothChoice(2), smoothChoice(9)]).toEqual([0, 2, 3])
  })
  it('leaves room around the readings, and around one value', () => {
    expect(roomFor(0, 10)).toEqual([-0.5, 10.5])
    expect(roomFor(0, 0)).toEqual([-0.1, 0.1])
    expect(roomFor(Infinity, -Infinity)).toEqual([0, 1])
    // a battery's 12.6 V, in the middle of two steps of the axis
    expect(roomFor(12.6, 12.600000000000001)).toEqual([12.599, 12.601])
  })
  it('marks whole times, 8 at most', () => {
    expect(timeTicks(100.5, 106)).toEqual([101, 102, 103, 104, 105, 106])
    expect(timeTicks(0, 100)).toEqual([0, 15, 30, 45, 60, 75, 90])
    // on the hour of a clock half an hour off
    expect(timeTicks(0, 18000, 1800)).toEqual([1800, 5400, 9000, 12600, 16200])
    expect(timeTicks(0, 86400).length).toBeLessThanOrEqual(9)
  })
  it('saves the readings with their times', () => {
    const t = new Date(2026, 11, 14, 0, 55, 1, 5).getTime()
    expect(dateText(t, false)).toBe('2026-12-14 00:55:01.005')
    expect(csvOf('x', [{ time: t, values: [1.5, NaN] }])).toBe('time,x[0],x[1]\r\n2026-12-14 00:55:01.005,1.5,\r\n')
    expect(csvName('ATTITUDE.roll', t)).toBe('ATTITUDE.roll 2026-12-14 00-55-01.csv')
  })
})
