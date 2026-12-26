/** TP Plugins/Dowding/DowdingUI.cs: the service, the antenna tracker that follows a contact, and Cursor on Target in. */
import { useEffect, useState } from 'react'
import type { DowdingPart } from '@tgcs/core/api/dowding.ts'
import { keyOf } from '@tgcs/core/outputs/dowding.ts'
import { Button, Card, Checkbox, Field, prompt, Select, showError, showMessage, toast } from '../../components/index.ts'
import { link, readSetting, useSetting, useSettingsFrom, useVehicleList, vehicleName, writeSetting } from '../../stores/index.ts'
import { Bar, EndpointRows, endpointOf, Row } from '../../windows/outputs/parts.tsx'
import { listen, useDowding } from './store.ts'

const AT = 'Dowding_tracker', COT = 'Dowding_cot'
const parse = (s: string): number | undefined => (s.trim() === '' || !Number.isFinite(Number(s.trim())) ? undefined : Number(s.trim()))

/** The button of one part, with its status */
function PartBar({ part, title, start, stop }: { part: DowdingPart; title: string; start(): Promise<unknown> | undefined; stop(): Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  const press = () => {
    const p = part.running ? stop() : start()
    if (!p) return
    setBusy(true)
    p.catch((e: unknown) => showError(title, e)).finally(() => { setBusy(false) })
  }
  return <Bar status={part.status} tone={part.tone}><Button variant={part.running ? 'default' : 'primary'} busy={busy} onClick={press}>{part.running ? 'Stop' : 'Connect'}</Button></Bar>
}

export default function Dowding() {
  useEffect(listen, [])
  const s = useDowding()
  useSettingsFrom(AT)
  useSettingsFrom(COT)
  const [server, setServer] = useSetting('Dowding_server', '')
  const [username, setUsername] = useSetting('Dowding_username', '')
  const [enabled, setEnabled] = useSetting('Dowding_enabled', false)
  // not kept: the token the service gives is
  const [password, setPassword] = useState('')
  const [lat, setLat] = useSetting('Dowding_trackerlat', '')
  const [lng, setLng] = useSetting('Dowding_trackerlng', '')
  const [hae, setHae] = useSetting('Dowding_trackerhae', '')
  const [busy, setBusy] = useState<string>()
  const vehicles = useVehicleList()
  const run = (what: string, f: () => Promise<void>) => {
    setBusy(what)
    f().catch((e: unknown) => showError('Dowding', e)).finally(() => { setBusy(undefined) })
  }
  const verify = () => run('verify', async () => {
    const { token } = await link.call('dowding.verify', { server, username, password }).catch(() => { throw new Error('Username or password invalid') })
    setServer(server.trim())
    writeSetting('Dowding_token', token)
    await showMessage('Dowding', 'Verified!')
  })
  const home = (): { lat: number; lng: number; alt: number } | string => {
    const a = parse(lat), b = parse(lng), c = parse(hae)
    if (a === undefined || a < -90 || a > 90) return 'Invalid Location lat'
    if (b === undefined || b < -180 || b > 180) return 'Invalid Location lng'
    if (c === undefined) return 'Invalid Location hae'
    return { lat: a, lng: b, alt: c }
  }
  const target = s.target === null ? '' : 'tick' in s.target ? `t:${s.target.tick}` : `v:${s.target.vehicle}`
  const targets = [
    { value: '', label: 'Nothing' },
    ...s.ticks.map((t) => ({ value: `t:${keyOf(t)}`, label: [t.vendor, t.model, keyOf(t)].filter(Boolean).join(' ') })),
    ...vehicles.map((v) => ({ value: `v:${v.key}`, label: vehicleName(v) })),
  ]
  const follow = (v: string) => void link.call('dowding.track', { target: v === '' ? null : v.startsWith('t:') ? { tick: v.slice(2) } : { vehicle: v.slice(2) } }).catch((e: unknown) => showError('Dowding', e))
  return (
    <div className="col g8">
      <Card title="Dowding">
        <Row name="Server"><Field onCard aria-label="Server" width={260} value={server} onChange={setServer} placeholder="host or host:port" disabled={s.running} /></Row>
        <Row name="Username"><Field onCard aria-label="Username" width={260} value={username} onChange={setUsername} disabled={s.running} /></Row>
        <Row name="Password" hint="Not kept: Verify keeps the token the service gives"><Field onCard type="password" aria-label="Password" width={260} value={password} onChange={setPassword} disabled={s.running} /></Row>
        <Row name="">
          <Button busy={busy === 'verify'} disabled={!server.trim() || !username || !password} onClick={verify}>Verify</Button>
          <Button onClick={() => void prompt({ title: 'Token', label: 'Enter your token', value: '' }).then((t) => { if (t !== null) { writeSetting('Dowding_token', t.trim()); toast({ title: 'Token', text: 'Token saved' }) } })}>Token</Button>
          <Checkbox label="Enable" tip="Start when the app starts, with the token" checked={enabled} onChange={setEnabled}>Enable</Checkbox>
        </Row>
        <PartBar part={s} title="Dowding" stop={() => link.call('dowding.stop', {})} start={() => {
          const token = readSetting('Dowding_token', '')
          if (!server.trim()) return void showMessage('Dowding', 'Dowding invalid settings')
          return link.call('dowding.start', { server: server.trim(), ...(username && password ? { username, password } : {}), ...(token ? { token } : {}) })
        }} />
      </Card>
      <Card title="Track">
        <Row name="Follow" hint={`${s.ticks.length} contacts heard of`}><Select onCard label="Follow" width={260} value={target} options={targets} onChange={follow} /></Row>
      </Card>
      <Card title="Antenna tracker">
        <EndpointRows prefix={AT} name="Tracker port" baud={57600} disabled={s.tracker.running} />
        <Row name="Tracker Lat"><Field onCard aria-label="Tracker Lat" width={260} value={lat} onChange={setLat} /></Row>
        <Row name="Tracker Long"><Field onCard aria-label="Tracker Long" width={260} value={lng} onChange={setLng} /></Row>
        <Row name="Tracker HAE"><Field onCard aria-label="Tracker HAE" width={260} value={hae} onChange={setHae} end="m" /></Row>
        <Row name="">
          <Button busy={busy === 'home'} disabled={!s.tracker.running} onClick={() => {
            const h = home()
            if (typeof h === 'string') return void showMessage('ERROR', h)
            run('home', async () => { toast({ title: 'Set as home', text: `The tracker answered ${await link.call('dowding.trackerHome', h)}` }) })
          }}>Set as home</Button>
        </Row>
        <PartBar part={s.tracker} title="Antenna tracker" stop={() => link.call('dowding.trackerStop', {})} start={() => {
          const to = endpointOf(AT, 57600), h = home()
          if (!to) return void showMessage('Antenna tracker', 'Choose the tracker port')
          return link.call('dowding.trackerConnect', { to, home: typeof h === 'string' ? { lat: 0, lng: 0, alt: 0 } : h })
        }} />
      </Card>
      <Card title="Cursor on Target in">
        <EndpointRows prefix={COT} name="Listen on" baud={57600} disabled={s.cot.running} />
        <PartBar part={s.cot} title="Cursor on Target" stop={() => link.call('dowding.cotStop', {})} start={() => {
          const from = endpointOf(COT, 57600)
          if (!from) return void showMessage('Cursor on Target', 'Choose where it comes from')
          return link.call('dowding.cotStart', { from })
        }} />
      </Card>
    </div>
  )
}
