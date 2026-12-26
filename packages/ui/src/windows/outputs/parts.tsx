/** What the windows of the outputs share. TP Controls/LinkWindow.cs: cards over a bar that says how it is going; each opens with what was picked last. */
import './outputs.css'
import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Endpoint, OutputId, OutputStart, OutputState, Tone } from '@tgcs/core/api/outputs.ts'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { RATES, rateText } from '@tgcs/core/outputs/nmea.ts'
import { Button, Dot, Field, NumberField, Select, showError } from '../../components/index.ts'
import { AllowPort } from '../../connection/AllowPort.tsx'
import { portName } from '../../connection/format.ts'
import { inBrowser } from '../../stores/browser.ts'
import { link, readSetting, useSetting } from '../../stores/index.ts'

export const Row = ({ name, hint, children }: { name: ReactNode; hint?: ReactNode; children?: ReactNode }) => (
  <div className="or"><span className="t2">{name}</span><span className="oc">{children}</span>{hint && <span className="s12 t3 oh">{hint}</span>}</div>
)
const tones: Record<Tone, string> = { good: 'gn', caution: 'yl', bad: 'rd', off: 't2' }
/** How it is going, and the button that starts or ends it. */
export function Bar({ status, tone, children }: { status: string; tone: Tone; children?: ReactNode }) {
  return <div className="obar"><Dot {...(tone !== 'off' && { tone })} /><span role="status" className={`grow s14 ${tones[tone]}`}>{status}</span>{children}</div>
}

export function useSerialPorts(): SerialPortInfo[] {
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  useEffect(() => {
    const ask = () => void link.call('ports.list', {}).then(setPorts, () => {})
    ask()
    const timer = setInterval(ask, 2000)
    return () => { clearInterval(timer) }
  }, [])
  return ports
}

// ---- where to ----

/** TP's names of the network's, as its settings keep them, and what they are called */
const NET = { 'TCP Host - 14551': 'TCP server on this computer', 'TCP Client': 'TCP to a server', 'UDP Host - 14551': 'UDP on a port of this computer', 'UDP Client': 'UDP to an address' } as const
type Net = keyof typeof NET
const isNet = (s: string): s is Net => s in NET
export const serialBauds = [4800, 9600, 14400, 19200, 28800, 38400, 57600, 115200, 230400, 460800, 500000, 921600]

/** What the settings under a prefix say; undefined when something is missing. */
export function endpointOf(prefix: string, baud: number): Endpoint | undefined {
  const at = readSetting(`${prefix}_port`, ''), host = readSetting(`${prefix}_host`, '127.0.0.1').trim(), port = readSetting(`${prefix}_netport`, 14551)
  if (!isNet(at)) return at ? { kind: 'serial', path: at, baud: readSetting(`${prefix}_baud`, baud) } : undefined
  if (at === 'TCP Host - 14551') return { kind: 'tcplisten', port }
  if (at === 'UDP Host - 14551') return { kind: 'udp', port }
  return host ? { kind: at === 'TCP Client' ? 'tcp' : 'udpcl', host, port } : undefined
}
/** Picks a serial port or the network, under TP's settings `<prefix>_port` and `<prefix>_baud`. */
export function EndpointRows({ prefix, name, baud: first, disabled, serialOnly = inBrowser }: { prefix: string; name: string; baud: number; disabled: boolean; serialOnly?: boolean }) {
  const ports = useSerialPorts()
  const [at, setAt] = useSetting(`${prefix}_port`, '')
  const [baud, setBaud] = useSetting(`${prefix}_baud`, first)
  const [host, setHost] = useSetting(`${prefix}_host`, '127.0.0.1')
  const [port, setPort] = useSetting(`${prefix}_netport`, 14551)
  const options = [...ports.map((p) => ({ value: p.path, label: portName(p) })), ...(serialOnly ? [] : Object.entries(NET).map(([value, label]) => ({ value, label })))]
  if (at && !options.some((o) => o.value === at)) options.unshift({ value: at, label: `${at} (not there)` })
  const net = isNet(at)
  return (
    <>
      <Row name={name} hint={serialOnly && !ports.length ? 'No serial port found' : undefined}><Select onCard label={name} width={230} value={at || undefined} placeholder="Choose one" options={options} onChange={setAt} disabled={disabled} /></Row>
      {inBrowser && !disabled && <Row name=""><AllowPort /></Row>}
      {at && !net && <Row name="Baud rate"><Select onCard label="Baud rate" width={230} value={baud} options={[...new Set([...serialBauds, baud])].sort((a, b) => a - b).map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} disabled={disabled} /></Row>}
      {net && at.endsWith('Client') && <Row name="Address"><Field onCard aria-label="Address" width={230} value={host} onChange={setHost} disabled={disabled} /></Row>}
      {net && <Row name="Port"><NumberField onCard aria-label="Port" width={230} value={port} onChange={setPort} min={1} max={65535} decimals={0} disabled={disabled} /></Row>}
    </>
  )
}
export function RateRow({ value, onChange }: { value: string; onChange(v: string): void }) {
  return <Row name="How often"><Select onCard label="How often" width={230} value={value} options={RATES.map((r) => ({ value: r as string, label: rateText(r) }))} onChange={onChange} /></Row>
}
export const hz = (rate: string): number => Number.parseFloat(rate) || 1

// ---- how it goes ----

const useOutputs = create<Partial<Record<OutputId, OutputState>>>(() => ({}))
let listening = false
/** An output as the link host has it: it goes on when the window closes. */
export function useOutput(id: OutputId): OutputState {
  useEffect(() => {
    if (!listening) {
      listening = true
      link.on('output', (s) => { useOutputs.setState({ [s.id]: s }) })
      link.onAttach(() => void link.call('output.states', {}).then((all) => { useOutputs.setState(Object.fromEntries(all.map((s) => [s.id, s]))) }, () => {}))
    }
  }, [])
  return useOutputs((s) => s[id]) ?? { id, running: false, status: 'Not connected', tone: 'off' }
}
/** The bar of one, with the button that starts it with `make`'s answer or stops it. */
export function OutputBar({ state, title, start = 'Connect', make }: { state: OutputState; title: string; start?: string; make(): OutputStart | undefined }) {
  const [busy, setBusy] = useState(false)
  const press = () => {
    const o = state.running ? undefined : make()
    if (!state.running && !o) return
    setBusy(true)
    ;(o ? link.call('output.start', o) : link.call('output.stop', { id: state.id })).catch((e: unknown) => showError(title, e)).finally(() => { setBusy(false) })
  }
  return <Bar status={state.status} tone={state.tone}><Button variant={state.running ? 'default' : 'primary'} busy={busy} disabled={!state.running && !make()} onClick={press}>{state.running ? 'Stop' : start}</Button></Bar>
}
/** What was sent last, as it was. */
export const Last = ({ text }: { text: string | undefined }) => (text ? <pre className="olast sel-text" aria-label="Last sent" tabIndex={0}>{text.trim()}</pre> : <p className="s12 t3">Nothing has been sent yet</p>)
