/** TP ConfigFlightModes.cs and its Layout. */
import { canBeSimple, isReceived, modeChannel, modeChannelParam, modeParam, modeRanges, parseOptions, positionOf, switchPlace, usualOptions } from '@tgcs/core/setup/channels.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { useState } from 'react'
import { Button, Card, Checkbox, Dialog } from '../../../components/index.ts'
import { ParamControl, ParamSelect, useMeta, useParamValue } from '../../../params/index.ts'
import { useParams, useSelectedVehicle, useSetting } from '../../../stores/index.ts'
import { useModes } from '../../../shell/modes.ts'
import { useDisplay } from '../../../stores/display.ts'
import { About, LinkTo, PulseBar, Setting, SetupPage, Table, Tr, usePulses } from './parts.tsx'

export default function Modes() {
  const v = useSelectedVehicle()
  return v ? <For v={v} /> : null
}
function For({ v }: { v: VehicleInfo }) {
  const params = useParams(), meta = useMeta(), modes = useModes(v), pulses = usePulses('in', 16), display = useDisplay(), [setting, setSetting] = useSetting('FlightModeUserParams', '')
  const [editing, setEditing] = useState<string>()
  const param = modeChannelParam(params), channel = modeChannel(params), pulse = channel > 0 ? pulses[channel - 1] : undefined, position = positionOf(pulse)
  const copter = v.firmware === 'ArduCopter2', simple = copter && !display.standardFlightModesOnly && params.has('SIMPLE')
  const options = setting === '' ? usualOptions : parseOptions(setting)
  const listOf = (name: string) => {
    const now = params.get(name) && Math.round(params.get(name)!.value)
    // Initialising is only the mode a plane starts in
    const all = v.firmware === 'PX4' ? meta(name)?.values?.all.map((o) => ({ value: o.value, label: o.name })) ?? [] : modes.filter((m) => !(v.firmware === 'ArduPlane' && m.id === 16)).map((m) => ({ value: m.id, label: m.name }))
    // it can be set to one that isn't listed, such as a quadplane's on a plane that isn't one
    return now === undefined || all.some((m) => m.value === now) ? all : [...all, { value: now, label: meta(name)?.values?.all.find((o) => o.value === now)?.name ?? `Mode ${now}` }]
  }
  const heads = ['#', 'PWM', 'Mode', ...(simple ? ['Simple Mode', 'Super Simple Mode'] : [])]
  const there = options.filter((o) => params.has(o))
  return (
    <SetupPage title="Flight Modes">
      <div className="cards" style={{ '--least': '440px' } as React.CSSProperties}>
        <div className="col g12" style={{ minWidth: 0 }}>
          {param && <Card><Setting name="Mode channel">
            {channel > 0 && <span className="fx g8" style={{ width: 170 }}><PulseBar value={pulse ?? 0} label="Mode channel now" /><span className="n">{isReceived(pulse) ? pulse : 'No signal'}</span></span>}
            <ParamSelect name={param} label="Mode channel" width={130} options={[{ value: 0, label: 'Disabled' }, ...Array.from({ length: 16 }, (_, i) => ({ value: i + 1, label: `Channel ${i + 1}` }))]} />
          </Setting></Card>}
          {modeParam(params, 1) === undefined ? <About>This vehicle has no mode switch.</About> : <Table label="Flight modes" columns={`24px 100px minmax(150px,1fr)${simple ? ' 80px 110px' : ''}`} least={simple ? 520 : 320} heads={heads}>
            {modeRanges.map((range, i) => {
              const name = modeParam(params, i + 1)
              if (!name) return null
              const list = listOf(name), mode = list.find((m) => m.value === Math.round(params.get(name)!.value))?.label ?? ''
              return <Tr key={range} now={i === position} label={`Flight Mode ${i + 1}`} cells={[i + 1, range, <ParamSelect key="m" name={name} label={`Flight Mode ${i + 1}`} options={list} />, ...(simple ? [<Bit key="s" name="SIMPLE" bit={i} label={`Simple Mode ${i + 1}`} disabled={!canBeSimple(mode)} />, params.has('SUPER_SIMPLE') && <Bit key="u" name="SUPER_SIMPLE" bit={i} label={`Super Simple Mode ${i + 1}`} disabled={!canBeSimple(mode)} />] : [])]} />
            })}
          </Table>}
          {simple && <Card><Setting name="Simple and Super Simple description"><LinkTo href="https://ardupilot.org/copter/docs/simpleandsuper-simple-modes.html">Read more</LinkTo></Setting></Card>}
        </div>
        <div className="col g12" style={{ minWidth: 0 }}>
          <Card><Setting name="Aux functions"><Button onClick={() => setEditing(options.join('\n'))}>Edit list</Button></Setting></Card>
          {there.length === 0 ? <About>This vehicle has none of the parameters listed.</About> : <Table label="Aux functions" columns="90px minmax(120px,1fr) minmax(160px,1.6fr)" least={420} heads={['Channel', 'Position', 'Function']}>
            {there.map((o) => {
              const c = Number(/^RC(\d+)_OPTION$/.exec(o)?.[1] ?? 0), now = pulses[c - 1]
              return <Tr key={o} label={o} off={params.get(o)!.value === 0} cells={[c > 0 ? <span key="c">{c} {c === channel && <small className="t2">Mode channel</small>}</span> : o,
                c > 0 && <><PulseBar value={now ?? 0} label={`Channel ${c} now`} /><span style={{ width: 92 }} data-tip="A switch is low under 1200, high over 1800 and in the middle between them">{isReceived(now) ? `${now} ${switchPlace(params, c, now)}` : 'No signal'}</span></>, <ParamControl key="f" name={o} label={`Function of ${o}`} width={200} />]} />
            })}
          </Table>}
        </div>
      </div>
      {editing !== undefined && <Dialog title="RC Options" width={420} onClose={() => setEditing(undefined)} footer={<><Button variant="primary" onClick={() => { setSetting(parseOptions(editing).join(',')); setEditing(undefined) }}>OK</Button><Button onClick={() => setEditing(undefined)}>Cancel</Button></>}>
        <div className="col g8"><About>The parameters to list, one a line. Leave it empty for the usual ones.</About><textarea className="fld" aria-label="Parameters to list" rows={10} value={editing} style={{ height: 'auto', padding: 8, resize: 'vertical' }} onChange={(e) => setEditing(e.target.value)} /></div>
      </Dialog>}
    </SetupPage>
  )
}
/** SIMPLE and SUPER_SIMPLE hold a bit for each position. */
function Bit({ name, bit, label, disabled }: { name: string; bit: number; label: string; disabled: boolean }) {
  const p = useParamValue(name), value = Math.round(p.value ?? 0)
  return <Checkbox label={label} checked={((value >> bit) & 1) === 1} disabled={disabled} onChange={() => void p.set(value ^ (1 << bit))} />
}
