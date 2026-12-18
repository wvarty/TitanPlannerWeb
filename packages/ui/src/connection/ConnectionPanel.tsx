import { showWindow } from '../windows/WindowHost.tsx'
import './ConnectionPanel.css'
import { useEffect, useState, type ReactNode } from 'react'
import type { LinkInfo, SerialPortInfo, TransportSpec, VehicleInfo } from '@tpn/core/api/link.ts'
import { Button, IconButton, LinkButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { showError } from '../components/dialogs.tsx'
import { Field } from '../components/Field.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Dot } from '../components/Pill.tsx'
import { ProgressBar } from '../components/ProgressBar.tsx'
import { Combobox } from '../components/Select.tsx'
import { Tag } from '../components/Tag.tsx'
import { Icon } from '../theme/Icon.tsx'
import { inBrowser } from '../stores/browser.ts'
import { desktop, link } from '../stores/clients.ts'
import { baudKey, connect, connectAuto, disconnect, leave, linkQuality, reopen, useConnectOptions, useConnects } from '../stores/connect.ts'
import { readSetting, useSetting } from '../stores/settings.ts'
import { refreshParams } from '../params/actions.ts'
import { isPlane, readParamCount, selectVehicle, useField, useLinkList, useLinks, useSelectedKey, useVehicleList, vehicleName } from '../stores/vehicles.ts'
import { useShellActions } from '../shell/actions.ts'
import { AutoListEditor } from './AutoListEditor.tsx'
import { connectToService, networkLabel, useNetwork } from './auto-connect.ts'
import { AllowPort } from './AllowPort.tsx'
import { askBluetooth, chooseBluetooth, findBluetooth, listUsbRadios, useBluetooth } from './radios.ts'
import { bauds, formatEndpoint, isBluetooth, isFlightController, parseEndpoint, portName, qualityTone, rate } from './format.ts'

const open = (transport: TransportSpec, label: string) => void connect(transport, label, useConnectOptions.getState())

export function ConnectionPanel({ onClose }: { onClose(): void }) {
  const all = useVehicleList()
  // a link's own components, as a TitanLRS TX and RX, are shown with the link, not as vehicles (F-29)
  const vehicles = all.filter((v) => !v.radio)
  const links = useLinkList()
  const key = useSelectedKey()
  const current = all.find((v) => v.key === key)
  const connects = useConnects((s) => s.list)
  const options = useConnectOptions()
  const swarm = useShellActions((s) => s.swarm)
  const [auto, setAuto] = useSetting('auto_connect_usb', true) // TP's key
  const [dialog, setDialog] = useState<'options'>()
  const { ports, error } = useSerialPorts()
  const any = links.length > 0
  const free = ports.filter((p) => !links.some((l) => l.state !== 'closed' && l.label === p.path))

  const choose = (v: VehicleInfo) => {
    const name = vehicleName(v)
    selectVehicle(v.key).then(() => {
      // a TitanLRS radio's few parameters are read when it is chosen, so its list shows without a Refresh. Not TP's: its
      // background loader takes only autopilots with MAVFTP (VehicleParamLoader.cs); spec/docs/11-decisions-needed.md, F-29
      if (v.radio && readParamCount(v.key) === 0) void refreshParams(v)
    }, (e: unknown) => showError(`Could not switch to ${name}`, e))
  }
  const footer = (
    <div className="feet">
      <LinkButton onClick={() => setDialog('options')}>Connection Options…</LinkButton>
      <span className="grow" />
      <LinkButton onClick={() => void openTlog()}>Open a Tlog</LinkButton>
    </div>
  )
  return (
    <aside className="pn flat conn-panel" aria-label="Connection">
      <div className="fx" style={{ height: 28, flex: 'none' }}>
        <h2 className="h2 grow">Connection</h2>
        <span className="s12 t2 el">{current ? `Commands go to ${vehicleName(current)}` : any ? 'No vehicle chosen' : 'Nothing connected'}</span>
        <IconButton icon="x" label="Close" onClick={onClose} style={{ width: 24, height: 24, marginLeft: 6 }} />
      </div>
      <div className="list">
        {any && <>
          <Section title="Vehicles">{swarm && <LinkButton className="s12" onClick={swarm}>Swarm</LinkButton>}</Section>
          {vehicles.map((v) => <VehicleCard key={v.key} vehicle={v} active={v === current} onSwitch={() => choose(v)} />)}
          {vehicles.length === 0 && <span className="s12 t2">No vehicle has been heard yet.</span>}
          <Section title="Links"><LinkButton className="s12" onClick={() => showWindow('linkstats')} data-tip="TP's Link Stats window: rates, quality, the graph, MAVLink 2 and signing">Link Stats</LinkButton></Section>
          {links.map((l) => (
            <LinkCard key={l.id} link={l} port={ports.find((p) => p.path === l.label)}>
              {all.filter((v) => v.radio && v.linkId === l.id).sort((a, b) => b.compid - a.compid).map((r) => <LinkPart key={r.key} part={r} active={r.key === key} onSwitch={() => choose(r)} />)}
            </LinkCard>
          ))}
        </>}
        {connects.filter((c) => c.quiet || c.canceling).map((c) => (
          <Card key={c.id} className="lcard">
            <div className="fx g8"><span className="bb el grow">{c.label}</span><Button size="small" disabled={c.canceling} onClick={() => c.cancel()}>Cancel</Button></div>
            <span className="s12 t2 el" role="status">{c.text}</span>
            <ProgressBar label={`Connecting to ${c.label}`} value={c.percent} />
          </Card>
        ))}
        <Section title={any ? 'Add a link' : 'Available endpoints:'}>{free.length > 0 && <LinkButton className="s12" data-tip="Listen on every serial port for a vehicle" disabled={connects.length > 0} onClick={() => void connectAuto()}>AUTO</LinkButton>}</Section>
        {free.map((p, i) => <SerialCard key={p.path} port={p} main={!any && i === 0 && isFlightController(p)} />)}
        {free.length === 0 && <span className="s12 t2" role="status">{error ?? (ports.length ? 'Every serial port is in use.' : inBrowser ? 'No serial ports. The browser shows only ports you have allowed for this site.' : 'No serial ports. They appear here as they are plugged in.')}</span>}
        {inBrowser && <div><AllowPort /></div>}
        {!any && <Checkbox checked={auto} onChange={setAuto}><span className="s12 b">Connect automatically over USB</span></Checkbox>}
        <UsbRadios ports={ports} />
        <Announced />
        {(!options.getParams || options.readOnly) && (
          <span className="s12 yl">{[!options.getParams && 'Connects without getting the parameters.', options.readOnly && 'Connects to listen only: nothing is sent.'].filter(Boolean).join(' ')}</span>
        )}
        {any ? <MoreLinks /> : <>
          <Section title="Network" />
          <div className="col">{!inBrowser && <><UdpRow /><TcpRow /><UdpClientRow /></>}<WebSocketRow /></div>
          {inBrowser && <span className="s12 t2">UDP and TCP links need the desktop app.</span>}
          {inBrowser ? <AskBluetooth /> : <Bluetooth />}
        </>}
      </div>
      {footer}
      {dialog === 'options' && <OptionsDialog onClose={() => setDialog(undefined)} />}
    </aside>
  )
}
const Section = ({ title, children }: { title: string; children?: ReactNode }) => <div className="sec"><h3 className="cap">{title}</h3>{children}</div>

/** The serial ports while the panel shows, so the list follows plugging and unplugging. */
function useSerialPorts(): { ports: SerialPortInfo[]; error: string | undefined } {
  const [found, setFound] = useState<{ ports: SerialPortInfo[]; error: string | undefined }>({ ports: [], error: undefined })
  useEffect(() => {
    let timer: number | undefined
    let stopped = false
    const look = async () => {
      const next = await link.call('ports.list', {}).then((ports) => ({ ports, error: undefined }), (e: Error) => ({ ports: [], error: e.message }))
      if (stopped) return
      setFound((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
      timer = window.setTimeout(look, 2000)
    }
    void look()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [])
  // flight controllers first
  return { ...found, ports: found.ports.toSorted((a, b) => Number(isFlightController(b)) - Number(isFlightController(a))) }
}

function VehicleCard({ vehicle, active, onSwitch }: { vehicle: VehicleInfo; active: boolean; onSwitch(): void }) {
  const armed = useField('armed', false, vehicle.key)
  const mode = useField('mode', '', vehicle.key)
  const battery = useField('battery_remaining', 0, vehicle.key)
  const quality = useField('linkqualitygcs', 0, vehicle.key)
  const on = useLinks((s) => s.links[vehicle.linkId]?.label)
  const lost = useLinks((s) => s.links[vehicle.linkId]?.state === 'closed')
  return (
    <Card active={active} className="vcard" aria-label={vehicleName(vehicle)}>
      <div className="fx g8" style={{ height: 26 }}>
        <Icon name={isPlane(vehicle) ? 'fly' : 'cube'} />
        <span className="bb s14 el">{vehicleName(vehicle)}</span>
        <Tag style={{ height: 18, padding: '0 6px' }}>{vehicle.sysid}</Tag>
        <span className="grow" />
        {lost && <Tag tone="bad">Link lost</Tag>}
        {active ? <Tag tone="accent">Active</Tag> : <Button size="small" onClick={onSwitch}>Switch To</Button>}
      </div>
      {mode !== '' && (
        <div className="fx g8">
          <Tag tone={armed ? 'bad' : undefined} style={{ flex: '0 1 66px', minWidth: 56 }}>{armed ? 'Armed' : 'Disarmed'}</Tag>
          <span className="bb el" style={{ flexShrink: 0.2 }}>{mode}</span>
          <span className="grow" />
          <span className="s12 t2">Battery</span><span className="n s14">{battery}%</span>
          <span className="s12 t2" style={{ marginLeft: 6 }}>Link</span><span className={`n s14 ${qualityTone(quality)}`}>{quality}%</span>
        </div>
      )}
      <span className="s12 t2 el">{[vehicle.versionString, vehicle.frameString, on && `on ${on}`].filter(Boolean).join(', ')}</span>
    </Card>
  )
}

const kinds: Record<string, string> = { serial: 'Serial', tcp: 'TCP', udp: 'UDP, listening', udpcl: 'UDP client', ws: 'WebSocket', ble: 'Bluetooth', winusb: 'WinUSB' }
/** A component of the link itself, as a TitanLRS TX or receiver: chosen as a vehicle is, for its parameters. */
function LinkPart({ part, active, onSwitch }: { part: VehicleInfo; active: boolean; onSwitch(): void }) {
  return (
    <div className="fx g8 lpart" aria-label={vehicleName(part)}>
      <Icon name="radio" />
      <span className="b el">{vehicleName(part)}</span>
      <span className="s12 t2 el grow">{part.versionString}</span>
      {active ? <Tag tone="accent">Active</Tag> : <Button size="small" onClick={onSwitch}>Switch To</Button>}
    </div>
  )
}

function LinkCard({ link: l, port, children }: { link: LinkInfo; port: SerialPortInfo | undefined; children?: ReactNode }) {
  const lost = l.state === 'closed'
  // nothing comes over a lost link: its count of what came is no quality any more
  const quality = lost ? 0 : linkQuality(l)
  const again = lost ? reopen(l.id) : undefined
  return (
    <Card className="lcard" aria-label={l.label}>
      <div className="fx g8" style={{ height: 26 }}>
        <Dot tone={l.state === 'closed' ? 'bad' : l.state === 'connecting' ? 'caution' : 'good'} />
        <span className="bb el">{port && portName(port) !== l.label ? `${portName(port)} on ${l.label}` : l.label}</span>
        <span className="grow" />
        {again && <Button size="small" onClick={() => void again()}>Connect</Button>}
        <Button size="small" onClick={() => void (lost ? disconnect(l.id) : leave(l.id))}>{lost ? 'Dismiss' : l.state === 'playback' ? 'Close' : 'Disconnect'}</Button>
      </div>
      <span className="s12 t2 el">{[l.state === 'playback' ? 'Telemetry log' : kinds[l.kind] ?? l.kind, l.readOnly && 'listening only'].filter(Boolean).join(', ')}</span>
      {l.error && <span className="s12 rd">{l.error}</span>}
      <div className="fx g6 s12 nw">
        {quality !== undefined && <><span className={`n s14 ${qualityTone(quality)}`}>{quality}%</span><span className="t2">quality</span></>}
        <span className="grow" />
        <span className="n s14">{rate(l.bytesInPerSecond)}</span><span className="t2">down</span>
        <span className="n s14" style={{ marginLeft: 4 }}>{rate(l.bytesOutPerSecond)}</span><span className="t2">up</span>
      </div>
      {children}
    </Card>
  )
}

function SerialCard({ port, main }: { port: SerialPortInfo; main: boolean }) {
  const board = isFlightController(port)
  const [baud, setBaud] = useSetting(baudKey(port.path), board ? 115200 : 57600)
  const name = portName(port)
  return (
    // two rows: the name and the path have the card's whole width, which a board's long USB name needs
    <Card>
      <div className="fx g8" style={{ minWidth: 0 }}>
        <Icon name={board ? 'plug' : isBluetooth(port) ? 'bt' : 'radio'} className="t2" />
        <div className="col grow" style={{ minWidth: 0 }}><span className="bb el" data-tip={name}>{name}</span><span className="s12 t2 el" data-tip={port.path}>{port.path}, serial</span></div>
      </div>
      <div className="fx g8" style={{ justifyContent: 'flex-end' }}>
        <Combobox
          onCard small width={86} label={`Baud rate of ${name}`} value={String(baud)} options={bauds.map((b) => ({ value: String(b), label: String(b) }))}
          allow={(t) => /^[1-9]\d{2,7}$/.test(t)} onChange={(b) => setBaud(Number(b))}
        />
        <Button size="small" variant={main ? 'primary' : 'default'} aria-label={`Connect to ${name}`} onClick={() => open({ kind: 'serial', path: port.path, baud }, port.path)}>Connect</Button>
      </div>
    </Card>
  )
}

function NetworkRow({ name, spec, label, children }: { name: string; spec: TransportSpec | undefined; label: string; children: ReactNode }) {
  return (
    <form className="net" onSubmit={(e) => {
      e.preventDefault()
      if (spec) open(spec, label)
    }}>
      <span className="name">{name}</span>
      {children}
      <span className="grow" />
      <Button size="small" disabled={!spec} aria-label={`Connect by ${name}`} onClick={() => spec && open(spec, label)}>Connect</Button>
    </form>
  )
}
function UdpRow() {
  const [saved] = useSetting('UDP_port', 14550)
  const [port, setPort] = useState(saved)
  return (
    <NetworkRow name="UDP" spec={{ kind: 'udp', port }} label={`UDP ${port}`}>
      <NumberField onCard small aria-label="UDP port to listen on" start="Listen on" min={1} max={65535} value={port} onChange={setPort} />
    </NetworkRow>
  )
}
/** TP keeps the last host and port of each: TCP 127.0.0.1:5760, UDP 127.0.0.1:14550 until there is one. */
function HostRow({ name, kind, prefix, port }: { name: string; kind: 'tcp' | 'udpcl'; prefix: 'TCP' | 'UDP'; port: number }) {
  const [host] = useSetting(`${prefix}_host`, '127.0.0.1')
  const [last] = useSetting(`${prefix}_port`, port)
  const [text, setText] = useState(formatEndpoint(host, last))
  const to = parseEndpoint(text, port)
  return (
    <NetworkRow name={name} spec={to && { kind, ...to }} label={`${name} ${text.trim()}`}>
      <Field onCard small className="num" aria-label={`${name} host and port`} value={text} onChange={setText} error={to ? undefined : 'A host and a port, as in 127.0.0.1:5760'} />
    </NetworkRow>
  )
}
const TcpRow = () => <HostRow name="TCP" kind="tcp" prefix="TCP" port={5760} />
const UdpClientRow = () => <HostRow name="UDP client" kind="udpcl" prefix="UDP" port={14550} />
function WebSocketRow() {
  const [last] = useSetting('WS_url', 'ws://')
  const [url, setUrl] = useState(last)
  const good = /^wss?:\/\/[^\s/]+/i.test(url.trim())
  return (
    <NetworkRow name="WebSocket" spec={good ? { kind: 'ws', url: url.trim() } : undefined} label={url.trim()}>
      <Field onCard small className="num" aria-label="WebSocket address" value={url} onChange={setUrl} />
    </NetworkRow>
  )
}
const rows: Record<string, () => ReactNode> = inBrowser ? { WebSocket: WebSocketRow, Bluetooth: AskBluetooth } : { UDP: UdpRow, TCP: TcpRow, 'UDP client': UdpClientRow, WebSocket: WebSocketRow, Bluetooth }
function MoreLinks() {
  const [kind, setKind] = useState<string>()
  const Chosen = kind && rows[kind]
  return (
    <>
      <div className="feet">{Object.keys(rows).map((k) => <LinkButton key={k} aria-expanded={k === kind} onClick={() => setKind(k === kind ? undefined : k)}>{k}</LinkButton>)}</div>
      {Chosen && <Chosen />}
    </>
  )
}

/** Vehicles that announced themselves on this network: MainV2.cs adds each to its port list as "ZeroConf …". */
function Announced() {
  const links = useLinkList()
  const services = useNetwork((s) => s.services).filter((s) => s.kind === 'mavlink' && !links.some((l) => l.state !== 'closed' && l.label === networkLabel(s)))
  if (!services.length) return null
  return (
    <>
      <Section title="Found on this network" />
      {services.map((s) => (
        <Card row key={s.id}>
          <Icon name="net" className="t2" />
          <div className="col grow"><span className="bb el">{s.name}</span><span className="s12 t2 el">{s.host}:{s.port}</span></div>
          <Button size="small" aria-label={`Connect to ${s.name}`} onClick={() => connectToService(s)}>Connect</Button>
        </Card>
      ))}
    </>
  )
}
/** Devices whose driver is WinUSB, on Windows: TP's WINUSB_VID_… ports. */
function UsbRadios({ ports }: { ports: SerialPortInfo[] }) {
  const links = useLinkList()
  const [radios, setRadios] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    let stopped = false
    void listUsbRadios(ports, (label) => readSetting(baudKey(label), 115200)).then((r) => stopped || setRadios(r.map(({ id, label }) => ({ id, label }))))
    return () => {
      stopped = true
    }
  }, [ports])
  return radios.filter((r) => !links.some((l) => l.state !== 'closed' && l.label === r.label)).map((r) => (
    <Card row key={r.id}>
      <Icon name="plug" className="t2" />
      <div className="col grow"><span className="bb el" data-tip={r.label}>{r.label}</span><span className="s12 t2 el">WinUSB</span></div>
      <Button size="small" aria-label={`Connect to ${r.label}`} onClick={() => open({ kind: 'winusb', ...r }, r.label)}>Connect</Button>
    </Card>
  ))
}
function AskBluetooth() {
  const choose = () => void askBluetooth().then((r) => r && open({ kind: 'ble', id: r.id, label: r.label }, r.label), (e: unknown) => showError('Bluetooth', e))
  return <div className="net"><span className="name">Bluetooth</span><span className="s12 t2 el grow">Bluetooth LE radios</span><Button size="small" aria-label="Choose a Bluetooth radio" onClick={choose}>Choose…</Button></div>
}
/** Radios with a Bluetooth LE serial service. The search goes on until one is chosen. */
function Bluetooth() {
  const { looking, found } = useBluetooth()
  const use = async (id: string) => {
    try {
      const radio = await chooseBluetooth(id)
      if (radio !== undefined) open({ kind: 'ble', id: radio, label: `BLE ${found.find((d) => d.id === id)?.name ?? radio}` }, `BLE ${found.find((d) => d.id === id)?.name ?? radio}`)
    } catch (e) {
      await showError('Bluetooth', e)
    }
  }
  return (
    <>
      <div className="net">
        <span className="name">Bluetooth</span>
        <span className="s12 t2 el grow" role="status">{looking ? (found.length ? 'Choose a radio' : 'Looking for radios…') : 'Bluetooth LE radios'}</span>
        <Button size="small" aria-label={looking ? 'Stop looking for Bluetooth radios' : 'Look for Bluetooth radios'} onClick={() => void (looking ? chooseBluetooth(null) : findBluetooth().catch((e: unknown) => showError('Bluetooth', e)))}>{looking ? 'Stop' : 'Look'}</Button>
      </div>
      {looking && found.map((d) => (
        <Card row key={d.id}>
          <Icon name="bt" className="t2" />
          <div className="col grow"><span className="bb el">{d.name || 'Unnamed'}</span><span className="s12 t2 el">{d.id}</span></div>
          <Button size="small" aria-label={`Connect to ${d.name || d.id}`} onClick={() => void use(d.id)}>Connect</Button>
        </Card>
      ))}
    </>
  )
}

async function openTlog(): Promise<void> {
  try {
    const file = await desktop.call('file.choosePath', { title: 'Open a Tlog', filters: [{ name: 'Telemetry logs', extensions: ['tlog'] }], directory: false })
    if (file !== null) await link.call('playback.open', { file })
  } catch (e) {
    await showError('Could not open the log', e)
  }
}

function OptionsDialog({ onClose }: { onClose(): void }) {
  const { getParams, readOnly } = useConnectOptions()
  return (
    <Dialog title="Connection Options" width={520} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>OK</Button>}>
      <Checkbox checked={getParams} onChange={(on) => useConnectOptions.setState({ getParams: on })}>Get the parameters when connecting</Checkbox>
      <Checkbox checked={readOnly} onChange={(on) => useConnectOptions.setState({ readOnly: on })}>Listen only: send nothing to the vehicle</Checkbox>
      {!inBrowser && <AutoListEditor />}
      <p className="s12 t2">The first two hold for the links you open from now on, until Titan Planner is closed.</p>
    </Dialog>
  )
}
