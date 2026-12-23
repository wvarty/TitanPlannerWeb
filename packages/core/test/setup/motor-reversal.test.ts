import { describe, expect, it } from 'vitest'
import { canReverse, commandsAreOn, isReversed, onDShot, reversal, withReversed } from '../../src/setup/motor-reversal.ts'

const of = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, value]) => [k, { value, type: 6 }]))

// MissionPlannerTests/Utilities/MotorReversalTests.cs
describe('MotorReversal', () => {
  it("firmware without the mask can't", () => {
    expect(canReverse(of({ SERVO_BLH_MASK: 0 }))).toBe(false)
    expect(isReversed(of({}), 1)).toBe(false)
    expect(canReverse(of({ SERVO_BLH_RVMASK: 0 }))).toBe(true)
  })
  it('reads a bit for each output', () => {
    const p = of({ SERVO_BLH_RVMASK: 0b1001 })
    expect([0, 1, 2, 3, 4, 5, 33].map((s) => isReversed(p, s))).toEqual([false, true, false, false, true, false, false])
  })
  it('setting one leaves the others', () => {
    expect(withReversed(0b1001, 2, true)).toBe(0b1011)
    expect(withReversed(0b1011, 1, false)).toBe(0b1010)
    expect(withReversed(0b1010, 1, false)).toBe(0b1010)
  })
  it('output 32 is the sign', () => {
    const least = -(2 ** 31)
    expect(withReversed(0, 32, true)).toBe(least)
    expect(withReversed(least, 1, true)).toBe(least + 1)
    expect(withReversed(least + 1, 32, false)).toBe(1)
    expect(isReversed(of({ SERVO_BLH_RVMASK: least }), 32)).toBe(true)
    expect(isReversed(of({ SERVO_BLH_RVMASK: least }), 1)).toBe(false)
  })
  it("a copter's motors go by their PWM type", () => {
    for (const [types, on] of [[[4, 5, 6, 7], true], [[0, 1, 2, 3, 8, 9], false]] as const) for (const t of types) expect(onDShot(of({ MOT_PWM_TYPE: t }), 1, true, false), `${t}`).toBe(on)
    expect(onDShot(of({ MOT_PWM_TYPE: 5 }), 0, true, false)).toBe(false)
  })
  it("a quadplane's do in hover, its forward motor doesn't", () => {
    expect(onDShot(of({ Q_M_PWM_TYPE: 6 }), 5, true, false)).toBe(true)
    expect(onDShot(of({ Q_M_PWM_TYPE: 6 }), 3, false, false)).toBe(false)
  })
  it("a rover's types are numbered apart", () => {
    expect([4, 5, 8, 9].map((t) => onDShot(of({ MOT_PWM_TYPE: t }), 1, true, true))).toEqual([false, true, true, false])
  })
  it('any output by the BLHeli mask', () => {
    const p = of({ SERVO_BLH_MASK: 0b100, SERVO_BLH_OTYPE: 5 })
    expect([2, 3].map((s) => onDShot(p, s, false, false))).toEqual([false, true])
    expect(onDShot(of({ SERVO_BLH_MASK: 0b100, SERVO_BLH_OTYPE: 1 }), 3, false, false)).toBe(false)
  })
  it('the commands are on for any ESC type but None', () => {
    expect([1, 2, 3, 4].every((v) => commandsAreOn(of({ SERVO_DSHOT_ESC: v })))).toBe(true)
    expect([of({}), of({ SERVO_DSHOT_ESC: 0 })].some(commandsAreOn)).toBe(false)
  })
  it('writes the commands on before the mask, and only to reverse', () => {
    const p = of({ SERVO_BLH_RVMASK: 1, SERVO_DSHOT_ESC: 0 })
    expect(reversal(p, 2, true)).toEqual([{ name: 'SERVO_DSHOT_ESC', value: 1 }, { name: 'SERVO_BLH_RVMASK', value: 3 }])
    expect(reversal(p, 1, false)).toEqual([{ name: 'SERVO_BLH_RVMASK', value: 0 }])
    expect(reversal(of({ SERVO_BLH_RVMASK: 0, SERVO_DSHOT_ESC: 2 }), 1, true)).toEqual([{ name: 'SERVO_BLH_RVMASK', value: 1 }])
  })
})
