/** Ports TP ParamChoicesTests.cs; the orders and the tree are ConfigRawParams.cs's. */
import { describe, expect, it } from 'vitest'
import { MAV_PARAM_TYPE } from '../../src/mavlink/generated/enums.ts'
import { listChoices, nameOfValue, numberText, parseChoices, toggleBit } from '../../src/params/choices.ts'
import { evaluate } from '../../src/params/expression.ts'
import { compareVersions, versionOf } from '../../src/params/version.ts'
import { compareNames, compareNatural, paramTree, sortEnables, writeOrder, type ParamNode } from '../../src/params/names.ts'

describe('ParamChoicesTests', () => {
  it('AnOptionIsNamed', () => {
    const c = parseChoices('-1:Auto,0:Disabled,1:ICE: Throttle,0.8:Default', false)!
    expect([0, -1, 1, 0.8, 7].map((v) => nameOfValue(c, v))).toEqual(['Disabled', 'Auto', 'ICE: Throttle', 'Default', undefined])
    expect(listChoices(c)).toBe('-1: Auto, 0: Disabled, 1: ICE: Throttle, 0.8: Default')
    expect(numberText(c, 0.8)).toBe('0.8')
  })
  it('shows a bit by what it adds to the value: TP ABitIsShownByWhatItAdds', () => {
    const bits = parseChoices('0:GPS, 1:Baro, 3:Compass, 31:Last', true)!
    expect([0, 3, 31].map((b) => numberText(bits, b))).toEqual(['1', '8', '2147483648'])
    expect(listChoices(bits)).toBe('1: GPS, 2: Baro, 8: Compass, 2147483648: Last')
  })
  it('NothingListedIsNone', () => {
    expect(parseChoices('', true)).toBeUndefined()
    expect(parseChoices(undefined, false)).toBeUndefined()
  })
  it('TheBitsSetAreNamed', () => {
    const bits = parseChoices('0:GPS, 1:Baro, 3:Compass', true)!
    expect([0, 9, -1].map((v) => nameOfValue(bits, v))).toEqual(['None', 'GPS, Compass', 'GPS, Baro, Compass'])
  })
  it('ABitIsTurnedOverAsItsTypeHoldsIt', () => {
    const { INT8, INT32, REAL32 } = MAV_PARAM_TYPE
    expect([[1, 2, INT32], [5, 2, INT32], [127, 7, INT8], [-1, 7, INT8], [0, 31, INT32], [0, 31, REAL32], [16777216, 0, INT32]]
      .map(([v, b, t]) => toggleBit(v!, b!, t!))).toEqual([5, 1, -1, 127, -2147483648, 2147483648, 16777217])
  })
})

describe('the orders of names', () => {
  it('as a file has them, and with numbers by their size', () => {
    expect(['BATT2_MONITOR', 'BATT_MONITOR', 'BATTX', 'ACRO'].sort(compareNames)).toEqual(['ACRO', 'BATT_MONITOR', 'BATT2_MONITOR', 'BATTX'])
    expect(['SERIAL10_BAUD', 'SERIAL2_BAUD', 'SERIAL02_A', 'A1', 'A1B'].sort(compareNatural)).toEqual(['A1', 'A1B', 'SERIAL02_A', 'SERIAL2_BAUD', 'SERIAL10_BAUD'])
  })
  it('enables first and the system ID last', () => {
    expect(sortEnables(['B', 'Z_ENABLE', 'A', 'C_ENABLE'])).toEqual(['C_ENABLE', 'Z_ENABLE', 'A', 'B'])
    expect(writeOrder(['SYSID_THISMAV', 'B', 'Z_ENABLE', 'MAV_SYSID'])).toEqual({ first: ['Z_ENABLE', 'B'], systemIds: ['MAV_SYSID', 'SYSID_THISMAV'] })
  })
  it('in groups by what they start with', () => {
    const flat = (n: ParamNode): unknown => (n.children.length ? [n.text, ...n.children.map(flat)] : n.text)
    expect(flat(paramTree(['Q_PLT_Y_RATE_TC', 'Q_PLT_Y_RATE', 'Q_PLT_Y_EXPO', 'Q_ENABLE', 'ACRO', 'SERIAL1_BAUD', 'SERIAL1_PROTOCOL'])))
      .toEqual(['All', 'ACRO', ['Q', 'Q_ENABLE', ['Q_PLT', ['Q_PLT_Y', 'Q_PLT_Y_EXPO', 'Q_PLT_Y_RATE', 'Q_PLT_Y_RATE_TC']]], ['SERIAL1', 'SERIAL1_BAUD', 'SERIAL1_PROTOCOL']])
    expect(flat(paramTree([]))).toBe('All')
  })
})

describe('a typed value', () => {
  it('can be a sum', () => {
    expect(['5', '-1,5', '2*(3+4)', '2^3^2', '-2^2', '10/4', '7#4', 'sqrt(16)', 'max(1;3)', '1e3', '.5', '2*-3'].map(evaluate))
      .toEqual([5, -1.5, 14, 512, -4, 2.5, 3, 4, 3, 1000, 0.5, -6])
    expect(['', 'x', '1 2', '(1', '1+', 'constructor(1)'].map(evaluate)).toEqual(Array(6).fill(NaN))
    expect(evaluate('pi')).toBe(Math.PI)
  })
})

describe('versions: TP VersionDetection', () => {
  it.each([
    ['ArduCopter V4.6.0 (3fc7011a)', '4.6.0'], ['ArduPlane V4.5.7-beta1 (x)', '4.5.7'], ['ArduCopter V4.6.0-rc2', '4.6.0.2'], ['APM:Copter V3.2dev', '3.2.255'], ['ArduCopter V3.1b', '3.1.2'],
    ['PX4 AutoPilot', undefined],
  ])('%s', (text, version) => expect(versionOf(text)).toBe(version))
  it('are compared as numbers', () => {
    expect(compareVersions('4.10.0', '4.9.5')).toBeGreaterThan(0)
    expect(compareVersions('4.7', '4.7.0')).toBeLessThan(0)
    expect(compareVersions('4.6.0', '4.6.0')).toBe(0)
  })
})
