import { showWindow } from '../windows/WindowHost.tsx'
import './ConnectionPanel.css'
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import type { LinkInfo, SerialPortInfo, TransportSpec, VehicleInfo } from '@tgcs/core/api/link.ts'
import { Button, IconButton, LinkButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { showError } from '../components/dialogs.tsx'
import { ProgressBar } from '../components/ProgressBar.tsx'
import { Combobox } from '../components/Select.tsx'
import { Tag } from '../components/Tag.tsx'
import { useFlip } from '../theme/motion.ts'
import { Icon } from '../theme/Icon.tsx'
import { can, inBrowser, nativeLinks } from '../stores/browser.ts'
import { link } from '../stores/clients.ts'
import { baudKey, connect, connectAuto, disconnect, leave, linkQuality, reopen, useConnectOptions, useConnects, type Connecting } from '../stores/connect.ts'
import { readSetting, useSetting } from '../stores/settings.ts'
import { refreshParams } from '../params/actions.ts'
import { isPlane, readParamCount, selectVehicle, useField, useLinkList, useLinks, useSelectedKey, useVehicleList, vehicleName } from '../stores/vehicles.ts'
import { useShellActions } from '../shell/actions.ts'
import { AddedLinks, useEntries } from './AddLink.tsx'
import { AutoListEditor, NetworkDiscovery } from './AutoListEditor.tsx'
import { connectToService, networkLabel, useNetwork } from './auto-connect.ts'
import { SendToLaptop } from './SendToLaptop.tsx'
import { LaptopCard } from './JoinLaptop.tsx'
import { useLaptop } from './laptop.ts'
import { ShareCard } from './ShareCard.tsx'
import { useTouch } from '../stores/form.ts'
import { AllowPort } from './AllowPort.tsx'
import { DesktopDownload } from './DesktopDownload.tsx'
import { connectNative, useNativePorts } from './native.ts'
import { listUsbRadios } from './radios.ts'
import { bauds, isBluetooth, isFlightController, portName, qualityTone, rate } from './format.ts'

const open = (transport: TransportSpec, label: string) => void connect(transport, label, useConnectOptions.getState())

/** `going`: on its way out, and only to be looked at. */
export function ConnectionPanel({ ref, going, onClose }: { ref?: Ref<HTMLElement>; going?: boolean; onClose(): void }) {
  const list = useRef<HTMLDivElement>(null)
  useFlip(list)
  // read here, so that the list moves as one is added
  const added = useEntries((s) => s.list)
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
  const touch = useTouch(), joined = useLaptop((s) => s.status === 'joined' || s.status === 'lost')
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
    </div>
  )
  return (
    <aside className="pn conn-panel" data-part="connection" aria-label="Connection" ref={ref} inert={going} aria-hidden={going || undefined}>
      <div className="fx" style={{ height: 28, flex: 'none' }}>
        <h2 className="h2 grow">Connection</h2>
        {!current && <span className="s12 t2 el">{any ? 'No vehicle chosen' : 'Nothing connected'}</span>}
        <IconButton icon="x" label="Close" onClick={onClose} style={{ width: 24, height: 24, marginLeft: 6 }} />
      </div>
      <div className="list" ref={list}>
        {any && <>
          {/* a swarm is of more than one */}
          <Section title="Vehicles">{swarm && vehicles.length > 1 && <LinkButton className="s12" onClick={swarm}>Swarm</LinkButton>}</Section>
          {vehicles.map((v) => <VehicleCard key={v.key} vehicle={v} active={v === current} onSwitch={() => choose(v)} />)}
          {vehicles.length === 0 && <span className="s12 t2">No vehicles</span>}
          <Section title="Links"><LinkButton className="s12" onClick={() => showWindow('linkstats')} data-tip="Rates, quality and signing">Link Stats</LinkButton></Section>
          {links.map((l) => (
            <LinkCard key={l.id} link={l} connecting={connects.find((c) => c.linkId === l.id)} port={ports.find((p) => p.path === l.label)}>
              {all.filter((v) => v.radio && v.linkId === l.id).sort((a, b) => b.compid - a.compid).map((r) => <LinkPart key={r.key} part={r} active={r.key === key} onSwitch={() => choose(r)} />)}
            </LinkCard>
          ))}
        </>}
        {touch && <LaptopCard />}
        {nativeLinks() && any && !joined && <SendToLaptop />}
        {!inBrowser && any && <ShareCard />}
        {/* the links are the laptop's while this device is joined to it */}
        {!joined && <>
        {/* one that has no link yet: AUTO, and a radio that is being opened */}
        {connects.filter((c) => (c.quiet || c.canceling) && c.linkId === undefined).map((c) => (
          <Card key={c.id} className="lcard">
            <div className="fx g8"><span className="bb el grow">{c.label}</span><Button size="small" disabled={c.canceling} onClick={() => c.cancel()}>Cancel</Button></div>
            <span className="s12 t2 el" role="status">{c.text}</span>
            <ProgressBar label={`Connecting to ${c.label}`} value={c.percent} />
          </Card>
        ))}
        <Section title="Available endpoints:">{free.length > 0 && <LinkButton className="s12" data-tip="Listen on every serial port for a vehicle" disabled={connects.length > 0} onClick={() => void connectAuto()}>AUTO</LinkButton>}</Section>
        {free.map((p, i) => <SerialCard key={p.path} port={p} main={!any && i === 0 && isFlightController(p)} />)}
        {nativeLinks() && <NativePorts />}
        {!can.serial && <span className="s12 yl" role="status">{isSecureContext ? 'This browser can’t open serial ports. Use Chrome or Edge on a computer, or the desktop app.' : 'Serial ports need a page that came by https, or the desktop app.'}</span>}
        {can.serial && free.length === 0 && !nativeLinks() && <span className="s12 t2" role="status">{error ?? (ports.length ? 'All serial ports in use' : inBrowser ? 'No serial ports allowed for this site' : 'No serial ports')}</span>}
        {can.askPorts && can.serial && <div><AllowPort /></div>}
        <UsbRadios ports={ports} />
        <AddedLinks list={added} />
        {!can.net && <span className="s12 t2">UDP and TCP links need the desktop app.</span>}
        {!can.net && <DesktopDownload from="connection" />}
        {!any && can.serial && <Checkbox checked={auto} onChange={setAuto}><span className="s12 b">Connect automatically over USB</span></Checkbox>}
        <Announced />
        </>}
        {(!options.getParams || options.readOnly) && (
          <span className="s12 yl">{[!options.getParams && 'Parameters not read', options.readOnly && 'Listen only'].filter(Boolean).join(', ')}</span>
        )}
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
    <Card data-flip={vehicle.key} active={active} className="vcard" aria-label={vehicleName(vehicle)}>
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
          <Tag tone={armed ? 'armed' : undefined} style={{ flex: '0 1 66px', minWidth: 56 }}>{armed ? 'Armed' : 'Disarmed'}</Tag>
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

const kinds: Record<string, string> = { serial: 'Serial', tcp: 'TCP', udp: 'UDP, listening', udpcl: 'UDP client', ws: 'WebSocket', ble: 'Bluetooth', winusb: 'WinUSB', native: 'USB or network' }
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

function LinkCard({ link: l, connecting, port, children }: { link: LinkInfo; connecting: Connecting | undefined; port: SerialPortInfo | undefined; children?: ReactNode }) {
  const lost = l.state === 'closed'
  // nothing comes over a lost link: its count of what came is no quality any more
  const quality = lost ? 0 : linkQuality(l)
  const again = lost ? reopen(l.id) : undefined
  const theirs = useLaptop((s) => s.status === 'joined' || s.status === 'lost')
  return (
    <Card data-flip={l.id} className="lcard" aria-label={l.label}>
      <div className="fx g8" style={{ height: 26 }}>
        <span className="bb el">{port && portName(port) !== l.label ? `${portName(port)} on ${l.label}` : l.label}</span>
        <span className="grow" />
        {again && <Button size="small" onClick={() => void again()}>Connect</Button>}
        {theirs ? null : connecting ? <Button size="small" disabled={connecting.canceling} onClick={() => connecting.cancel()}>Cancel</Button>
          // Disconnect is red, by the maintainer: it ends the link to a vehicle that may be flying
          : <Button size="small" variant={lost || l.state === 'playback' ? 'default' : 'danger'} onClick={() => void (lost ? disconnect(l.id) : leave(l.id))}>{lost ? 'Dismiss' : l.state === 'playback' ? 'Close' : 'Disconnect'}</Button>}
      </div>
      {connecting ? <>
        <span className="s12 t2 el" role="status">{connecting.text}</span>
        <ProgressBar label={`Connecting to ${connecting.label}`} value={connecting.percent} />
      </> : <>
        <span className="s12 t2 el">{[l.state === 'playback' ? 'Telemetry log' : kinds[l.kind] ?? l.kind, l.readOnly && 'listening only'].filter(Boolean).join(', ')}</span>
        {l.error && <span className="s12 rd">{l.error}</span>}
        <div className="fx g6 s12 nw">
          {quality !== undefined && <><span className={`n s14 ${qualityTone(quality)}`}>{quality}%</span><span className="t2">quality</span></>}
          <span className="grow" />
          <span className="n s14">{rate(l.bytesInPerSecond)}</span><span className="t2">down</span>
          <span className="n s14" style={{ marginLeft: 4 }}>{rate(l.bytesOutPerSecond)}</span><span className="t2">up</span>
        </div>
      </>}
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
    <Card data-flip={port.path}>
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
/** What the Android app has plugged in: a module is woken at its own speed, an autopilot is opened as it is. */
function NativePorts() {
  const ports = useNativePorts((s) => s.ports), links = useLinkList(), busy = useNativePorts((s) => s.busy)
  const free = ports.filter((p) => !links.some((l) => l.state !== 'closed' && l.label === p.label))
  if (!free.length) return <span className="s12 t2" role="status">{ports.length ? 'All USB devices in use' : 'Plug in a TitanLRS TX or an autopilot by USB'}</span>
  return free.map((p) => (
    <Card row key={p.id}>
      <Icon name={p.net ? 'net' : 'plug'} className="t2" />
      <div className="col grow"><span className="bb el">{p.label}</span><span className="s12 t2 el">{busy === p.id ? 'Looking for its speed' : p.net ? 'UDP over USB' : 'USB serial'}</span></div>
      <Button size="small" variant="primary" busy={busy === p.id} disabled={busy !== undefined} aria-label={`Connect to ${p.label}`} onClick={() => void connectNative(p)}>Connect</Button>
    </Card>
  ))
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

function OptionsDialog({ onClose }: { onClose(): void }) {
  const { getParams, readOnly } = useConnectOptions()
  return (
    <Dialog title="Connection Options" width={660} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>OK</Button>}>
      <section className="col g8" aria-label="New links">
        <h3 className="cap">New links, until TitanGCS is closed</h3>
        <Checkbox checked={getParams} onChange={(on) => useConnectOptions.setState({ getParams: on })}>Get the parameters when connecting</Checkbox>
        <Checkbox checked={readOnly} onChange={(on) => useConnectOptions.setState({ readOnly: on })}>Listen only: send nothing to the vehicle</Checkbox>
      </section>
      {!inBrowser && <><NetworkDiscovery /><AutoListEditor /></>}
    </Dialog>
  )
}
