/** SETUP, RTK/GPS Inject. TP ConfigSerialInjectGPS.cs and its Layout. */
import './rtk.css'
import type { BasePosition, RtkStatus } from '@tpn/core/api/rtk.ts'
import type { SerialPortInfo } from '@tpn/core/api/link.ts'
import { parseBasePos } from '@tpn/core/rtcm/positions.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Card, Checkbox, Field, NumberField, prompt, Select, showError } from '../../../components/index.ts'
import { MapMarker, MapView, useMap, VehicleLayer } from '../../../map/index.ts'
import { AllowPort } from '../../../connection/AllowPort.tsx'
import { inBrowser } from '../../../stores/browser.ts'
import { desktop, link, useField, useSelectedVehicle, useSetting } from '../../../stores/index.ts'
import { Setting, SetupPage, Table, Tr } from '../mandatory/parts.tsx'
import { keys, levels, networks, Septentrio, septentrioCorrections, septentrioPosition, setPosition, start, surveyOptions, Ublox, Unicore, useNtrip, useRtkStatus } from './start.ts'

const bauds = [2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 115200, 230400, 460800, 500000, 1000000]
const tell = (title: string, work: Promise<unknown>) => void work.catch((e: unknown) => showError(title, e))
const fixes = ['No GPS', 'No Fix', '2D Fix', '3D Fix', 'DGPS', 'RTK Float', 'RTK Fixed', 'Static', 'PPP']
const time = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const Number_ = ({ k, start: first, ...rest }: { k: string; start: number; label: string; unit?: string; min?: number; max?: number; step?: number; decimals?: number; disabled?: boolean }) => {
  const [value, set] = useSetting(k, first)
  const { label, ...others } = rest
  return <NumberField value={value} onChange={set} width={130} aria-label={label} {...others} />
}
const Tick = ({ k, start: first, children, disabled, onSet }: { k: string; start: boolean; children: ReactNode; disabled?: boolean; onSet?: () => void }) => {
  const [value, set] = useSetting(k, first)
  return <Checkbox checked={value} disabled={disabled} onChange={(v) => { set(v); onSet?.() }}>{children}</Checkbox>
}

function Source({ status, on }: { status: RtkStatus | undefined; on: boolean }) {
  const [source, setSource] = useSetting(keys.port, '')
  const [baud, setBaud] = useSetting(keys.baud, 115200)
  const [auto, setAuto] = useSetting(keys.auto, true)
  const [type, setType] = useSetting(keys.type, Ublox)
  const [ntrip, setNtrip] = useSetting(keys.ntrip, '')
  const tcp = source === 'TCP Client', network = source in networks
  const [host, setHost] = useSetting(tcp ? keys.tcpHost : keys.udpHost, '127.0.0.1')
  const { gga, v1 } = useNtrip()
  const [ports, setPorts] = useState<SerialPortInfo[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const ask = () => link.call('ports.list', {}).then(setPorts, () => undefined)
    void ask()
    const t = setInterval(() => void ask(), 3000)
    return () => clearInterval(t)
  }, [])
  const options = [...ports.map((p) => ({ value: p.path, label: p.description || p.path })), ...(inBrowser ? [] : Object.entries(networks).map(([value, label]) => ({ value, label })))]
  if (source && !options.some((o) => o.value === source)) options.unshift({ value: source, label: `${source} (not there)` })
  const press = async () => {
    if (on) return link.call('rtk.stop', {})
    setBusy(true)
    await start().finally(() => setBusy(false))
  }
  const state = status?.state ?? 'stopped'
  return (
    <Card title="Where the corrections come from">
      <Setting name="Source"><Select label="Source" width={220} value={source || undefined} options={options} onChange={setSource} disabled={on} placeholder="Choose one" /></Setting>
      {inBrowser && !on && <Setting name=""><AllowPort /></Setting>}
      {source === 'NTRIP' && <>
        <Setting name="Address"><Field aria-label="Address" width={220} value={ntrip} onChange={setNtrip} disabled={on} placeholder="http://user:password@host:2101/mount" /></Setting>
        <Setting name={<Checkbox checked={gga} disabled={on} onChange={(v) => useNtrip.setState({ gga: v })}>Send the vehicle's position</Checkbox>} hint="Sends where the vehicle is (NMEA GGA), or home until its GPS has a fix. A service that makes up a base station near you (VRS) needs it." />
        <Setting name={<Checkbox checked={v1} disabled={on} onChange={(v) => useNtrip.setState({ v1: v })}>NTRIP version 1.0</Checkbox>} hint="Older services, such as one of RTKLIB, don't know version 2.0." />
      </>}
      {(tcp || source === 'UDP Client') && <Setting name="Address"><Field aria-label="Address" width={220} value={host} onChange={setHost} disabled={on} /></Setting>}
      {network && source !== 'NTRIP' && <Setting name="Port"><Number_ key={source} k={tcp ? keys.tcpPort : keys.udpPort} start={tcp ? 5760 : 14550} label="Port" min={1} max={65535} decimals={0} disabled={on} /></Setting>}
      {source && !network && <Setting name="Speed"><Select label="Speed" width={220} value={baud} options={bauds.map((b) => ({ value: b, label: String(b) }))} onChange={setBaud} disabled={on} /></Setting>}
      {source !== 'NTRIP' && <>
        <Setting name={<Checkbox checked={auto} disabled={on} onChange={setAuto}>Set up the receiver</Checkbox>} hint="Sets up the receiver on this port to send corrections, as it is connected." />
        {auto && <Setting name="Receiver" indent><Select label="Receiver" width={220} value={type} disabled={on} onChange={setType} options={[{ value: Ublox, label: 'u-blox F9P or M8P' }, { value: Septentrio, label: Septentrio }, { value: Unicore, label: Unicore }]} /></Setting>}
      </>}
      <div className="fx g8">
        <Button variant={on ? 'default' : 'primary'} disabled={!source && !on} busy={busy && state === 'stopped'} onClick={() => tell('RTK/GPS Inject', press().catch((e: unknown) => { if (!/Canceled/.test(String(e))) throw e }))}>{on ? 'Disconnect' : 'Connect'}</Button>
        <span role="status" className={`s12 ${state === 'connected' ? (status!.text ? 'yl' : 'gn') : state === 'reconnecting' ? 'yl' : 't2'}`} style={{ marginLeft: 'auto', overflowWrap: 'anywhere' }}>
          {state === 'connected' ? status!.text || `Connected, ${status!.received} B/s` : status?.text || (state === 'stopped' ? 'Not connected' : '')}</span>
      </div>
    </Card>
  )
}

function Base({ status, on, onSave }: { status: RtkStatus | undefined; on: boolean; onSave: () => void }) {
  const [type] = useSetting(keys.type, Ublox), [used] = useSetting(keys.position, ''), [fixed] = useSetting(keys.fixed, false)
  const ready = status?.state === 'connected'
  const septentrio = (p: object) => ready && tell('Septentrio', link.call('rtk.septentrio', p))
  // the settings are kept in the same tick, but the component draws later
  const corrections = () => void setTimeout(() => septentrio({ corrections: septentrioCorrections() }))
  if (type === Unicore) return <Card title="Base station"><p className="t2 s12">The receiver measures its own position as it is connected, in a survey of a few minutes. It is done once the base position stops changing.</p></Card>
  if (type === Septentrio) return (
    <Card title="Base station">
      <p className="t2 s12">Put its antenna where it sees the whole sky, and keep it there.</p>
      <Setting name={<Tick k={keys.fixed} start={false}>Fixed position</Tick>} hint="Enter a fixed position for the base station antenna instead of letting the receiver determine it automatically. This can improve the precision of the corrections." />
      <Setting indent name="Latitude"><Number_ k={keys.lat} start={0} label="Latitude" unit="°" min={-90} max={90} decimals={9} disabled={!fixed} /></Setting>
      <Setting indent name="Longitude"><Number_ k={keys.lng} start={0} label="Longitude" unit="°" min={-180} max={180} decimals={9} disabled={!fixed} /></Setting>
      <Setting indent name="Altitude"><Number_ k={keys.alt} start={0} label="Altitude" unit="m" min={-1000} max={30000} decimals={4} disabled={!fixed} /><Button disabled={!ready} onClick={() => septentrio({ position: septentrioPosition() })}>Set</Button></Setting>
      <Setting name="Satellites to send corrections for" hint="Choose what constellations the receiver outputs corrections for. More constellations result in a higher data rate." />
      <div className="fx g16 wrap">
        <Tick k={keys.gps} start onSet={corrections}>GPS</Tick><Tick k={keys.glonass} start onSet={corrections}>GLONASS</Tick><Tick k={keys.galileo} start onSet={corrections}>Galileo</Tick><Tick k={keys.beidou} start onSet={corrections}>BeiDou</Tick>
      </div>
      <Level onSet={corrections} />
      <Setting name="Sends them every"><Number_ k={keys.interval} start={1} label="Sends them every" unit="s" min={0.1} max={600} /><Button disabled={!ready} onClick={corrections}>Set</Button></Setting>
    </Card>
  )
  const position = parseBasePos(used), survey = status?.survey
  const again = () => {
    setPosition(undefined)
    if (ready) tell('Survey Again', link.call('rtk.survey', surveyOptions()))
  }
  return (
    <Card title="Base station">
      <p className="t2 s12">The receiver measures its own position first, in a survey. Put its antenna where it sees the whole sky, and keep it there.</p>
      <Setting name="Position to within" hint="The survey is done once the position is as near as this, and it has gone on for at least the time under it."><Number_ k={keys.accuracy} start={2} label="Position to within" unit="m" min={0.01} max={100} step={0.1} decimals={3} /></Setting>
      <Setting name="and for at least" indent><Number_ k={keys.seconds} start={60} label="and for at least" unit="s" min={1} max={86400} step={10} decimals={0} /></Setting>
      <Setting name={<Tick k={keys.newer} start>Newer receivers</Tick>} hint="Has it send the newer messages (MSM7), with more satellites in them. Both receivers have to know them." />
      {position ? <Setting name="Uses a saved position" hint={`${position.name ? `${position.name}. ` : ''}Only right with the antenna where it was.`} />
        : !on || !survey ? <Setting name="Survey" hint="Starts once the receiver is connected." />
          : <div className="fx g16" aria-label="Survey" role="group">
            <div className="col"><span className={`n ${survey.valid ? 'gn' : 'yl'}`} style={{ fontSize: 26 }}>{survey.accuracy.toFixed(2)} <span className="s12 t2">m</span></span><span className="cap">Survey accuracy</span></div>
            <div className="col"><span className="n" style={{ fontSize: 26 }}>{time(survey.duration)}</span><span className="cap">Surveying for</span></div>
            <span className="s12 t2" style={{ alignSelf: 'center' }}>{survey.valid ? 'Done' : survey.active ? 'In progress' : 'Not running'}, {survey.observations} observations</span>
          </div>}
      <div className="fx g6">
        <Button disabled={!ready && !position} onClick={again}>Survey Again</Button>
        <Button disabled={!status?.base || (status.base.lat === 0 && status.base.lng === 0)} onClick={onSave}>Save Position</Button>
      </div>
    </Card>
  )
}
function Level({ onSet }: { onSet: () => void }) {
  const [level, setLevel] = useSetting(keys.level, 1)
  return <Setting name="Detail" hint="Choose the amount of detail in the RTCM messages. Higher values result in a higher data rate."><Select label="Detail" width={130} value={level} options={levels.map((label, value) => ({ value, label }))} onChange={(v) => { setLevel(v); onSet() }} /></Setting>
}

const systems = [['GPS', 'G'], ['GLONASS', 'R'], ['Galileo', 'E'], ['BeiDou', 'B'], ['QZSS', 'Q']] as const
function Live({ status }: { status: RtkStatus | undefined }) {
  const fix = useField('gpsstatus', 0)
  const vehicle = useSelectedVehicle()
  const ago = (ms: number | undefined, within: number) => ms === undefined ? <span className="t3">Not yet</span> : ms <= within * 1000 ? <span>Receiving</span> : <span className="yl">{ms < 120_000 ? `${Math.round(ms / 1000)} s ago` : `${Math.round(ms / 60_000)} min ago`}</span>
  return (
    <Card title="What comes in and goes out">
      <div className="fx g16 wrap s12"><span className="t2">Received <b className="n">{status?.received ?? 0} B/s</b></span><span className="t2">Sent to the vehicle <b className="n">{status?.sent ?? 0} B/s</b></span><span className="t2">The vehicle's GPS <b>{vehicle ? fixes[fix] ?? fix : 'No vehicle'}</b></span></div>
      <div className="heard s12" role="group" aria-label="Heard from the base">
        <span className="b">Base</span><span className="n t2">{status?.base ? `${status.base.lat.toFixed(7)}, ${status.base.lng.toFixed(7)}, ${status.base.alt.toFixed(2)} m` : ''}</span>{ago(status?.heard.Base, 20)}
        {systems.map(([name, s]) => {
          const list = status?.satellites[s] ?? []
          return [<span key={name} className="b">{name}</span>,
            <span key={`${name}s`} className="snr" data-tip={list.map((a) => `${s}${a.prn}: ${a.snr} dB`).join(', ') || undefined}>{list.map((a) => <i key={a.prn} className={a.snr >= 40 ? 'good' : ''} style={{ height: `${Math.min(100, (a.snr / 55) * 100)}%` }} />)}</span>,
            <span key={`${name}a`}>{ago(status?.heard[name], 5)}</span>]
        })}
      </div>
      {!!status?.tooLong && <p className="yl s12">{`${status.tooLong} messages were too long for MAVLink, and not sent.`}</p>}
      <div className="fx g8"><span className="s12 t2 grow" aria-label="Messages">{status?.messages.map((m) => `${m.name} (${m.count})`).join(', ') || 'None yet'}</span><Button size="small" disabled={!status?.messages.length} onClick={() => tell('Clear', link.call('rtk.clearMessages', {}))}>Clear</Button></div>
    </Card>
  )
}

function Center({ at }: { at: { lat: number; lng: number } | null }) {
  const map = useMap()
  const was = useRef<string>(undefined)
  useEffect(() => {
    const now = at ? `${at.lat.toFixed(4)},${at.lng.toFixed(4)}` : undefined
    if (at && now !== was.current && (at.lat !== 0 || at.lng !== 0)) map.jumpTo({ center: [at.lng, at.lat] })
    was.current = now
  }, [map, at])
  return null
}
export default function Rtk() {
  const status = useRtkStatus()
  const on = status !== undefined && status.state !== 'stopped'
  const [source] = useSetting(keys.port, ''), [auto] = useSetting(keys.auto, true), [type] = useSetting(keys.type, Ublox), [used] = useSetting(keys.position, '')
  const [provider] = useSetting('MapType', '')
  const [saved, setSaved] = useState<BasePosition[]>([])
  const dir = useRef('')
  useEffect(() => {
    tell('Saved positions', desktop.call('app.info', {}).then(async ({ dataDir }) => {
      dir.current = dataDir
      setSaved(await link.call('rtk.positions', { dataDir }))
    }))
  }, [])
  const change = (positions: BasePosition[]) => {
    setSaved(positions)
    tell('Saved positions', link.call('rtk.savePositions', { dataDir: dir.current, positions }))
  }
  const save = async () => {
    const at = status?.base
    if (!at) return
    const name = await prompt({ title: 'Save Position', label: 'Enter a name for this position', action: 'Save' })
    if (name == null) return
    const p = { ...at, name }
    change([...saved, p])
    use(p)
  }
  const use = (p: BasePosition) => {
    setPosition(p)
    if (status?.state === 'connected' && type === Ublox && auto) tell('Use', link.call('rtk.usePosition', p))
  }
  const inUse = (p: BasePosition) => {
    const u = parseBasePos(used)
    return u !== undefined && u.lat === p.lat && u.lng === p.lng && u.alt === p.alt
  }
  const ublox = auto && source !== 'NTRIP' && type === Ublox
  const edit = (i: number, c: Partial<BasePosition>) => change(saved.map((p, n) => (n === i ? { ...p, ...c } : p)))
  const base = status?.base && (status.base.lat !== 0 || status.base.lng !== 0) ? status.base : null
  return (
    <SetupPage title="RTK/GPS Inject">
      <div className="rtk">
        <div className="col g6">
          <Source status={status} on={on} />
          {auto && source !== 'NTRIP' && source !== '' && <Base status={status} on={on} onSave={() => void save()} />}
          <Live status={status} />
        </div>
        <div className="col g6">
          <div className="mapbox"><MapView provider={provider} remember="rtkmap" label="Base station">
            <VehicleLayer />
            {base && <><Center at={base} /><MapMarker at={base}><div className="base" data-tip="Base" /></MapMarker></>}
          </MapView></div>
          {ublox && <Card title="Saved positions">
            <div className="fx g8"><span className="t2 s12 grow">With the antenna back at one of these, the base station works at once, without a survey.</span><Button size="small" onClick={() => change([...saved, { lat: 0, lng: 0, alt: 0, name: 'New position' }])}>Add Position</Button></div>
            {saved.length === 0 ? <p className="t3 s12">None yet. Save the position once it is found, or add one that you know.</p> : (
              <Table label="Saved positions" columns="minmax(110px,1fr) 130px 130px 96px auto" heads={['Name', 'Latitude', 'Longitude', 'Altitude', '']}>
                {saved.map((p, i) => <Tr key={i} now={inUse(p)} label={p.name} cells={[
                  <Field small aria-label="Name" value={p.name} onChange={(name) => edit(i, { name })} />,
                  <NumberField small aria-label="Latitude" value={p.lat} min={-90} max={90} decimals={9} onChange={(lat) => edit(i, { lat })} />,
                  <NumberField small aria-label="Longitude" value={p.lng} min={-180} max={180} decimals={9} onChange={(lng) => edit(i, { lng })} />,
                  <NumberField small aria-label="Altitude" value={p.alt} min={-1000} max={30000} decimals={3} onChange={(alt) => edit(i, { alt })} />,
                  <span className="fx g6"><Button size="small" disabled={inUse(p)} onClick={() => use(p)}>{inUse(p) ? 'In use' : 'Use'}</Button><Button size="small" variant="danger-text" onClick={() => {
                    if (inUse(p)) setPosition(undefined)
                    change(saved.filter((_, n) => n !== i))
                  }}>Delete</Button></span>]} />)}
              </Table>)}
          </Card>}
        </div>
      </div>
    </SetupPage>
  )
}
