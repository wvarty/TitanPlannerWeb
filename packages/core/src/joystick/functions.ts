/** What a joystick's button can do, in words: TP Joystick/ButtonFunctions.cs. */
import type { ButtonFunction, JoyButton } from './config.ts'

export interface FunctionInfo { function: ButtonFunction; group: string; name: string; about?: string }
const held = (n: number) => `For a channel whose axis is Custom ${n}: one value while the button is held, another while it isn't`
export const functionInfo: readonly FunctionInfo[] = [
  { group: 'Flight', function: 'ChangeMode', name: 'Change the flight mode' },
  { group: 'Flight', function: 'Arm', name: 'Arm' },
  { group: 'Flight', function: 'Disarm', name: 'Disarm' },
  { group: 'Flight', function: 'TakeOff', name: 'Take off', about: 'In Guided mode: a copter to 2 m, the others to 20 m' },
  { group: 'Relays and servos', function: 'Do_Set_Relay', name: 'Relay on while held', about: 'Turns it on as the button is pressed, and off as it is let go' },
  { group: 'Relays and servos', function: 'Do_Repeat_Relay', name: 'Switch a relay over and over' },
  { group: 'Relays and servos', function: 'Do_Set_Servo', name: 'Move a servo' },
  { group: 'Relays and servos', function: 'Do_Repeat_Servo', name: 'Move a servo back and forth' },
  { group: 'Camera and gimbal', function: 'Digicam_Control', name: 'Take a picture' },
  { group: 'Camera and gimbal', function: 'Mount_Mode', name: 'Gimbal mode' },
  { group: 'Camera and gimbal', function: 'Mount_Control_0', name: 'Center the gimbal' },
  { group: 'Camera and gimbal', function: 'Gimbal_pnt_track', name: 'Track what the gimbal looks at' },
  { group: 'Camera and gimbal', function: 'Toggle_Pan_Stab', name: 'Pan stabilization on or off' },
  { group: 'Channels', function: 'Button_axis0', name: 'Set Custom 1', about: held(1) },
  { group: 'Channels', function: 'Button_axis1', name: 'Set Custom 2', about: held(2) },
]
export const functionName = (f: ButtonFunction): string => functionInfo.find((i) => i.function === f)!.name

const withSettings = new Set<ButtonFunction>(['ChangeMode', 'Mount_Mode', 'Do_Set_Relay', 'Do_Repeat_Relay', 'Do_Set_Servo', 'Do_Repeat_Servo', 'Button_axis0', 'Button_axis1'])
export const hasSettings = (f: ButtonFunction): boolean => withSettings.has(f)

/** What to start from where a function's settings are not set yet. TP JoyButtonDialog.Or. */
export function withDefaults(b: JoyButton): JoyButton {
  const or = (v: number, first: number) => (v === 0 ? first : v)
  switch (b.function) {
    case 'Do_Repeat_Relay': return { ...b, p2: or(b.p2, 1), p3: or(b.p3, 1) }
    case 'Do_Set_Servo': return { ...b, p1: or(b.p1, 1), p2: or(b.p2, 1500) }
    case 'Do_Repeat_Servo': return { ...b, p1: or(b.p1, 1), p2: or(b.p2, 1500), p3: or(b.p3, 1), p4: or(b.p4, 1) }
    case 'Button_axis0': case 'Button_axis1': return { ...b, p1: or(b.p1, 1000), p2: or(b.p2, 2000) }
    default: return b
  }
}

const num = (n: number) => String(Number(n.toFixed(2)))
/** What a button's function is set to, or that it isn't yet; empty for one with nothing to set. */
export function describeButton(b: JoyButton, mountMode: (n: number) => string | undefined = () => undefined): string {
  const none = 'Not set yet'
  // they count from 0 in a command, and from 1 everywhere else
  const relay = `Relay ${Math.trunc(b.p1) + 1}`
  const times = (n: number, seconds: number) => `, ${n === 1 ? 'once' : `${num(n)} times`}, ${num(seconds)} s each`
  switch (b.function) {
    case 'ChangeMode': return b.mode || none
    case 'Mount_Mode': return mountMode(Math.trunc(b.p1)) ?? num(b.p1)
    case 'Do_Set_Relay': return relay
    case 'Do_Repeat_Relay': return b.p2 === 0 ? none : relay + times(b.p2, b.p3)
    case 'Do_Set_Servo': return b.p1 === 0 ? none : `Servo ${num(b.p1)} to ${num(b.p2)}`
    case 'Do_Repeat_Servo': return b.p1 === 0 ? none : `Servo ${num(b.p1)} to ${num(b.p2)}${times(b.p3, b.p4)}`
    case 'Button_axis0': case 'Button_axis1': return b.p1 === 0 && b.p2 === 0 ? none : `${num(b.p1)}, and ${num(b.p2)} while held`
    default: return ''
  }
}
