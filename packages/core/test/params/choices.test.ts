import { expect, it } from 'vitest'
import { optionOf, parseChoices } from '../../src/params/choices.ts'

it('shows the option a REAL32 stands for, not the one below: 29 is Landing Gear, 28 Gripper', () => {
  const { all } = parseChoices('27:Parachute,28:Gripper,29:Landing Gear', false)!
  expect([optionOf(all, 28.999998), optionOf(all, 29), optionOf(all, Math.fround(28.0000019)), optionOf(all, 77)]).toEqual([29, 29, 28, 77])
  expect(optionOf([{ value: 0.5 }, { value: 1 }], 0.5)).toBe(0.5)
})
