import { describe, expect, it } from 'vitest'
import { emptyConfig, noButton, type Axis, type JoyButton, type JoyChannel } from '../../src/joystick/config.ts'
import { expo, JoystickEngine, mostMovedAxis, type Reading } from '../../src/joystick/engine.ts'
import { describeButton, functionInfo, withDefaults } from '../../src/joystick/functions.ts'
import { buttonFunctions } from '../../src/joystick/config.ts'

const none = () => undefined
const engine = (channels: Record<number, Partial<JoyChannel>>, buttons: Partial<JoyButton>[] = [], o = { elevons: false, manual: false }) => {
  const c = emptyConfig()
  for (const [n, ch] of Object.entries(channels)) c.channels[Number(n)] = { axis: 'None', reverse: false, expo: 0, ...ch }
  buttons.forEach((b, i) => (c.buttons[i] = { ...noButton, ...b }))
  return new JoystickEngine(c, o)
}
const at = (axes: Reading['axes'], hat = -1, buttons: boolean[] = []): Reading => ({ axes, hat, buttons })

describe('channels: TP pickchannel', () => {
  it('goes from the least to the most pulse, by the vehicle\'s range where it is known', () => {
    const e = engine({ 1: { axis: 'X' }, 2: { axis: 'Y', reverse: true }, 5: { axis: 'Z' } })
    expect(e.channels(at({ X: 0, Y: 0, Z: 65535 }), none).slice(0, 5)).toEqual([1000, 2000, null, null, 2000])
    const param = (n: string) => ({ RC1_MIN: 1100, RC1_MAX: 1900, RC1_TRIM: 1400 })[n]
    expect([0, 32768, 65535].map((X) => e.channels(at({ X, Y: 0, Z: 0 }), param)[0])).toEqual([1100, 1400, 1900])
  })
  it('the throttle\'s middle is halfway, whatever its trim', () => {
    const e = engine({ 3: { axis: 'Z' } })
    expect(e.channels(at({ Z: 32768 }), (n) => ({ RC3_MIN: 1000, RC3_MAX: 2000, RC3_TRIM: 1000 })[n])[2]).toBe(1500)
  })
  it('Pass is the trim, Ignored 65535, and a channel without an axis is left alone', () => {
    const e = engine({ 1: { axis: 'Pass', expo: 50, reverse: true }, 2: { axis: 'UINT16_MAX' } })
    expect(e.channels(at({}), (n) => ({ RC1_MIN: 1100, RC1_MAX: 1900, RC1_TRIM: 1400 })[n])).toEqual([1400, 65535, ...Array<null>(16).fill(null)])
  })
  it('manual control is -1000 to 1000', () => {
    const e = engine({ 1: { axis: 'X' }, 3: { axis: 'Z' } }, [], { elevons: false, manual: true })
    expect(e.channels(at({ X: 0, Z: 65535 }), none).slice(0, 3)).toEqual([-1000, null, 1000])
  })
  it('expo bends it between its middle and its ends: TP Expo', () => {
    expect([-500, -250, 0, 250, 500].map((v) => expo(v, 40, 1000, 2000, 1500))).toEqual([1000, 1350, 1500, 1650, 2000])
    expect(expo(250, -40, 1000, 2000, 1500)).toBe(1850)
  })
  it('elevons are the two axes together', () => {
    const e = engine({ 1: { axis: 'X' }, 2: { axis: 'Y' } }, [], { elevons: true, manual: false })
    expect(e.channels(at({ X: 65535, Y: 32768 }), none).slice(0, 2)).toEqual([1250, 1750])
    expect(e.channels(at({ X: 32768, Y: 65535 }), none).slice(0, 2)).toEqual([1750, 1750])
    e.config.channels[1]!.reverse = true
    expect(e.channels(at({ X: 32768, Y: 65535 }), none).slice(0, 2)).toEqual([1250, 1750])
  })
  it('a hat that is held moves its channel, and it stays where it got to', () => {
    const e = engine({ 5: { axis: 'Hatud1' }, 6: { axis: 'Hatlr2' } })
    for (let i = 0; i < 30; i++) e.channels(at({}, 45), none)
    const [up, right] = e.channels(at({}, -1), none).slice(4, 6)
    expect([up, right]).toEqual([1728, 1728])
    for (let i = 0; i < 300; i++) e.channels(at({}, 180), none)
    expect(e.channels(at({}), none).slice(4, 6)).toEqual([1000, 1728])
    e.channels(at({}, 0), none)
    // off its end at once
    expect(e.channels(at({}), none)[4]).toBeGreaterThan(1000)
  })
  it('Custom 1 is one value while its button is held and another while not, from the start', () => {
    const e = engine({ 7: { axis: 'Custom1' } }, [{ buttonno: 2, function: 'Button_axis0', p1: 1100, p2: 1800 }])
    const read = (down: boolean) => {
      const r = at({}, -1, [false, false, down])
      const c = e.channels(r, none)[6]
      e.pressed(r)
      return c
    }
    expect([read(false), read(true), read(true), read(false)].map((v) => Math.round(v! / 10) * 10)).toEqual([1100, 1800, 1800, 1100])
  })
})

describe('buttons: TP getButtonState', () => {
  it('count once each way, for every slot that has them, and not when held from the start', () => {
    const e = engine({}, [{ buttonno: 0, function: 'Arm' }, { buttonno: 1, function: 'Do_Set_Relay' }, { buttonno: 1, function: 'TakeOff' }])
    const did = (a: boolean, b: boolean) => e.pressed(at({}, -1, [a, b])).map((p) => `${p.slot.function} ${p.down}`)
    expect(did(true, false)).toEqual([])
    expect(did(true, true)).toEqual(['Do_Set_Relay true', 'TakeOff true'])
    expect(did(false, true)).toEqual(['Arm false'])
    expect(did(true, false)).toEqual(['Arm true', 'Do_Set_Relay false', 'TakeOff false'])
  })
  it('every function has a name, and is described', () => {
    expect(functionInfo.map((f) => f.function).sort()).toEqual([...buttonFunctions].sort())
    const of = (b: Partial<JoyButton>) => describeButton({ ...noButton, ...b })
    expect(of({ function: 'ChangeMode' })).toBe('Not set yet')
    expect(of({ function: 'Do_Set_Relay', p1: 0 })).toBe('Relay 1')
    expect(of({ function: 'Do_Repeat_Servo', p1: 9, p2: 1700, p3: 1, p4: 2 })).toBe('Servo 9 to 1700, once, 2 s each')
    expect(describeButton(withDefaults({ ...noButton, function: 'Button_axis0' }))).toBe('1000, and 2000 while held')
  })
})

it('the axis that moved most: TP MostMovedAxis', () => {
  const travel = (o: Partial<Record<Axis, number>>) => new Map(Object.entries(o).map(([k, v]) => [k as Axis, { min: 0, max: v }]))
  expect(mostMovedAxis(travel({ X: 17000, Y: 40000, Hatud1: 9000 }), 16000)).toBe('Y')
  expect(mostMovedAxis(travel({ X: 15000, Hatud1: 9000 }), 16000)).toBe('Hatud1')
  expect(mostMovedAxis(travel({ X: 15000 }), 16000)).toBe('None')
})
