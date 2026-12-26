import { useState, type ReactNode } from 'react'
import { Button } from '../components/Button.tsx'
import { ask } from '../components/dialogs.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Select, type Option } from '../components/Select.tsx'
import type { JoyButton } from '@tgcs/core/joystick/config.ts'
import { functionName, withDefaults } from '@tgcs/core/joystick/functions.ts'
import { About, Setting } from '../setup/pages/mandatory/parts.tsx'

export interface Choices { modes: readonly string[]; mounts: readonly Option<number>[] }
/** What a button's function is set to: TP Joy_ChangeMode, Joy_Do_Set_Relay, Joy_Do_Repeat_Servo, Joy_Button_axis and the rest. */
export const editButton = (b: JoyButton, choices: Choices): Promise<JoyButton | null> => ask((done) => <ButtonDialog first={withDefaults(b)} choices={choices} onDone={done} />)

type P = 'p1' | 'p2' | 'p3' | 'p4'
function ButtonDialog({ first, choices, onDone }: { first: JoyButton; choices: Choices; onDone(b: JoyButton | null): void }) {
  const [b, setB] = useState(first)
  const number = (name: string, p: P, min: number, max: number, unit?: string, step = 1, shift = 0) => (
    <Setting name={name}><NumberField aria-label={name} value={b[p] + shift} min={min} max={max} step={step} unit={unit} width={120} onChange={(v) => setB((old) => ({ ...old, [p]: v - shift }))} /></Setting>
  )
  // relays count from 0 in a command
  const relay = number('Relay', 'p1', 1, 16, undefined, 1, 1), servo = number('Servo', 'p1', 1, 32)
  const pulse = (name: string, p: P) => number(name, p, 800, 2200, 'µs', 10)
  const held = (n: number) => <>{pulse('While not held', 'p1')}{pulse('While held', 'p2')}<About>For every channel whose axis is Custom {n}.</About></>
  const bodies: Partial<Record<JoyButton['function'], ReactNode>> = {
    ChangeMode: <Setting name="Mode"><Select label="Mode" value={b.mode} options={[...new Set([...choices.modes, ...(b.mode ? [b.mode] : [])])].map((m) => ({ value: m, label: m }))} width={200} onChange={(mode) => setB({ ...b, mode })} /></Setting>,
    Mount_Mode: <Setting name="Mode"><Select label="Mode" value={Math.trunc(b.p1)} options={choices.mounts} width={220} onChange={(p1) => setB({ ...b, p1 })} /></Setting>,
    Do_Set_Relay: <>{relay}<About>It is on while the button is held, and off once it is let go.</About></>,
    Do_Repeat_Relay: <>{relay}{number('How many times', 'p2', 1, 100)}{number('Each takes', 'p3', 1, 100, 's')}</>,
    Do_Set_Servo: <>{servo}{pulse('Goes to', 'p2')}</>,
    Do_Repeat_Servo: <>{servo}{pulse('Goes to', 'p2')}{number('How many times', 'p3', 1, 100)}{number('Each takes', 'p4', 1, 100, 's')}<About>It goes there and back to its trim.</About></>,
    Button_axis0: held(1), Button_axis1: held(2),
  }
  return (
    <Dialog
      title={functionName(b.function)} width={380} onClose={() => onDone(null)}
      footer={<><Button variant="primary" onClick={() => onDone(b)}>OK</Button><Button onClick={() => onDone(null)}>Cancel</Button></>}
    >
      <div className="col g8">{bodies[b.function]}</div>
    </Dialog>
  )
}
