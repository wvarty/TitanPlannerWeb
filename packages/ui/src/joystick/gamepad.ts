/**
 * The browser's gamepad as the joystick TP gets from DirectInput, so that configurations saved in TP fit.
 * Chromium gives a pad it knows its "standard" layout, and any other its HID usages in order, from 0x30: X, Y, Z, Rx, Ry,
 * Rz, Slider, Dial, Wheel, Hat (device/gamepad/raw_input_gamepad_device_win.cc, gamepad_device_mac.mm).
 */
import type { Axis } from '@tpn/core/joystick/config.ts'
import type { Reading } from '@tpn/core/joystick/engine.ts'

export interface Pad {
  id: string
  index: number
  mapping: string
  axes: readonly number[]
  buttons: readonly { pressed: boolean; value: number }[]
}
/** "T-Flight Hotas X (Vendor: 044f Product: b108)": the name alone, which is what TP calls it. */
export const padName = (id: string): string => id.replace(/\s*\((?:[^()]*\bVendor: \w+ Product: \w+|XInput STANDARD GAMEPAD|STANDARD GAMEPAD)\)\s*$/, '').trim() || id
/** The pads by name; a second one of the same name gets a number. */
export function padsByName<P extends Pad>(pads: readonly (P | null)[]): Map<string, P> {
  const out = new Map<string, P>()
  for (const p of pads) {
    if (!p) continue
    const name = padName(p.id)
    let free = name
    for (let n = 2; out.has(free); n++) free = `${name} (${n})`
    out.set(free, p)
  }
  return out
}

const STANDARD: readonly [Axis, string][] = [['X', 'Left stick, across'], ['Y', 'Left stick, up and down'], ['Rx', 'Right stick, across'], ['Ry', 'Right stick, up and down'], ['Slider1', 'Left trigger'], ['Slider2', 'Right trigger'], ['Z', 'Both triggers']]
const RAW: readonly [Axis, string][] = [
  ['X', 'X'], ['Y', 'Y'], ['Z', 'Z'], ['Rx', 'X rotation'], ['Ry', 'Y rotation'], ['Rz', 'Z rotation'], ['Slider1', 'Slider'], ['Slider2', 'Dial'],
  ['VX', 'Wheel'], ['VY', 'Axis 10'], ['VZ', 'Axis 11'], ['VRx', 'Axis 12'], ['VRy', 'Axis 13'], ['VRz', 'Axis 14'], ['AX', 'Axis 15'], ['AY', 'Axis 16'],
]
const HAT = 9
/** A pad's buttons in DirectInput's order, where the triggers are no buttons and the D-pad is the hat; those follow. */
const ORDER = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 16, 17, 6, 7, 12, 13, 14, 15]

const isStandard = (p: Pad) => p.mapping === 'standard'
/** Linux has a hat as two axes of its own. */
const hasHat = (p: Pad, linux: boolean) => isStandard(p) ? p.buttons.length > 15 : !linux && p.axes.length > HAT
export function padAxes(p: Pad, linux = false): { axis: Axis; name: string }[] {
  const list = isStandard(p) ? STANDARD.slice(0, p.buttons.length > 7 ? 7 : 4) : RAW.slice(0, p.axes.length).filter((_, i) => linux || i !== HAT)
  return [...list.map(([axis, name]) => ({ axis, name })), ...(hasHat(p, linux) ? [{ axis: 'Hatud1' as const, name: isStandard(p) ? 'D-pad' : 'Hat' }] : [])]
}

const full = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 65535)
const wide = (v: number) => full((v + 1) / 2)
/** -1 is up, each 2/7 more an eighth of a turn; let go, it is out of the range. */
const hatAngle = (v: number) => (v >= -1.05 && v <= 1.05 ? (Math.round(((v + 1) * 7) / 2) % 8) * 45 : -1)

export function readPad(p: Pad, linux = false): Reading {
  const axes: Reading['axes'] = {}
  const on = (i: number) => p.buttons[i]?.pressed ?? false
  if (!isStandard(p)) {
    RAW.forEach(([axis], i) => {
      const v = p.axes[i]
      if (v !== undefined && (linux || i !== HAT)) axes[axis] = wide(v)
    })
    return { axes, hat: hasHat(p, linux) ? hatAngle(p.axes[HAT]!) : -1, buttons: p.buttons.map((b) => b.pressed) }
  }
  const left = p.buttons[6]?.value ?? 0, right = p.buttons[7]?.value ?? 0
  Object.assign(axes, { X: wide(p.axes[0] ?? 0), Y: wide(p.axes[1] ?? 0), Rx: wide(p.axes[2] ?? 0), Ry: wide(p.axes[3] ?? 0) })
  if (p.buttons.length > 7) Object.assign(axes, { Slider1: full(left), Slider2: full(right), Z: wide(left - right) })
  const x = Number(on(15)) - Number(on(14)), y = Number(on(12)) - Number(on(13))
  return {
    axes, hat: x === 0 && y === 0 ? -1 : (Math.round((Math.atan2(x, y) * 180) / Math.PI) + 360) % 360,
    buttons: [...ORDER.filter((i) => i < p.buttons.length).map(on), ...p.buttons.slice(18).map((b) => b.pressed)],
  }
}
