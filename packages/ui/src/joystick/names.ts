import type { Axis } from '@tgcs/core/joystick/config.ts'
import type { Option } from '../components/Select.tsx'

/** What manual control has in a channel's place: the sticks of ArduSub. */
export const manualName = (channel: number): string => ['Forward, pitch', 'Sideways, roll', 'Up, throttle', 'Turn, yaw'][channel - 1] ?? 'Not sent'

const SPECIAL: readonly Option<Axis>[] = [
  { value: 'None', label: 'None', hint: 'Left to the transmitter' },
  ...([['Pass', 'Trim', "The channel's trim, always"], ['Custom1', 'Custom 1', 'Set by a button'], ['Custom2', 'Custom 2', 'Set by a button'], ['UINT16_MAX', 'Ignored', '65535 is sent']] as const)
    .map(([value, label, hint]) => ({ value, label, hint, group: 'Not moved by a stick' })),
]
const HATS: readonly (readonly [Axis, string])[] = [['Hatud1', ', up/down'], ['Hatlr2', ', left/right']]
const all: readonly Axis[] = ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz', 'Slider1', 'Slider2', 'Hatud1', 'Hatlr2', 'ARx', 'ARy', 'ARz', 'AX', 'AY', 'AZ', 'FRx', 'FRy', 'FRz', 'FX', 'FY', 'FZ', 'VRx', 'VRy', 'VRz', 'VX', 'VY', 'VZ']
const plain: Partial<Record<Axis, string>> = { Slider1: 'Slider 1', Slider2: 'Slider 2', Hatud1: 'Hat, up/down', Hatlr2: 'Hat, left/right' }

/** The axes to choose from: this joystick's, those no stick moves, and the rest, which another joystick may have. */
export function axisOptions(own: readonly { axis: Axis; name: string }[]): Option<Axis>[] {
  const mine: Option<Axis>[] = own.flatMap((a): Option<Axis>[] => a.axis === 'Hatud1' ? HATS.map(([value, end]) => ({ value, label: a.name + end })) : [{ value: a.axis, label: a.name, ...(a.name !== a.axis && { hint: plain[a.axis] ?? a.axis }) }])
  const has = new Set(mine.map((o) => o.value))
  return [
    SPECIAL[0]!, ...mine.map((o) => ({ ...o, group: "This joystick's" })), ...SPECIAL.slice(1),
    ...all.filter((a) => !has.has(a)).map((a) => ({ value: a, label: plain[a] ?? a, group: "Other joysticks'" })),
  ]
}
export const hatName = (degrees: number): string => degrees < 0 ? 'Centered' : ['Up', 'Up right', 'Right', 'Down right', 'Down', 'Down left', 'Left', 'Up left'][Math.round(degrees / 45) % 8]!
