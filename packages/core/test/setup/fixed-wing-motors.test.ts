/** TP FixedWingMotorsTests.cs. */
import { expect, it } from 'vitest'
import { assignTwin, findWingMotors, formatBorrowed, moveWingMotor, NONE, parseBorrowed, THROTTLE, THROTTLE_LEFT, THROTTLE_RIGHT, throttlePwm } from '../../src/setup/fixed-wing-motors.ts'

const AILERON = 4, ELEVATOR = 19
const names = (f: [number, number][]) => findWingMotors(new Map(f)).map((m) => `${m.name}=${m.servo}`).join(', ')
it('OneThrottleOutputIsTheMotor', () => expect(names([[1, AILERON], [2, ELEVATOR], [3, THROTTLE], [4, 21]])).toBe('Motor=3'))
it('NoMotorOutputIsNoMotor', () => expect(names([[1, AILERON], [2, 0]])).toBe(''))
it('TwoThrottleOutputsAreLettered', () => expect(names([[5, THROTTLE], [1, AILERON], [3, THROTTLE]])).toBe('Motor A=3, Motor B=5'))
it('LeftAndRightComeFirstByName', () => {
  expect(names([[2, THROTTLE_RIGHT], [3, THROTTLE_LEFT], [4, THROTTLE]])).toBe('Left motor=3, Right motor=2, Motor A=4')
  expect(names([[1, THROTTLE_LEFT], [2, THROTTLE_RIGHT], [3, THROTTLE_LEFT], [4, THROTTLE_RIGHT]])).toBe('Left motor A=1, Left motor B=3, Right motor A=2, Right motor B=4')
})
it('PwmRunsFromMinToMaxOrBackWhenReversed', () =>
  expect([throttlePwm(1000, 2000, false, 0), throttlePwm(1000, 2000, false, 5), throttlePwm(1000, 2000, false, 150), throttlePwm(1000, 2000, true, 0), throttlePwm(1000, 2000, true, 5), throttlePwm(1000, 2000, false, -10)])
    .toEqual([1000, 1050, 2000, 2000, 1950, 1000]))
it('MovingAMotorSwapsTheOutputsFunctions', () => {
  expect([...moveWingMotor(3, THROTTLE, 1, AILERON)]).toEqual([[3, AILERON], [1, THROTTLE]])
  expect([...moveWingMotor(3, THROTTLE_LEFT, 6, NONE)]).toEqual([[3, NONE], [6, THROTTLE_LEFT]])
  expect([...moveWingMotor(0, THROTTLE, 6, NONE)]).toEqual([[6, THROTTLE]])
})
it('TwinsAreSetLeftAndRightByWhichTurned', () => {
  const a = { name: 'a', servo: 3, function: THROTTLE }, b = { name: 'b', servo: 4, function: THROTTLE }
  expect([...assignTwin(a, b, true)]).toEqual([[3, THROTTLE_LEFT], [4, THROTTLE_RIGHT]])
  expect([...assignTwin(a, b, false)]).toEqual([[3, THROTTLE_RIGHT], [4, THROTTLE_LEFT]])
})
it('BorrowedOutputsRoundTrip', () => {
  const functions = new Map([[3, THROTTLE_LEFT], [4, THROTTLE_RIGHT]])
  expect(parseBorrowed(formatBorrowed(7, functions))).toEqual({ sysid: 7, functions })
  for (const s of [null, '7:', 'x:3=70', '7:3=']) expect(parseBorrowed(s)).toBeUndefined()
})
