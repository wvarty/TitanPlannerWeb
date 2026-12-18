import { describe, expect, it } from 'vitest'
import { holds, reading, readingNames } from '../../src/warnings/conditions.ts'
import { defaultText, formatWarnings, isOver, newWarning, parseWarnings, sayText, WarningEngine, type Warning } from '../../src/warnings/warnings.ts'
import { displayUnits } from '../../src/util/units.ts'

const SI = displayUnits()
const make = (w: Partial<Warning>): Warning => ({ ...newWarning(), condition: 'LT', ...w })
const from = (values: Record<string, unknown>) => (name: string) => values[name]

// as .NET's XmlSerializer writes TP's List<CustomWarning>
const file = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<ArrayOfCustomWarning xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <CustomWarning>
    <Child>
      <Name>armed</Name>
      <Warning>1</Warning>
      <type>SpeakAndText</type>
      <RepeatTime>0</RepeatTime>
      <ConditionType>EQ</ConditionType>
      <Text>WARNING: {name} is {value}</Text>
    </Child>
    <Name>battery_voltage</Name>
    <Warning>21.6</Warning>
    <type>SpeakAndText</type>
    <RepeatTime>30</RepeatTime>
    <ConditionType>LT</ConditionType>
    <Text>Battery &lt; {warning} &amp; falling</Text>
  </CustomWarning>
  <CustomWarning>
    <Name>airspeed</Name>
    <Warning>12</Warning>
    <type>Coloring</type>
    <color>OrangeRed</color>
    <RepeatTime>0</RepeatTime>
    <ConditionType>GTEQ</ConditionType>
    <Text />
  </CustomWarning>
</ArrayOfCustomWarning>`

describe('conditions', () => {
  it.each([['NONE', [false, false, false]], ['LT', [true, false, false]], ['LTEQ', [true, true, false]], ['EQ', [false, true, false]], ['GT', [false, false, true]], ['GTEQ', [false, true, true]], ['NEQ', [true, false, true]]] as const)('%s', (type, expected) => {
    expect([1, 2, 3].map((v) => holds(v, type, 2))).toEqual(expected)
  })
  it('compares in the units shown', () => {
    const read = from({ alt: 100, airspeed: 10, armed: true, mode: 'Auto', battery_voltage: Math.fround(22.2) })
    const feet = displayUnits({ altunits: 'Feet', speedunits: 'knots' })
    expect(reading(read, 'alt', feet)).toBeCloseTo(328.084, 3)
    expect(reading(read, 'airspeed', feet)).toBeCloseTo(19.43844, 4)
    expect(reading(read, 'armed', feet)).toBe(1)
    expect(reading(read, 'battery_voltage', SI)).toBe(22.2)
    expect(reading(read, 'mode', SI)).toBeUndefined()
    expect(reading(read, 'nothing', SI)).toBeUndefined()
    expect(readingNames).toContain('armed')
    expect(readingNames).not.toContain('mode')
  })
})
describe('warnings.xml', () => {
  it('reads what TP wrote', () => {
    expect(parseWarnings(file)).toEqual([
      { name: 'battery_voltage', condition: 'LT', limit: 21.6, type: 'SpeakAndText', color: 'NoColor', repeat: 30, text: 'Battery < {warning} & falling', and: { name: 'armed', condition: 'EQ', limit: 1, type: 'SpeakAndText', color: 'NoColor', repeat: 0, text: defaultText } },
      { name: 'airspeed', condition: 'GTEQ', limit: 12, type: 'Coloring', color: 'OrangeRed', repeat: 0, text: '' },
    ])
  })
  it('writes the same file', () => {
    expect(formatWarnings(parseWarnings(file)).replaceAll('\r\n', '\n')).toBe(file.slice(1))
    expect(parseWarnings(formatWarnings([]))).toEqual([])
  })
  it('refuses another file', () => {
    expect(() => parseWarnings('<ArrayOfCheckListItem />')).toThrow()
    expect(() => parseWarnings('nothing of the kind')).toThrow()
  })
})
describe('WarningEngine', () => {
  it('says it, and again after its time', () => {
    const e = new WarningEngine()
    e.list = [make({ name: 'battery_remaining', limit: 20, text: '{name} at {value} of {warning}, {else}', repeat: 10 })]
    const low = from({ battery_remaining: 15.456 })
    expect(e.check(low, SI, 0).say).toEqual(['battery_remaining at 15.46 of 20, {else}'])
    expect(e.check(low, SI, 9_999).say).toEqual([])
    expect(e.check(low, SI, 10_000).say).toHaveLength(1)
    expect(e.check(from({ battery_remaining: 80 }), SI, 60_000).say).toEqual([])
  })
  it('does not speak over itself when it repeats after 0 s', () => {
    const e = new WarningEngine()
    e.list = [make({ limit: 20, text: 'Battery', repeat: 0 })]
    const low = from({ battery_remaining: 15 })
    expect([0, 250, 500, 1000, 1500, 1750].map((t) => e.check(low, SI, t).say.length)).toEqual([1, 0, 0, 0, 1, 0])
  })
  it('a second condition that does not hold does not use up the time', () => {
    const e = new WarningEngine()
    e.list = [make({ limit: 20, repeat: 60, and: make({ name: 'armed', condition: 'EQ', limit: 1 }) })]
    expect(e.check(from({ battery_remaining: 10, armed: false }), SI, 0).say).toEqual([])
    expect(e.check(from({ battery_remaining: 10, armed: true }), SI, 250).say).toHaveLength(1)
  })
  it('one that cannot be read does not stop those after it', () => {
    const e = new WarningEngine()
    e.list = [make({ name: 'mode' }), make({ name: 'gone' }), make({ limit: 20 })]
    expect(e.check(from({ battery_remaining: 10, mode: 'Auto' }), SI, 0).say).toHaveLength(1)
  })
  it('colors while the condition holds, the last that does', () => {
    const e = new WarningEngine()
    const paint = (limit: number, color: Warning['color']) => make({ type: 'Coloring', name: 'battery_voltage', limit, color, repeat: 10 })
    e.list = [paint(23, 'Yellow'), paint(21, 'Red')]
    expect(e.check(from({ battery_voltage: 22 }), SI, 0).colors).toEqual({ battery_voltage: 'Yellow' })
    expect(e.check(from({ battery_voltage: 22 }), SI, 250).colors).toEqual({ battery_voltage: 'Yellow' })
    expect(e.check(from({ battery_voltage: 20 }), SI, 500).colors).toEqual({ battery_voltage: 'Red' })
    expect(e.check(from({ battery_voltage: 24 }), SI, 750).colors).toEqual({})
  })
  it('an edit of one leaves the others their time; another vehicle starts anew', () => {
    const e = new WarningEngine()
    const a = make({ limit: 20, text: 'A' }), b = make({ limit: 20, text: 'B' })
    const low = from({ battery_remaining: 1 })
    e.list = [a, b]
    expect(e.check(low, SI, 0).say).toEqual(['A', 'B'])
    e.list = [{ ...a }, { ...b, text: 'C' }]
    expect(e.check(low, SI, 250).say).toEqual(['C'])
    e.reset()
    expect(e.check(low, SI, 500).say).toEqual(['A', 'C'])
  })
  it('without a vehicle nothing holds', () => {
    expect(isOver(make({ limit: 20 }), () => undefined, SI)).toBe(false)
    expect(sayText(make({ text: 'cost $& {value}' }), from({ battery_remaining: 3 }), SI)).toBe('cost $& 3')
  })
})
