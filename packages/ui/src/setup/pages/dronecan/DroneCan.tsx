/** SETUP, DroneCAN/UAVCAN. TP ConfigDroneCAN.cs and its Layout. */
import { AllowPort } from '../../../connection/AllowPort.tsx'
import './dronecan.css'
import type { CanWay } from '@tgcs/core/api/dronecan.ts'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { typeNames, typeOf } from '@tgcs/core/dronecan/dsdl.ts'
import { useEffect, useRef, useState } from 'react'
import { Button, Checkbox, confirm, cx, MenuButton, Select, showError, showMessage, useContextMenu, type MenuEntry } from '../../../components/index.ts'
import { desktop, link, useSelectedVehicle, useSetting } from '../../../stores/index.ts'
import { showWindow } from '../../../windows/WindowHost.tsx'
import { SetupPage, Table, Tr } from '../mandatory/parts.tsx'
import { checkForUpdate, elsewhere, health, lasting, mode, useCan, useCanState } from './can.ts'
import { working } from '../working.ts'
import { gpsOverTcp, NodePane, restart, update } from './Node.tsx'

const ways = { MAVLinkCAN1: 'MAVLink, CAN 1', MAVLinkCAN2: 'MAVLink, CAN 2', SLCAN: 'SLCAN', MCastCan1: 'Multicast, CAN 1', MCastCan2: 'Multicast, CAN 2' } as const
type Way = keyof typeof ways
/** those this page goes by; 0 is those of nodes that have no ID yet. TP _wanted */
const wanted = [0, ...['NodeStatus', 'GetNodeInfo', 'RestartNode', 'param.GetSet', 'param.ExecuteOpcode', 'file.BeginFirmwareUpdate', 'file.Read', 'file.GetInfo', 'dynamic_node_id.Allocation', 'debug.LogMessage'].map((n) => typeOf(`uavcan.protocol.${n}`).id)]
const levels = ['Debug', 'Info', 'Warning', 'Error']

function Filter({ filter }: { filter: number[] | null }) {
  const set = (ids: number[] | null) => void link.call('dronecan.filter', { ids }).catch((e) => showError('Messages', e))
  // as it was last, while all are on
  const kept = useRef(wanted)
  useEffect(() => { if (filter) kept.current = filter }, [filter])
  const all = [...new Map(typeNames().map((n) => [typeOf(n).id, n] as const).filter(([id]) => id >= 0))].sort((a, b) => a[1].localeCompare(b[1]))
  const entries: MenuEntry[] = [{ label: 'All messages', checked: filter === null, onSelect: () => set(filter ? null : kept.current) }, 'divider',
    ...all.map(([id, name]) => ({ label: name, end: String(id), checked: (filter ?? kept.current).includes(id), onSelect: () => {
      const now = filter ?? kept.current
      set(now.includes(id) ? now.filter((x) => x !== id) : [...now, id])
    } }))]
  return <MenuButton label="Which messages the autopilot passes on" entries={entries}>{filter ? `${filter.length} kinds of messages` : 'All messages'}</MenuButton>
}

export default function DroneCan() {
  const can = useCanState(), vehicle = useSelectedVehicle()
  const { log, picked, newer, of } = useCan()
  const [way, setWay] = useSetting('dronecan_interface', vehicle ? 'MAVLinkCAN1' : 'SLCAN')
  const [check, setCheck] = useSetting('dronecan_updatecheck', false)
  const [save, setSave] = useState(false), [exit, setExit] = useState(true)
  const [adapters, setAdapters] = useState<{ name: string; address: string }[]>([]), [adapter, setAdapter] = useState('')
  const [ports, setPorts] = useState<SerialPortInfo[]>([]), [port, setPort] = useState(''), [baud, setBaud] = useSetting('dronecan_baud', 115200)
  const mine = way in ways ? (way as Way) : 'MAVLinkCAN1'
  const open = can.state === 'open', closed = can.state === 'closed'
  const multicast = mine.startsWith('MCast'), direct = mine === 'SLCAN' && !vehicle
  useEffect(() => {
    if (multicast) link.call('dronecan.adapters', {}).then((a) => {
      setAdapters(a)
      setAdapter((was) => (a.some((x) => x.address === was) ? was : (a.find((x) => !x.address.startsWith('127.')) ?? a[0])?.address ?? ''))
    }, () => undefined)
    if (direct) link.call('ports.list', {}).then(setPorts, () => undefined)
  }, [multicast, direct])
  // leaving the page lets the bus go, as in TP
  const leaving = useRef(exit)
  useEffect(() => { leaving.current = exit }, [exit])
  useEffect(() => () => void link.call('dronecan.disconnect', { exit: leaving.current }).catch(() => undefined), [])
  // each node once, as it says what it is
  const checked = useRef(new Set<string>())
  useEffect(() => {
    if (!check) return
    for (const n of can.nodes) {
      const key = n.info && `${n.id} ${n.info.uniqueId} ${n.info.commit ?? ''}`
      if (!key || n.id === can.own || checked.current.has(key)) continue
      checked.current.add(key)
      void checkForUpdate(n)
    }
  }, [can, check])

  const connect = async () => {
    let to: CanWay
    if (mine === 'SLCAN' && vehicle) {
      if (!(await confirm({ title: 'SLCAN', text: 'SLCAN takes over the link: MAVLink stops, and the vehicle is no longer connected. Parameters of the autopilot are changed for it (CAN_SLCAN_CPORT, CAN_SLCAN_TIMOUT, CAN_SLCAN_SERNUM and CAN_P1_DRIVER).', action: 'Continue' }))) return
      const { transport } = await link.call('dronecan.prepareSlcan', { vehicle: vehicle.key, bus: 1 })
      if (!transport) return showMessage('SLCAN', 'SLCAN is on now, but the autopilot has to be rebooted before it can be used. Reboot it, then connect here again.')
      await link.call('link.disconnect', { linkId: vehicle.linkId })
      to = { kind: 'slcan', transport }
    } else if (mine === 'SLCAN') {
      if (!port) return showMessage('SLCAN', 'Choose the port of the SLCAN adapter first.')
      to = { kind: 'slcan', transport: { kind: 'serial', path: port, baud } }
    } else if (multicast) to = { kind: 'multicast', bus: mine === 'MCastCan1' ? 1 : 2, adapter }
    else {
      if (!vehicle) return showMessage('DroneCAN/UAVCAN', 'Connect to the vehicle first.')
      to = { kind: 'mavlink', vehicle: vehicle.key, bus: mine === 'MAVLinkCAN1' ? 1 : 2 }
    }
    const { logDir } = await desktop.call('app.info', {})
    useCan.setState({ log: [], picked: undefined, newer: {}, of: to.kind === 'mavlink' ? to.vehicle : undefined })
    checked.current.clear()
    await working('Connecting to the CAN bus', (o) => link.call('dronecan.connect', { way: to, ...(save && { logDir }) }, o))
  }
  const tell = (p: Promise<unknown>) => void p.catch((e: unknown) => showError('DroneCAN/UAVCAN', e))
  const others = can.nodes.filter((n) => n.id !== can.own), node = others.find((n) => n.id === picked)
  const entries = (): MenuEntry[] => {
    const n = useCan.getState().can.nodes.find((x) => x.id === useCan.getState().picked)
    const off = !n || n.id === can.own
    return [
      { label: 'Update Firmware', disabled: off, onSelect: () => void update(n!, 'newest') }, { label: 'Update to Beta Firmware', disabled: off, onSelect: () => void update(n!, 'beta') },
      { label: 'Update From a File...', disabled: off, onSelect: () => void update(n!, 'file') }, 'divider',
      { label: 'GPS Over TCP: Here3', disabled: off, onSelect: () => void gpsOverTcp(null) }, { label: 'GPS Over TCP: Here3+ or Here4', disabled: off, onSelect: () => void gpsOverTcp(n!.id) },
      { label: 'GPS Over TCP: Here3+ or Here4, Without Lock', disabled: off, onSelect: () => void gpsOverTcp(n!.id, false) }, 'divider',
      { label: 'Restart', disabled: off, tone: 'danger', onSelect: () => void restart(n!.id) },
    ]
  }
  const menu = useContextMenu(entries, 'Node')
  return (
    <SetupPage title="DroneCAN/UAVCAN">
      <div className="card"><div className="fx g10 wrap">
        <span className="t2">Connect by</span><Select label="Connect by" width={170} value={mine} disabled={!closed} options={Object.entries(ways).map(([value, label]) => ({ value: value as Way, label }))} onChange={setWay} />
        {multicast && <Select label="Network adapter" width={220} disabled={!closed} value={adapter} options={adapters.map((a) => ({ value: a.address, label: `${a.name}, ${a.address}` }))} onChange={setAdapter} />}
        {direct && <><AllowPort disabled={!closed} /><Select label="Port" width={220} disabled={!closed} value={port || undefined} placeholder="Port of the adapter" options={ports.map((p) => ({ value: p.path, label: p.description || p.path }))} onChange={setPort} />
          <Select label="Speed" width={110} disabled={!closed} value={baud} options={[57600, 115200, 230400, 460800, 921600].map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} /></>}
        <Button variant={closed ? 'primary' : 'default'} onClick={() => tell(closed ? connect() : link.call('dronecan.disconnect', { exit }))}>{closed ? 'Connect' : 'Disconnect'}</Button>
        <Checkbox checked={check} onChange={setCheck}>Check for updates</Checkbox>
        <Checkbox checked={save} disabled={!closed} onChange={setSave}>Log to a file</Checkbox>
        {mine === 'SLCAN' && <Checkbox checked={exit} onChange={setExit}>Exit SLCAN on leaving</Checkbox>}
        <span className="grow" />
        {mine.startsWith('MAVLink') && open && <Filter filter={can.filter} />}
        <Button disabled={!open} onClick={() => showWindow('dronecan-inspector')}>Inspector</Button>
      </div></div>
      {mine === 'SLCAN' && vehicle && closed && <p className="yl s12">SLCAN takes over the link: MAVLink stops, and the vehicle is no longer connected. To connect to it again, leave this page and wait 2 seconds.</p>}
      {open && elsewhere(of, vehicle?.key) && <p className="yl s12" role="status">These are the nodes of {elsewhere(of, vehicle?.key)}, not of the vehicle that is selected now. For those, disconnect here and connect again.</p>}
      {can.text && <p className="rd s12" role="status">{can.text}</p>}
      {can.gps && <div className="fx g8 s12"><span>{`The GPS${can.gps.node === null ? '' : ` of node ${can.gps.node}`} is at TCP port ${can.gps.port} of this computer (127.0.0.1), ${can.gps.connected ? 'a program is connected' : 'for a program such as u-center to connect to'}.`}</span><Button size="small" onClick={() => tell(link.call('dronecan.gpsStop', {}))}>Stop</Button></div>}
      <div className={cx('can-main', node && 'picked')}>
        <div className="col g10">
          {others.length === 0 && <div className="card can-empty">{open ? "Listening for nodes.\nIf none turns up, check the wiring and the power of the bus, and that the autopilot's CAN port is on."
            : mine === 'SLCAN' ? "Press Connect to find the nodes over SLCAN: those of the autopilot that is connected, or of a USB to CAN adapter."
            : multicast ? 'Press Connect to find the nodes of a bus that an autopilot or simulator sends over the network.'
            : vehicle ? "Press Connect to find the nodes on the autopilot's CAN bus, over the link it is connected by." : 'Connect to the vehicle first, then press Connect here to find the nodes on its CAN bus.'}</div>}
          {open && <div onContextMenu={menu.onContextMenu}>
            <Table label="Nodes" columns="44px minmax(170px,1fr) 124px 74px 96px 74px 110px" heads={['ID', 'Name', 'Mode', 'Health', 'Running for', 'Hardware', 'Firmware']}>
              <Tr label={`Node ${can.own}`} cells={[<span className="n b">{can.own}</span>, ...['This computer', 'Operational', 'OK', '', '', ''].map((t, i) => <span key={i} className="t2">{t}</span>)]} />
              {others.map((n) => {
                const [m, tone] = mode(n), [h, color] = health(n)
                return <div key={n.id} role="presentation" style={{ display: 'contents' }} onMouseDown={() => useCan.setState({ picked: n.id })}><Tr now={n.id === picked} label={`Node ${n.id}`} cells={[
                  <span className="n b">{n.id}</span>,
                  <button type="button" className={n.info ? 'b' : 't2'} style={{ textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis' }} onClick={() => useCan.setState({ picked: n.id })}>{n.info?.name ?? 'Asking for its name...'}</button>,
                  <span className={tone}>{m}</span>, <span className={color}>{h}</span>, <span className="n t2">{lasting(n.uptime)}</span>, <span className="n t2">{n.info?.hardware}</span>,
                  <span className="n">{n.info && <>{`${n.info.softwareMajor}.${n.info.softwareMinor}`}{newer[n.id] && <span className="ac">{` → ${newer[n.id]}`}</span>}</>}</span>]} /></div>
              })}
            </Table>
          </div>}
          {menu.menu}
          {open && <div className="can-log" role="log" aria-label="What the nodes say">{log.length === 0 ? <span className="t3">What the nodes say shows here.</span>
            : log.map((l, i) => <div key={`${l.at} ${log.length - i}`}><span className="t3 n">{new Date(l.at).toLocaleTimeString('en-GB')}</span><span className="n">{l.node}</span><span className={l.level === 3 ? 'rd' : l.level === 2 ? 'yl' : 't2'}>{levels[l.level] ?? l.level}</span><span className="t2">{l.source}</span><span>{l.text}</span></div>)}</div>}
        </div>
        {open && node && <NodePane key={node.id} n={node} newer={newer[node.id]} />}
      </div>
    </SetupPage>
  )
}
