/** The node that is picked: its parameters, firmware, files and counts. TP ConfigDroneCAN.Layout.cs, DroneCANParams.cs, DroneCANFileUI.cs. */
import type { CanNodeState } from '@tpn/core/api/dronecan.ts'
import type { CanFile } from '@tpn/core/dronecan/files.ts'
import type { CanParam } from '@tpn/core/dronecan/params.ts'
import { readParamFile } from '@tpn/core/params/files.ts'
import { useState } from 'react'
import { Button, Checkbox, confirm, Field, NumberField, prompt, Segmented, Select, showError, showMessage, VirtualTable } from '../../../components/index.ts'
import { useMeta } from '../../../params/index.ts'
import { desktop, link, services } from '../../../stores/index.ts'
import { firmwareOf, nodeText, SILENT, useCan } from './can.ts'
import { working } from '../working.ts'

const base = (path: string) => path.split(/[\\/]/).at(-1)!
type Values = ReadonlyMap<string, number | string>

function Params({ node }: { node: number }) {
  const meta = useMeta()
  const [list, setList] = useState<CanParam[]>()
  const [changes, setChanges] = useState<Values>(new Map())
  const [search, setSearch] = useState(''), [notDefault, setNotDefault] = useState(false), [picked, setPicked] = useState<string>()
  const read = async () => {
    const r = await working(`Parameters of node ${node}`, (o) => link.call('dronecan.params', { node }, o))
    if (!r) return
    setList(r.params)
    setChanges(new Map())
    if (r.params.length === 0) await showMessage('Parameters', `Node ${node} sent no parameters. It may have none.`)
    else if (!r.complete) await showMessage('Parameters', `Node ${node} stopped answering before the end: these may not be all of them. Read them again.`)
  }
  if (!list) return <div className="col g8"><p className="t2 s12">Its settings, to see and change. They are read from the node.</p><div><Button variant="primary" onClick={() => void read()}>Read Parameters</Button></div></div>
  const change = (p: CanParam, v: number | string) => setChanges((c) => {
    const next = new Map(c)
    if (v === p.value) next.delete(p.name)
    else next.set(p.name, v)
    return next
  })
  const write = async () => {
    const todo = list.filter((p) => changes.has(p.name))
    if (!(await confirm({ title: 'Write Parameters', text: `Write ${todo.length === 1 ? 'this parameter' : `these ${todo.length} parameters`} to ${nodeText(node)}?\n${todo.slice(0, 12).map((p) => `${p.name}: ${p.value} to ${changes.get(p.name)}`).join('\n')}${todo.length > 12 ? '\n...' : ''}`, action: 'Write' }))) return
    const failed: string[] = []
    let saved = false
    await working(`Writing to node ${node}`, async ({ signal, onProgress }) => {
      for (const [i, p] of todo.entries()) {
        onProgress({ percent: (i / todo.length) * 100, text: p.name })
        try {
          const now = await link.call('dronecan.setParam', { node, name: p.name, type: p.type, value: changes.get(p.name)! }, { signal })
          setList((l) => l!.map((x) => (x.name === p.name ? now : x)))
          setChanges((c) => new Map([...c].filter(([n]) => n !== p.name)))
        } catch (e) {
          if (signal.aborted) throw e
          failed.push(`${p.name}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      onProgress({ percent: 100, text: 'Saving them in the node' })
      saved = await link.call('dronecan.saveParams', { node }, { signal })
    })
    if (failed.length) await showError('Write Parameters', `Not written:\n${failed.join('\n')}`)
    else if (saved) await showMessage('Write Parameters', 'The node has them, and keeps them. Some changes apply once the node has started again.')
    else await showError('Write Parameters', "The node didn't say that it keeps them. They may be gone once it starts again.")
  }
  const load = async () => {
    const f = await desktop.call('file.open', { title: 'Load from file', filters: [{ name: 'Parameters', extensions: ['param', 'parm'] }] })
    if (!f) return
    const values = readParamFile(f.text)
    setChanges(new Map(list.flatMap((p) => {
      const v = values.get(p.name)
      return v === undefined || p.type === 'string' || Math.fround(v) === Math.fround(Number(p.value)) ? [] : [[p.name, v] as const]
    })))
  }
  const save = () => desktop.call('file.save', { title: 'Save to file', name: `node${node}.param`, filters: [{ name: 'Parameters', extensions: ['param'] }], text: list.filter((p) => p.type !== 'string').map((p) => `${p.name},${changes.get(p.name) ?? p.value}\n`).join('') })
  const tell = (title: string, p: Promise<unknown>) => void p.catch((e: unknown) => showError(title, e))
  const words = search.toLowerCase()
  const rows = list.filter((p) => (!words || p.name.toLowerCase().includes(words)) && (!notDefault || (p.default !== undefined && p.default !== p.value) || changes.has(p.name)))
  const one = list.find((p) => p.name === picked), about = one && meta(one.name)
  return (
    <div className="col g8">
      <div className="fx g8"><Field icon="search" small aria-label="Search the node's parameters" value={search} onChange={setSearch} clearable style={{ flex: 1 }} /><Checkbox checked={notDefault} onChange={setNotDefault}>Not Default</Checkbox></div>
      <div className="can-table"><VirtualTable label="Parameters of the node" rows={rows} rowKey={(p) => p.name} selected={picked} onSelect={(p) => setPicked(p.name)} empty="No parameters match."
        columns={[
          { id: 'name', header: 'Name', width: 150, grow: true, render: (p) => <span className={changes.has(p.name) ? 'b ac' : 'b'}>{p.name}</span>, sort: (p) => p.name },
          { id: 'value', header: 'Value', width: 140, render: (p) => {
            const v = changes.get(p.name) ?? p.value, label = `${p.name} value`
            if (p.type === 'string') return <Field small width={124} aria-label={label} value={String(v)} onChange={(t) => change(p, t)} />
            if (p.type === 'boolean') return <Checkbox checked={Number(v) > 0} onChange={(on) => change(p, on ? 1 : 0)} aria-label={label}>{Number(v) > 0 ? 'On' : 'Off'}</Checkbox>
            return <NumberField small width={124} aria-label={label} value={Number(v)} changed={changes.has(p.name)} {...(p.type === 'integer' && { decimals: 0 })} {...(p.min !== undefined && { min: p.min })} {...(p.max !== undefined && { max: p.max })} onChange={(n) => change(p, n)} />
          } },
        ]} /></div>
      {one && <div className="s12 t2" aria-label="About the parameter">{about?.description ?? one.name}{one.default !== undefined ? ` Default ${one.default}.` : ''}{one.min !== undefined && one.max !== undefined ? ` ${one.min} to ${one.max}.` : ''}
        {about?.values && <Select label={`${one.name} choices`} width="100%" value={Number(changes.get(one.name) ?? one.value)} options={about.values.all.map((x) => ({ value: x.value, label: `${x.value}: ${x.name}` }))} onChange={(v) => change(one, v)} />}</div>}
      <div className="fx g6 wrap">
        <Button variant="primary" disabled={changes.size === 0} onClick={() => void write()}>Write Parameters</Button>
        <Button onClick={() => void read()}>Refresh</Button>
        <Button onClick={() => tell('Load from file', load())}>Load from file</Button>
        <Button onClick={() => tell('Save to file', save())}>Save to file</Button>
      </div>
    </div>
  )
}

/** TP FirmwareUpdate. */
export async function update(n: CanNodeState, from: 'newest' | 'beta' | 'file'): Promise<void> {
  const title = `Updating node ${n.id}`
  if (!n.info) return showMessage('Update Firmware', `Node ${n.id} hasn't said what it is yet. Try again in a moment.`)
  const path = from === 'file' ? await desktop.call('file.choosePath', { title: 'Firmware', directory: false, filters: [{ name: 'Firmware', extensions: ['bin', 'apj', 'zip'] }] }) : undefined
  if (path === null) return
  const file = await working(title, (o) => services.call('firmware.canFile', path ? { path } : { ...firmwareOf(n), hardware: n.info!.hardware, beta: from === 'beta' }, o).then((f) => ({ f })))
  if (!file) return
  if (!file.f) return showMessage('Update Firmware', `No firmware was found for ${n.info.name}${from === 'beta' ? ' in beta' : ''}.`)
  const { name, data } = file.f
  if (!(await confirm({ title: 'Update Firmware', text: `Send ${name} (${Math.round(data.length / 1024)} KB) to ${nodeText(n.id)}, ${n.info.name}?\nLeave its power on until it is back.`, action: 'Update' }))) return
  const r = await working(title, (o) => link.call('dronecan.update', { node: n.id, image: data }, o))
  if (!r) return
  useCan.setState((s) => ({ newer: Object.fromEntries(Object.entries(s.newer).filter(([id]) => Number(id) !== n.id)) }))
  await (r === 'no answer' ? showError('Update Firmware', "The node didn't take the firmware.") : showMessage('Update Firmware', r === 'same' ? 'The node has this firmware already.' : 'The node has read the firmware, and starts with it. Its version shows once it is back.'))
}
function Files({ node }: { node: number }) {
  const [at, setAt] = useState('/'), [files, setFiles] = useState<CanFile[]>(), [picked, setPicked] = useState<string>()
  const list = async (directory: string) => {
    const f = await working('Files', (o) => link.call('dronecan.files', { node, directory }, o))
    if (!f) return
    setAt(directory)
    setFiles(f)
    setPicked(undefined)
  }
  if (!files) return <div className="col g8"><p className="t2 s12">The files it has, where it has some.</p><div><Button variant="primary" onClick={() => void list('/')}>Show Files</Button></div></div>
  const one = files.find((f) => f.path === picked)
  const download = async () => {
    const to = await desktop.call('file.choosePath', { title: 'Folder for the file', directory: true, filters: [] })
    if (!to || !one) return
    // a node's name for it isn't a way to another folder
    const name = base(one.name).replace(/[<>:"|?*]/g, '_').replace(/^\.+$/, '_') || 'file'
    const r = await working(`Downloading ${one.name}`, (o) => link.call('dronecan.readFile', { node, path: one.path, to: `${to}${to.includes('\\') ? '\\' : '/'}${name}` }, o))
    if (r) await showMessage('Files', `Saved ${name}, ${r.size} bytes.`)
  }
  const upload = async () => {
    const from = await desktop.call('file.choosePath', { title: 'File for the node', directory: false, filters: [{ name: 'All files', extensions: ['*'] }] })
    if (!from) return
    const path = `${at.replace(/\/$/, '')}/${base(from)}`
    if (files.some((f) => f.path === path) && !(await confirm({ title: 'Files', text: `Replace ${base(from)} on ${nodeText(node)}?`, action: 'Replace' }))) return
    await working(`Uploading ${base(from)}`, (o) => link.call('dronecan.writeFile', { node, path, from }, o))
    await list(at)
  }
  return (
    <div className="col g8">
      <span className="s12 t2">{at}</span>
      <div className="can-table"><VirtualTable label="Files of the node" rows={files} rowKey={(f) => f.path} selected={picked} onSelect={(f) => setPicked(f.path)} onActivate={(f) => f.directory && void list(f.path)} empty="This folder is empty."
        columns={[{ id: 'name', header: 'Name', width: 200, grow: true, render: (f) => (f.directory ? `${f.name}/` : f.name), sort: (f) => f.name }]} /></div>
      <div className="fx g6 wrap">
        <Button disabled={at === '/'} onClick={() => void list(at.replace(/\/[^/]+\/?$/, '') || '/')}>Up</Button>
        <Button disabled={!one || one.directory} onClick={() => void download()}>Download</Button><Button onClick={() => void upload()}>Upload</Button><Button onClick={() => void list(at)}>Refresh</Button>
      </div>
    </div>
  )
}
const onBus = [['Received', 'rx_received'], ['Receive errors', 'rx_errors', 1], ['Receive overflows', 'rx_overflow', 1], ['To be sent', 'tx_requests'], ['Sent', 'tx_success'], ['Rejected', 'tx_rejected', 1], ['Send overflows', 'tx_overflow', 1], ['Timed out', 'tx_timedout', 1], ['Aborted', 'tx_abort', 1], ['Bus off', 'busoff_errors', 1]] as const
const inMessages = [['Received', 'rx_frames'], ['Sent', 'tx_frames'], ['Send errors', 'tx_errors', 1], ['Out of memory', 'rx_error_oom', 1], ['Internal errors', 'rx_error_internal', 1], ['Start missed', 'rx_error_missed_start', 1], ['Wrong toggle', 'rx_error_wrong_toggle', 1], ['Too short', 'rx_error_short_frame', 1], ['Wrong checksum', 'rx_error_bad_crc', 1], ['Ignored, for another node', 'rx_ignored_wrong_address'], ['Ignored, not wanted', 'rx_ignored_not_wanted'], ['Ignored, out of turn', 'rx_ignored_unexpected_tid']] as const
function Details({ n }: { n: CanNodeState }) {
  const ports = Object.entries(n.can), i = n.info
  const cell = (v: number | undefined, wrong: 1 | undefined, key: string) => <td key={key} className={wrong && v ? 'n yl' : 'n'}>{v === undefined ? '' : v.toLocaleString('en-US')}</td>
  const facts: [string, string][] = i ? [['Firmware', `${i.softwareMajor}.${i.softwareMinor}${i.commit ? `, ${i.commit.toUpperCase()}` : ''}`], ...(i.imageCrc ? [['Firmware CRC', i.imageCrc.toString(16).toUpperCase().padStart(16, '0')] as [string, string]] : []), ['Hardware', i.hardware], ['Vendor status code', String(n.vendorStatus)]] : []
  return (
    <div className="col g10">
      <div className="can-facts">
        {facts.map(([name, v]) => [<span key={name} className="t2">{name}</span>, <b key={`${name}v`}>{v}</b>])}
        {i && <><span className="t2">Unique ID</span><span className="s12" style={{ overflowWrap: 'anywhere' }}>{i.uniqueId.toUpperCase()}</span><Button size="small" onClick={() => void desktop.call('clipboard.write', { text: i.uniqueId.toUpperCase() })}>Copy</Button></>}
      </div>
      {ports.length === 0 && !n.transfers && <p className="t2 s12">This node doesn't send any statistics. One that runs ArduPilot does once bit 2 of its DEBUG parameter is set.</p>}
      {ports.length > 0 && <table className="can-counts"><thead><tr><th>On the bus</th>{ports.map(([p]) => <th key={p}>{`CAN ${Number(p) + 1}`}</th>)}</tr></thead>
        <tbody>{onBus.map(([name, field, wrong]) => <tr key={name}><td>{name}</td>{ports.map(([p, c]) => cell(c[field], wrong, p))}</tr>)}</tbody></table>}
      {n.transfers && <table className="can-counts"><thead><tr><th>In its messages</th><th>Frames</th></tr></thead><tbody>{inMessages.map(([name, field, wrong]) => <tr key={name}><td>{name}</td>{cell(n.transfers![field], wrong, 'n')}</tr>)}</tbody></table>}
    </div>
  )
}

export async function restart(node: number): Promise<void> {
  if (!(await confirm({ title: 'Restart the node', text: `Restart ${nodeText(node)}? What it does stops for a moment: don't do it in flight.`, action: 'Restart', danger: true }))) return
  const r = await working(`Restarting node ${node}`, () => link.call('dronecan.restart', { node }))
  if (r !== undefined) await (r ? showMessage('Restart', `Node ${node} restarts.`) : showError('Restart', `Node ${node} didn't restart.`))
}
export async function gpsOverTcp(node: number | null, lock = true): Promise<void> {
  const number = (label: string, value: string, most: number) => prompt({ title: 'GPS Over TCP', label, value, action: 'Continue', check: (t) => (/^\d+$/.test(t) && Number(t) > 0 && Number(t) <= most ? undefined : 'A number') })
  const port = await number('The TCP port for the program to connect to', '5000', 65535)
  const baud = port && (node === null ? '230400' : await number('The baud rate to run the GPS at', '230400', 1_000_000))
  if (!port || !baud) return
  await link.call('dronecan.gps', { node, port: Number(port), baud: Number(baud), lock }).catch((e) => showError('GPS Over TCP', e))
}

const tabs = ['Parameters', 'Update', 'Files', 'Details'] as const
export function NodePane({ n, newer }: { n: CanNodeState; newer: string | undefined }) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Parameters')
  const quiet = n.silent > SILENT
  return (
    <aside className="can-side" aria-label={`Node ${n.id}`}>
      <div className="col"><span className="cap">{`Node ${n.id}`}</span><span className="h3" style={{ overflowWrap: 'anywhere' }}>{n.info?.name ?? "It hasn't said its name yet."}</span></div>
      {quiet && <p className="yl s12">It is silent: check its power and wiring.</p>}
      <Segmented label="About the node" value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t, label: t }))} />
      {tab === 'Parameters' && <Params key={n.id} node={n.id} />}
      {tab === 'Files' && <Files key={n.id} node={n.id} />}
      {tab === 'Details' && <Details n={n} />}
      {tab === 'Update' && <div className="col g8">
        <p className="t2 s12">{`It has ${n.info ? `${n.info.softwareMajor}.${n.info.softwareMinor}` : 'not said which firmware it has'}.${newer ? ` There is ${newer}.` : ''} The newest firmware is found on the internet and sent to it.`}</p>
        <div className="fx g6 wrap"><Button variant="primary" onClick={() => void update(n, 'newest')}>Update Firmware</Button><Button onClick={() => void update(n, 'beta')}>Update to Beta Firmware</Button><Button onClick={() => void update(n, 'file')}>Update From a File...</Button></div>
      </div>}
      <Button variant="danger-text" onClick={() => void restart(n.id)}>Restart the node</Button>
    </aside>
  )
}
