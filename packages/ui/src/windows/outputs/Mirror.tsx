import { useEffect, useState } from 'react'
import type { Endpoint, MirrorState } from '@tgcs/core/api/outputs.ts'
import { Button, Card, Checkbox, Dot, Field, IconButton, NumberField, Select, showError } from '../../components/index.ts'
import { AllowPort } from '../../connection/AllowPort.tsx'
import { portName } from '../../connection/format.ts'
import { inBrowser } from '../../stores/browser.ts'
import { link, useSelectedKey, useSetting } from '../../stores/index.ts'
import { Bar, Row, serialBauds, useSerialPorts } from './parts.tsx'

const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`
type Type = 'TCP' | 'UDP' | 'Serial'
const types: readonly Type[] = inBrowser ? ['Serial'] : ['TCP', 'UDP', 'Serial']
/** Copies the vehicle's connection to other programs. TP Controls/SerialOutputPass.cs. */
export default function Mirror() {
  const [state, setState] = useState<MirrorState>({ links: [], log: [] })
  useEffect(() => {
    void link.call('mirror.state', {}).then(setState, () => {})
    return link.on('mirror', setState)
  }, [])
  const vehicle = useSelectedKey() !== undefined
  const ports = useSerialPorts()
  const [type, setType] = useState<Type>(types[0]!)
  const [inbound, setInbound] = useState(false)
  const [host, setHost] = useState('127.0.0.1')
  const [port, setPort] = useState(14550)
  const [path, setPath] = useSetting('SerialOutputPass_port', '')
  const [baud, setBaud] = useSetting('SerialOutputPass_baud', 115200)
  const [write, setWrite] = useState(false)
  const [busy, setBusy] = useState(false)
  const serial = type === 'Serial'
  const to: Endpoint | undefined = serial ? (path ? { kind: 'serial', path, baud } : undefined)
    : inbound ? { kind: type === 'TCP' ? 'tcplisten' : 'udp', port } : host.trim() ? { kind: type === 'TCP' ? 'tcp' : 'udpcl', host: host.trim(), port } : undefined
  const add = () => {
    if (!to) return
    setBusy(true)
    link.call('mirror.add', { to, write }).catch((e: unknown) => showError('MAVLink Mirror', e)).finally(() => { setBusy(false) })
  }
  const n = state.links.length, bad = state.links.some((l) => l.tone === 'bad')
  return (
    <div className="col g8">
      <Card title="Add a link">
        <Row name="Type"><Select onCard label="Type" width={230} value={type} options={types.map((v) => ({ value: v, label: v }))} onChange={setType} /></Row>
        {serial ? <>
          <Row name="Serial port" hint={ports.length ? undefined : 'No serial port found'}><Select onCard label="Serial port" width={230} value={path || undefined} placeholder="Choose one" options={ports.map((p) => ({ value: p.path, label: portName(p) }))} onChange={setPath} /></Row>
          {inBrowser && <Row name=""><AllowPort /></Row>}
          <Row name="Baud rate"><Select onCard label="Baud rate" width={230} value={baud} options={serialBauds.map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} /></Row>
        </> : <>
          <Row name="Direction"><Select onCard label="Direction" width={230} value={inbound ? 'in' : 'out'} options={[{ value: 'out', label: 'Connect to the other end' }, { value: 'in', label: 'Wait for the other end' }]} onChange={(v) => setInbound(v === 'in')} /></Row>
          {!inbound && <Row name="Host"><Field onCard aria-label="Host" width={230} value={host} onChange={setHost} /></Row>}
          <Row name={inbound ? 'Port of this computer' : 'Port'}><NumberField onCard aria-label="Port" width={230} value={port} onChange={setPort} min={1} max={65535} decimals={0} /></Row>
        </>}
        <div className="fx g8">
          <span className="grow"><Checkbox checked={write} onChange={setWrite}>Can control the vehicle</Checkbox></span>
          <Button variant="primary" disabled={!vehicle || !to} busy={busy} tip={vehicle ? undefined : 'Connect a vehicle first'} onClick={add}>Add</Button>
        </div>
      </Card>
      <Card title="Links">
        {n === 0 ? <p className="s12 t3">No links yet</p> : (
          <div className="oscroll">
            <table className="otab s12"><thead><tr><th>Type</th><th>Direction</th><th>Address</th><th>Status</th><th>Control</th><th>Sent</th><th>Received</th><th><span className="sr">Stop</span></th></tr></thead>
              <tbody>{state.links.map((l) => (
                <tr key={l.id}><td>{l.type}</td><td>{l.direction || '–'}</td><td>{l.address}</td><td><Dot {...(l.tone !== 'off' && { tone: l.tone })} /> {l.status}</td><td>{l.write ? 'Yes' : 'No'}</td><td className="n">{kb(l.bytesOut)}</td><td className="n">{kb(l.bytesIn)}</td>
                  <td><IconButton icon="x" label={`Stop ${l.type} ${l.address}`} onClick={() => void link.call('mirror.remove', { id: l.id }).catch((e: unknown) => showError('MAVLink Mirror', e))} /></td></tr>
              ))}</tbody></table>
          </div>
        )}
      </Card>
      <Card title="Log">
        <pre className="olast sel-text" aria-label="Log" tabIndex={0} style={{ minHeight: 60 }}>{state.log.toReversed().join('\n')}</pre>
      </Card>
      <Bar status={n === 0 ? 'No links' : n === 1 ? '1 link' : `${n} links`} tone={n === 0 ? 'off' : bad ? 'bad' : 'good'}><Button disabled={!state.log.length} onClick={() => void link.call('mirror.clearLog', {})}>Clear log</Button></Bar>
    </div>
  )
}
