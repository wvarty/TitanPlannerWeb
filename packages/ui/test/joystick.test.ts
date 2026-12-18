import { describe, expect, it } from 'vitest'
import { padAxes, padName, padsByName, readPad, type Pad } from '../src/joystick/gamepad.ts'
import { axisOptions, hatName } from '../src/joystick/names.ts'

const up = { pressed: false, value: 0 }, down = { pressed: true, value: 1 }
const pad = (p: Partial<Pad>): Pad => ({ id: 'Stick', index: 0, mapping: '', axes: [], buttons: [], ...p })

describe('the browser\'s gamepads as TP\'s joysticks', () => {
  it('are known by their name alone, as in TP\'s files', () => {
    expect(padName('T-Flight Hotas X (Vendor: 044f Product: b108)')).toBe('T-Flight Hotas X')
    expect(padName('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('Xbox Wireless Controller')
    expect(padName('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('Xbox 360 Controller')
    expect(padName('Stick (left)')).toBe('Stick (left)')
    const two = [pad({ index: 0 }), null, pad({ index: 2 })]
    expect([...padsByName(two)].map(([n, p]) => [n, p.index])).toEqual([['Stick', 0], ['Stick (2)', 2]])
  })
  it('axes are 0 to 65535, in the order of their HID usages', () => {
    const p = pad({ axes: [-1, 0, 1, 0.5, 0, 0, -1, 0, 0, 9 / 7] })
    expect(readPad(p)).toMatchObject({ axes: { X: 0, Y: 32768, Z: 65535, Rx: 49151, Slider1: 0 }, hat: -1 })
    expect(padAxes(p).map((a) => a.axis)).toEqual(['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz', 'Slider1', 'Slider2', 'VX', 'Hatud1'])
  })
  it('a hat goes round in eighths, and is an axis of its own on Linux', () => {
    const at = (v: number) => readPad(pad({ axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, v] })).hat
    expect([-1, -5 / 7, -3 / 7, 1 / 7, 1, 9 / 7, 3.28].map(at)).toEqual([0, 45, 90, 180, 315, -1, -1])
    const linux = readPad(pad({ axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, -1] }), true)
    expect([linux.hat, linux.axes.VY]).toEqual([-1, 0])
  })
  it('one with the standard layout has its triggers as axes, its D-pad as the hat, and its buttons as DirectInput numbers them', () => {
    const buttons = Array.from({ length: 17 }, () => up)
    buttons[7] = down
    buttons[12] = down
    buttons[15] = down
    buttons[8] = down
    const r = readPad(pad({ mapping: 'standard', axes: [0, -1, 1, 0], buttons }))
    expect(r).toMatchObject({ axes: { X: 32768, Y: 0, Rx: 65535, Ry: 32768, Slider1: 0, Slider2: 65535, Z: 0 }, hat: 45 })
    // "back" is button 7, counted from 1, as in Windows
    expect(r.buttons.flatMap((b, i) => (b ? [i] : []))).toEqual([6, 12, 13, 16])
    expect([r.buttons.length, readPad(pad({ mapping: 'standard', axes: [0, 0, 0, 0], buttons: buttons.slice(0, 4) })).axes.Z]).toEqual([17, undefined])
  })
})
it('the axes to choose from are this joystick\'s, then the rest, each once', () => {
  const o = axisOptions([{ axis: 'X', name: 'X' }, { axis: 'Hatud1', name: 'Hat' }])
  expect(o.slice(0, 5).map((x) => [x.value, x.label])).toEqual([['None', 'None'], ['X', 'X'], ['Hatud1', 'Hat, up/down'], ['Hatlr2', 'Hat, left/right'], ['Pass', 'Trim']])
  expect(new Set(o.map((x) => x.value)).size).toBe(o.length)
  expect([-1, 0, 45, 270, 315].map(hatName)).toEqual(['Centered', 'Up', 'Up right', 'Left', 'Up left'])
})
