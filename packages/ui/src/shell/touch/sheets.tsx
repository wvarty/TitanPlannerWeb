import { useState } from 'react'
import { Button, cx, Dialog, Icon, Slide } from '../../components/index.ts'
import { usePreflight } from '../../fly/preflight/checks.ts'
import { openFlyTab } from '../../fly/open-tab.ts'
import { useField, useLinks, useMessages, useSelectedVehicle } from '../../stores/vehicles.ts'
import { EKF_LIMITS, ekfErrors, level, prearmFailures, VIBRATION_LIMITS } from '../../windows/thresholds.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { useConfiguredModes, useModes, usePins } from '../modes.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { chooseMode, slidArm } from './send.ts'
import { useTouchState } from './state.ts'

const close = () => useTouchState.setState({ sheet: undefined })
/** Whether its link takes commands. */
export const useCanSend = (v: VehicleInfo | undefined): boolean => useLinks((s) => v !== undefined && s.links[v.linkId]?.state === 'open' && !s.links[v.linkId]?.readOnly)

/** The modes: those of the vehicle's switch and the pinned ones, then every other. And the red slide that disarms. */
export function ModeSheet() {
  const v = useSelectedVehicle()
  return v ? <Modes v={v} /> : null
}
function Modes({ v }: { v: VehicleInfo }) {
  const modes = useModes(v), configured = useConfiguredModes(v, modes), { pinned, favorites } = usePins()
  const mode = useField('mode', '', v.key), armed = useField('armed', false, v.key), can = useCanSend(v)
  const [every, setEvery] = useState(false)
  const has = (name: string) => modes.find((m) => m.name.toLowerCase() === name.toLowerCase())?.name
  // what is wanted in a hurry is there whatever the switch has
  const first = [...new Set(['Auto', 'Loiter', 'RTL', ...configured, ...pinned, ...favorites].map(has).filter((m) => m !== undefined))]
  const shown = every ? [...first, ...modes.map((m) => m.name).filter((m) => !first.includes(m)).sort((a, b) => a.localeCompare(b))] : first
  return (
    <Dialog title="Mode" onClose={close}>
      <div className="tgrid">
        {shown.map((m) => <button key={m} type="button" className={cx('tcard', m.toLowerCase() === mode.toLowerCase() && 'on')} aria-pressed={m.toLowerCase() === mode.toLowerCase()} disabled={!can} onClick={() => void chooseMode(v.key, m)}>{m}</button>)}
      </div>
      {!every && modes.length > first.length && <button type="button" className="tall-modes" onClick={() => setEvery(true)}>All {modes.length} Modes<Icon name="right" size={18} /></button>}
      <div className="tdisarm">
        <span className="h2">{armed ? 'Disarm' : 'Arm'}</span>
        <span className="t2">{armed ? 'This stops the motors. In the air the aircraft falls.' : 'Its checks are shown first.'}</span>
        {armed ? <Slide danger disabled={!can} onSent={() => void slidArm(v.key, false)}>Slide to disarm</Slide> : <Button size="large" disabled={!can} onClick={() => useTouchState.setState({ sheet: 'arm' })}>Arm…</Button>}
      </div>
    </Dialog>
  )
}

const fixes = ['No GPS', 'No fix', '2D', '3D', 'DGPS', 'RTK Float', 'RTK']
/** What there is to know before it is armed, and the red slide. It arms with any of them wrong: the vehicle's own checks decide. */
export function ArmSheet() {
  const v = useSelectedVehicle()
  return v ? <ArmChecks v={v} /> : null
}
function ArmChecks({ v }: { v: VehicleInfo }) {
  const f = (name: string) => useField(name, 0, v.key)
  const can = useCanSend(v), ready = useField('prearmstatus', false, v.key), armed = useField('armed', false, v.key), messages = useMessages(v.key)
  const fix = f('gpsstatus'), sats = f('satcount'), volts = f('battery_voltage'), left = f('battery_remaining'), quality = f('linkqualitygcs')
  const errors = ekfErrors.map(([name]) => level(f(name), EKF_LIMITS)), vibes = ['vibex', 'vibey', 'vibez'].map((n) => level(f(n), VIBRATION_LIMITS))
  const worst = [...errors, ...vibes].reduce((a, b) => (a === 'bad' || b === 'bad' ? 'bad' : a === 'caution' || b === 'caution' ? 'caution' : 'good'), 'good')
  const why = ready ? [] : prearmFailures(messages, Date.now() - 35_000)
  const { done, count } = usePreflight()
  const line = (name: string, good: boolean, text: string) => <div className="tcheck" key={name}><Icon name={good ? 'check' : 'warn'} size={20} className={good ? 'gn' : 'yl'} /><span className="grow">{name}</span><span className="t2 n">{text}</span></div>
  if (armed) return <Dialog title="Armed" onClose={close}><span className="t2">The vehicle is armed.</span></Dialog>
  return (
    <Dialog title={ready ? 'Ready to arm' : 'Not ready to arm'} onClose={close}>
      <div className="col">
        {line('GPS', fix >= 3, `${fixes[fix] ?? fix}, ${sats} satellites`)}
        {line('EKF and vibration', worst === 'good', { good: 'Good', caution: 'Look at it', bad: 'Bad' }[worst])}
        {line('Battery', left > 30 || (left <= 0 && volts > 0), `${volts.toFixed(2)} V${left > 0 ? `, ${left}%` : ''}`)}
        {line('Radio link', quality >= 70, `${Math.round(quality)}%`)}
      </div>
      {!ready && <button type="button" className="tnote" onClick={() => { close(); showWindow('prearm') }}><Icon name="warn" size={20} /><span className="grow">{why.length ? why.join('\n') : 'The vehicle says its checks fail'}</span><Icon name="right" size={18} /></button>}
      {done < count && <button type="button" className="tnote" onClick={() => { close(); openFlyTab('tabPagePreFlight') }}><Icon name="warn" size={20} /><span className="grow">PreFlight has {count - done} {count - done === 1 ? 'item' : 'items'} left</span><Icon name="right" size={18} /></button>}
      <span className="t2">Stand clear. The motors can start.</span>
      <Slide danger disabled={!can} onSent={() => void slidArm(v.key, true)}>Slide to arm</Slide>
    </Dialog>
  )
}
