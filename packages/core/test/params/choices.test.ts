import { expect, it } from 'vitest'
import { nameOfValue, optionOf, parseChoices } from '../../src/params/choices.ts'

it('shows the option a REAL32 stands for, not the one below: 29 is Landing Gear, 28 Gripper', () => {
  const { all } = parseChoices('27:Parachute,28:Gripper,29:Landing Gear', false)!
  expect([optionOf(all, 28.999998), optionOf(all, 29), optionOf(all, Math.fround(28.0000019)), optionOf(all, 77)]).toEqual([29, 29, 28, 77])
  expect(optionOf([{ value: 0.5 }, { value: 1 }], 0.5)).toBe(0.5)
  // ACRO_RP_EXPO's 0.1 to 0.5, as a REAL32 holds them
  const expo = parseChoices('0:Disabled,0.1:Very Low,0.2:Low,0.3:Medium', false)!
  expect(expo.all.map((o) => optionOf(expo.all, Math.fround(o.value)))).toEqual([0, 0.1, 0.2, 0.3])
  expect(nameOfValue(expo, Math.fround(0.3))).toBe('Medium')
  // a whole number is matched as it is: an INT32's 16777217 is no 16777216
  expect(optionOf([{ value: 16777216 }, { value: 16777217 }], 16777217)).toBe(16777217)
})
