/** The TitanLRS transmitter a simulated vehicle is flown through (services sitl/radio.ts): with the options of a start. */
import type { ReactNode } from 'react'
import { RADIO_POWERS, radioDefaults, type RadioOptions } from '@tgcs/core/propagation/radio-link.ts'
import { Card, Checkbox, Select } from '../components/index.ts'
import { readSetting, useSetting } from '../stores/index.ts'

const KEYS = { on: 'SITL_Radio', power: 'SITL_RadioPower' } as const
const d = radioDefaults
/** What was chosen last, where it can be used: a settings file can have anything. */
const usable = (power: number): number => RADIO_POWERS.find(([mw]) => mw === power)?.[0] ?? d.power
export const radioAtStart = (): RadioOptions | undefined =>
  readSetting(KEYS.on, true) ? { power: usable(readSetting(KEYS.power, d.power)) } : undefined

const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="kv"><span className="k">{name}</span>{children}</div>

export function RadioOptionsCard() {
  const [on, setOn] = useSetting(KEYS.on, true), [power, setPower] = useSetting(KEYS.power, d.power)
  return (
    <Card title="Radio Link">
      <Line name="On"><Checkbox label="Radio link on" tip="Connects through a simulated TitanLRS TX at 900 MHz over UDP. RSSI, LQ and SNR follow the distance from home. Not for a swarm" checked={on} onChange={setOn} /></Line>
      <Line name="RF power"><Select label="RF power" onCard width={96} value={usable(power)} onChange={setPower} options={RADIO_POWERS.map(([mw]) => ({ value: mw as number, label: `${mw} mW` }))} /></Line>
    </Card>
  )
}
