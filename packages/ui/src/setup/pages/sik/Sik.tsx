/** SETUP, Sik Radio. TP Radio/Sikradio.cs and its Layout. */
import './sik.css'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { RadioPair, RadioState, Signal } from '@tgcs/core/sik/radio.ts'
import { formatSettingsFile, keyDigits, parseSettingsFile, plan, SYNCED, type Setting } from '@tgcs/core/sik/settings.ts'
import { Button, Card, confirm, Field, NumberField, Select, showError, showMessage, toast } from '../../../components/index.ts'
import { desktop, link, services } from '../../../stores/index.ts'
import { SetupPage } from '../mandatory/parts.tsx'
import { working } from '../working.ts'
import { groups, order } from './names.ts'
import { usePortWay } from './port.tsx'

type Side = 'local' | 'remote'
interface Edit { values: Record<string, number>; key: string | undefined }
const none: Edit = { values: {}, key: undefined }
const LEDS = 'https://ardupilot.org/copter/docs/common-sik-telemetry-radio.html'
const KEY = 'AESKEY'
const plain = (name: string) => name.replace('/', '_')
const valueOf = (s: Setting | undefined, e: Edit) => (s ? e.values[s.name] ?? s.value : undefined)

function Value({ setting: s, edit, label, onChange }: { setting: Setting | undefined; edit: Edit; label: string; onChange: (v: number) => void }) {
  if (!s) return null
  const value = valueOf(s, edit)!, changed = value !== s.value
  if (!s.choices || s.name === 'FORMAT') return <span className="n">{value}</span>
  if (!Array.isArray(s.choices)) return <NumberField small width={170} aria-label={label} decimals={0} value={value} min={s.choices.min} max={s.choices.max} changed={changed} onChange={onChange} />
  const isSwitch = s.choices.length === 2 && s.choices.every((c) => c.value < 2)
  return <Select label={label} width={170} value={value} changed={changed} options={s.choices.map((c) => ({ value: c.value, label: c.name ?? (isSwitch ? ['Off', 'On'][c.value]! : String(c.value)) }))} onChange={onChange} />
}

export default function Sik() {
  const { way, picker } = usePortWay('sik', "The vehicle's radio, over this connection")
  const [pair, setPair] = useState<RadioPair>(), [edits, setEdits] = useState<Record<Side, Edit>>({ local: none, remote: none })
  const [signal, setSignal] = useState<Signal>(), [watching, setWatching] = useState<AbortController>()
  const radios = { local: pair?.local, remote: pair?.remote }
  const edit = (side: Side, e: Partial<Edit>) => setEdits((all) => ({ ...all, [side]: { values: { ...all[side].values, ...e.values }, key: 'key' in e ? e.key : all[side].key } }))
  const setting = (side: Side, name: string) => radios[side]?.settings.find((s) => plain(s.name) === name)
  const digits = (side: Side) => {
    const level = setting(side, 'ENCRYPTION_LEVEL')
    return radios[side]?.key === null ? 0 : keyDigits(level, valueOf(level, edits[side]))
  }
  // what is shown is of the radio it was loaded from: not to be saved to another that is picked after
  const at = way && JSON.stringify(way), loaded = useRef<string>(undefined)
  useEffect(() => { if (pair && at && at !== loaded.current) setPair(undefined) }, [pair, at])
  const tell = (title: string, p: Promise<unknown>) => void p.catch((e: unknown) => showError(title, e))

  const load = async () => {
    const r = await working('Loading the settings', (o) => link.call('sik.load', { way: way! }, o))
    if (!r) return
    loaded.current = at
    setPair(r)
    setEdits({ local: none, remote: none })
    if (r.notes.length) await showMessage('Sik Radio', r.notes.join('\n'))
  }
  const save = async () => {
    const of = (side: Side) => {
      const r = radios[side]
      return r && plan(r.settings, edits[side].values, r.key === null ? null : edits[side].key ?? r.key)
    }
    const local = of('local')!, remote = of('remote')
    const errors = [...new Set([...local.errors, ...(remote?.errors ?? [])])]
    if (errors.length) return showError('Save', errors.join('\n'))
    const apart = remote && SYNCED.filter((n) => setting('local', n) && setting('remote', n) && valueOf(setting('local', n), edits.local) !== valueOf(setting('remote', n), edits.remote))
    if (apart?.length && !(await confirm({ title: 'Save', text: `These aren't the same on both radios, so they won't hear each other any more:\n${apart.join(', ')}`, action: 'Save anyway', danger: true }))) return
    if (!remote && pair && Object.keys(edits.local.values).some((n) => (SYNCED as readonly string[]).includes(n))
      && !(await confirm({ title: 'Save', text: "The remote radio isn't here. What you changed has to be the same on it, or the two won't hear each other.", action: 'Save' }))) return
    const r = await working('Saving the settings', (o) => link.call('sik.save', { way: way!, local: local.write, ...(remote && { remote: remote.write }) }, o))
    if (!r) return
    setPair(undefined)
    await (r.problems.length ? showError('Save', r.problems.join('\n')) : showMessage('Save', `Saved. ${remote ? 'The radios restart, and find each other again' : 'The radio restarts, and is back'} in a few seconds.`))
  }
  const copy = () => {
    const values: Record<string, number> = {}
    for (const n of SYNCED) if (setting('local', n) && setting('remote', n)) values[n] = valueOf(setting('local', n), edits.local)!
    edit('remote', { values, ...(radios.remote?.key !== null && { key: edits.local.key ?? radios.local?.key ?? '' }) })
    toast({ title: 'Copied what has to be the same. Save it to both radios.' })
  }
  const preset = (mavlink: number, window: number) => {
    for (const side of ['local', 'remote'] as const) edit(side, { values: { ...(setting(side, 'MAVLINK') && { MAVLINK: mavlink }), ...(setting(side, 'MAX_WINDOW') && { MAX_WINDOW: window }) } })
  }
  const toFile = async (side: Side) => {
    const r = radios[side]!
    const values: Record<string, number | string> = Object.fromEntries(r.settings.map((s) => [s.name, valueOf(s, edits[side])!]))
    if (digits(side)) values[KEY] = edits[side].key ?? r.key ?? ''
    await desktop.call('file.save', { title: 'Save to file', name: 'radio.txt', filters: [{ name: 'Settings', extensions: ['txt'] }], text: formatSettingsFile(values) })
  }
  const fromFile = async (side: Side) => {
    const f = await desktop.call('file.open', { title: 'Load from file', filters: [{ name: 'Settings', extensions: ['txt'] }] })
    if (!f) return
    const read = parseSettingsFile(f.text, (n) => n === KEY || !!radios[side]?.settings.find((s) => s.name === n)?.choices)
    const key = read.get(KEY)
    edit(side, { values: Object.fromEntries([...read].filter(([n, v]) => n !== KEY && /^\d+$/.test(v)).map(([n, v]) => [n, Number(v)])), ...(key !== undefined && { key }) })
  }
  const reset = async () => {
    if (!(await confirm({ title: 'Factory settings', text: 'Put both radios back to how they came? The settings they have are lost.', action: 'Reset', danger: true }))) return
    const r = await working('Factory settings', (o) => link.call('sik.reset', { way: way! }, o))
    if (!r) return
    setPair(undefined)
    await (r.problems.length ? showError('Factory settings', r.problems.join('\n')) : showMessage('Factory settings', r.remote ? 'Both radios are as they came. Load them to see how.' : 'The local radio is as it came. Load it to see how.'))
  }
  const failsafe = async (side: Side) => {
    const r = await working('R/C failsafe', (o) => link.call('sik.failsafe', { way: way!, remote: side === 'remote' }, o).then(() => true))
    if (r) await showMessage('R/C failsafe', 'The R/C signal as it is now is given out when the link is lost.')
  }
  const program = async (from: 'stable' | 'beta' | 'file') => {
    const path = from === 'file' ? await desktop.call('file.choosePath', { title: 'Firmware', directory: false, filters: [{ name: 'Firmware', extensions: ['ihx', 'hex', 'bin', 'gbl'] }] }) : undefined
    if (path === null) return
    const got = await working('Firmware', async (o) => {
      const { board } = await link.call('sik.identify', { way: way! }, o)
      return services.call('firmware.radio', path ? { path } : { board, beta: from === 'beta' }, o)
    })
    if (!got || !(await confirm({ title: 'Firmware', text: `Write ${got.name} to the radio that is plugged in? Once it is being written, leave the radio plugged in until it is done.`, action: 'Write firmware', danger: true }))) return
    const r = await working('Firmware', (o) => link.call('sik.program', { way: way!, name: got.name, data: got.data }, o).then(() => true), (p) => p.percent >= 0)
    setPair(undefined)
    if (r) await showMessage('Firmware', 'The firmware is written. Load the settings to see that the radio works.')
  }
  const watch = () => {
    if (watching) return watching.abort()
    const stop = new AbortController()
    setWatching(stop)
    link.call('sik.signal', { way: way! }, { signal: stop.signal, onProgress: setSignal }).catch((e: unknown) => { if (!stop.signal.aborted) void showError('Signal', e) }).finally(() => setWatching(undefined))
  }

  const off = !way || !!watching
  const known = pair ? [...pair.local.settings, ...(pair.remote?.settings ?? [])].map((s) => plain(s.name)) : []
  const shown = [...groups, { title: 'Others', rows: [...new Set(known)].filter((n) => !order.includes(n)).map((n) => [n, n, ''] as const) }].map((g) => ({ ...g, rows: g.rows.filter(([n]) => known.includes(n)) })).filter((g) => g.rows.length)
  const sides = ['local', 'remote'] as const
  const about = (title: string, of: (r: RadioState) => string | undefined) => (sides.some((s) => radios[s] && of(radios[s])) ? <div role="row" className="sikrow"><span role="cell" className="b">{title}</span>{sides.map((s) => <span role="cell" key={s}>{radios[s] && of(radios[s])}</span>)}<span role="cell" /></div> : null)
  const both = signal ? `${signal.local} and ${signal.remote}, noise ${signal.localNoise} and ${signal.remoteNoise}` : pair?.signal.replace(/\s+/g, ' ')
  return (
    <SetupPage title="Sik Radio" actions={<><span className="grow" />{picker(!!watching)}<Button disabled={off} onClick={() => void load()}>Load Settings</Button>
      <Button disabled={off || !pair?.remote} onClick={copy}>Copy to Remote</Button><Button variant="primary" disabled={off || !pair} onClick={() => void save()}>Save Settings</Button></>}>
      {!pair && <p className="t2">Pick the port and speed of the radio, with the vehicle&apos;s connection on that port closed. Turn the vehicle on, to have its radio here too. Then load the settings, change them in the table, and save them to both radios.</p>}
      {pair && <div className="sik" role="table" aria-label="Settings of the radios">
        <div role="row" className="sikrow th"><span role="columnheader">Setting</span><span role="columnheader">Local</span><span role="columnheader">Remote</span><span role="columnheader">What it does</span></div>
        {about('Version', (r) => r.version)}{about('Radio', (r) => r.boardText)}{about('Country', (r) => r.country)}
        <div role="row" className="sikrow"><span role="cell" className="b">Signal</span><span role="cell" style={{ gridColumn: '2/4' }}>{both}</span><span role="cell">{pair.remote ? '' : <span className="yl">The remote radio didn&apos;t answer.</span>}</span></div>
        {shown.map((g) => <Fragment key={g.title}><div className="cap sikgroup">{g.title}</div>
          {g.rows.map(([name, title, does]) => {
            const [l, r] = sides.map((s) => setting(s, name))
            const apart = l && r && (SYNCED as readonly string[]).includes(name) && valueOf(l, edits.local) !== valueOf(r, edits.remote)
            return <Fragment key={name}><div role="row" className="sikrow"><span role="cell" className="b">{title}</span>
              {sides.map((s) => <span role="cell" key={s}><Value setting={setting(s, name)} edit={edits[s]} label={`${title}, ${s}`} onChange={(v) => edit(s, { values: { [setting(s, name)!.name]: v } })} /></span>)}
              <span role="cell" className={apart ? 'rd b' : 't2'}>{apart ? 'Must match' : does}</span></div>
              {name === 'ENCRYPTION_LEVEL' && sides.some((s) => digits(s)) && <div role="row" className="sikrow"><span role="cell" className="b">Encryption key</span>
                {sides.map((s) => <span role="cell" key={s}>{digits(s) > 0 && <Field small width={170} aria-label={`Encryption key, ${s}`} maxLength={digits(s)} value={edits[s].key ?? radios[s]!.key ?? ''} onChange={(key) => edit(s, { key })} />}</span>)}
                <span role="cell" className="fx g8"><span className="t2">In hex digits: 0 to 9 and A to F</span><Button size="small" onClick={() => {
                  const key = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
                  for (const s of sides) if (digits(s)) edit(s, { key: key.slice(0, digits(s)) })
                }}>Random</Button></span></div>}
            </Fragment>
          })}</Fragment>)}
        <div className="sikrow"><span className="b">Files and failsafe</span>{sides.map((s) => <span key={s} className="fx g6 wrap">{radios[s] && <>
          <Button size="small" aria-label={`Load from file, ${s}`} onClick={() => tell('Load from file', fromFile(s))}>Load from file</Button><Button size="small" aria-label={`Save to file, ${s}`} onClick={() => tell('Save to file', toFile(s))}>Save to file</Button>
          {['GPO1_1R_COUT', 'GPO1_3SBUSOUT'].some((n) => setting(s, n)?.value === 1) && <Button size="small" aria-label={`Set R/C failsafe, ${s}`} onClick={() => void failsafe(s)}>Set R/C failsafe</Button>}</>}</span>)}<span /></div>
      </div>}
      <div className="sikcards">
        {pair && <Card title="What the link is for"><p className="t2">Standard MAVLink is best for telemetry. Low latency is for flying the vehicle with a joystick. Either one is set in the table for both radios, to be saved.</p>
          <div className="fx g8"><Button onClick={() => preset(1, 131)}>Standard MAVLink</Button><Button onClick={() => preset(2, 33)}>Low Latency</Button></div></Card>}
        <Card title="Signal"><p className="t2">How strong each radio hears the other, live. Nothing else passes between them meanwhile.</p><div className="fx g8"><Button disabled={!way} onClick={watch}>{watching ? 'Stop' : 'Watch the signal'}</Button>{watching && <span className="n" role="status">{both ?? 'Waiting for the radio'}</span>}</div></Card>
        <Card title="Status LEDs"><p className="t2">Green blinks while it looks for the other radio, and stays on once it has it. Red blinks while data goes out, and stays on while the radio waits for firmware.</p><div><Button onClick={() => void desktop.call('shell.openExternal', { url: LEDS })}>Open the guide</Button></div></Card>
        <Card title="Firmware"><p className="t2">Writes firmware to the local radio. For the remote one, plug that one into this computer.</p>
          <div className="fx g8 wrap"><Button disabled={off || way.kind === 'vehicle'} onClick={() => void program('stable')}>Upload Firmware</Button><Button disabled={off || way.kind === 'vehicle'} onClick={() => void program('beta')}>Upload Beta Firmware</Button>
            <Button disabled={off || way.kind === 'vehicle'} onClick={() => void program('file')}>Upload From a File...</Button></div></Card>
        <Card title="Factory settings"><p className="t2">Puts both radios back to how they came, and loses the settings they have.</p><div><Button variant="danger-text" disabled={off} onClick={() => void reset()}>Reset to Defaults</Button></div></Card>
      </div>
    </SetupPage>
  )
}
