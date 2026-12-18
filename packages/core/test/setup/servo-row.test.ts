/** TP ServoRowTests.cs, and the test's path over time. */
import { expect, it } from 'vitest'
import { center, findOffset, isMotorFunction, pathAt, spread, testPath } from '../../src/setup/servo-row.ts'

const r = (min: number, trim: number, max: number) => ({ min, trim, max })
it.each([[1100, 1500, 1900, 400], [1500, 1500, 1500, 0], [1100, 1550, 1900, undefined], [1900, 1500, 1100, undefined], [400, 1500, 2600, undefined]])(
  'FindsWhetherItIsEven %i %i %i', (min, trim, max, offset) => expect(findOffset(r(min, trim, max))).toBe(offset))
it.each([[1100, 1550, 1900, 1150, 1950], [1000, 1000, 2000, 500, 1500], [1900, 1500, 1100, 1100, 1900], [800, 2300, 2400, 2100, 2500]])(
  'CentersItsRangeOnTrim %i %i %i', (min, trim, max, lo, hi) => {
    const c = center(r(min, trim, max))
    expect(c).toEqual(r(lo, trim, hi))
    expect(findOffset(c)).toBe(hi - trim)
  })
it('SpreadsNoFartherThanBothCanBe', () => expect([spread(1500, 5000), spread(1500, -5)]).toEqual([r(500, 1500, 2500), r(1500, 1500, 1500)]))

it('holds min, trim and max for 3 s, and sweeps from trim to max, to min and back in 4 s', () => {
  expect([0, 2999, 3000].map((t) => pathAt(testPath(r(1100, 1500, 1900), 'Max'), t))).toEqual([1900, 1900, undefined])
  const sweep = testPath(r(1100, 1500, 1900), 'Sweep')
  expect([0, 500, 1000, 2000, 3000, 3999, 4000].map((t) => pathAt(sweep, t))).toEqual([1500, 1700, 1900, 1500, 1100, 1500, undefined])
  expect(pathAt(testPath(r(1000, 1000, 2000), 'Sweep'), 2000)).toBe(2000)
})
it('leaves motors to Motor Setup', () => expect([70, 31, 33, 85, 160, 179, 4, 51, 94].map(isMotorFunction)).toEqual([true, true, true, true, true, true, false, false, false]))
