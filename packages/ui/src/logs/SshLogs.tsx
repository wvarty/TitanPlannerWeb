/** Dataflash logs of a companion computer (APSync), over SSH. TP Log/LogDownloadscp.cs. */
import { useState } from 'react'
import { KEY_CHANGED, type SshLog, type SshPlace } from '@tgcs/core/api/services-ssh-logs.ts'
import { Button, Checkbox, confirm, EmptyState, Field, Labeled, NumberField, showError, toast, VirtualTable, type Column } from '../components/index.ts'
import { sizeText } from '../fly/tlogs/log-index.ts'
import { services, useSetting, writeSetting, readSetting } from '../stores/index.ts'
import { withProgress, type Work } from '../windows/maps/progress.tsx'
import { browseLog, showInFolder } from './open.tsx'
import { convertTo } from './run.ts'
import { parseScp } from './ssh.ts'
import { countText, logDate } from './vehicle-logs.ts'

const keyOf = (host: string, port: number) => `SshHostKey_${host}_${port}`
export default function SshLogs() {
  const [host, setHost] = useSetting('SshLogs_host', '10.0.1.128')
  const [port, setPort] = useSetting('SshLogs_port', 22)
  const [user, setUser] = useSetting('SshLogs_user', 'user')
  const [folder, setFolder] = useSetting('SshLogs_folder', '/home/user/dflogger/dataflash/')
  const [password, setPassword] = useState('')
  const [logs, setLogs] = useState<SshLog[]>()
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [files, setFiles] = useState<string[]>([])
  const enough = host.trim() !== '' && user.trim() !== '' && folder.trim() !== ''

  /** Runs it with the key this computer had; another one is asked about, and taken only then. */
  const ask = async <T,>(title: string, run: (p: SshPlace, w: Work) => Promise<T>): Promise<T | undefined> => {
    const place = { host: host.trim(), port, user: user.trim(), password, folder: folder.trim() }
    const known = readSetting(keyOf(place.host, port), '')
    try {
      return await withProgress(title, (w) => run({ ...place, ...(known ? { hostKey: known } : {}) }, w))
    } catch (e) {
      if (e instanceof Error && e.message.includes(KEY_CHANGED)) {
        if (!(await confirm({ title: 'Another computer answers', text: `${KEY_CHANGED}. It was installed anew, or another computer has its address. The password was not sent.`, action: 'Trust the new one', danger: true }))) return undefined
        writeSetting(keyOf(place.host, port), null)
        return ask(title, run)
      }
      if (!(e instanceof Error && e.name === 'AbortError')) await showError(title, e)
      return undefined
    }
  }
  const list = async () => {
    const r = await ask('Getting the list of logs', (p, w) => services.call('sshLogs.list', p, w))
    if (!r) return
    writeSetting(keyOf(host.trim(), port), r.hostKey)
    setLogs(r.logs)
    setTicked(new Set())
    setFiles([])
  }
  const download = async (chosen: SshLog[]) => {
    const r = await ask('Downloading logs', (p, w) => services.call('sshLogs.download', { ...p, logs: chosen.map(({ name, size }) => ({ name, size })) }, w))
    if (r) setFiles(r.files)
  }
  /** TP's Clear Logs: those in the list, not what came since. */
  const erase = async () => {
    const names = logs!.map((l) => l.name)
    if (!(await confirm({ title: 'Clear Logs', text: `Erase ${countText(names.length, 'log')} on ${host.trim()}? This can't be undone.`, action: 'Clear Logs', danger: true }))) return
    if (await ask('Clear Logs', (p, w) => services.call('sshLogs.erase', { ...p, names }, w).then(() => true))) toast({ tone: 'success', title: 'The logs are erased' })
    await list()
  }
  const tick = (l: SshLog) => {
    const next = new Set(ticked)
    if (!next.delete(l.name)) next.add(l.name)
    setTicked(next)
  }
  const paste = (text: string) => {
    const p = parseScp(text)
    if (!p) return setHost(text)
    setHost(p.host)
    setPort(p.port)
    setUser(p.user)
    setPassword(p.password)
    setFolder(p.folder)
  }
  const columns: Column<SshLog>[] = [
    { id: 'tick', header: <Checkbox label="Tick every log" checked={!!logs?.length && ticked.size === logs.length} onChange={(on) => setTicked(new Set(on ? logs?.map((l) => l.name) : []))} />, width: 30, render: (l) => <Checkbox label={l.name} checked={ticked.has(l.name)} onChange={() => tick(l)} /> },
    { id: 'name', header: 'Log', width: 140, grow: true, render: (l) => l.name, sort: (l) => l.name },
    { id: 'date', header: 'Date', width: 150, render: (l) => <span className="n s12">{logDate(l.modified)}</span>, sort: (l) => l.modified },
    { id: 'size', header: 'Size', width: 80, align: 'right', render: (l) => <span className="n t2">{sizeText(l.size)}</span>, sort: (l) => l.size },
  ]
  return (
    <div className="col g10">
      <div className="fx g8" style={{ alignItems: 'flex-end' }}>
        <Labeled label="Host" className="grow"><Field value={host} onChange={paste} data-tip="Or paste user:password@host:/dir/path/" /></Labeled>
        <Labeled label="Port"><NumberField width={90} min={1} max={65535} decimals={0} value={port} onChange={setPort} /></Labeled>
      </div>
      <div className="fx g8"><Labeled label="User" className="grow"><Field value={user} onChange={setUser} /></Labeled><Labeled label="Password" className="grow"><Field type="password" value={password} onChange={setPassword} /></Labeled></div>
      <Labeled label="Folder"><Field value={folder} onChange={setFolder} /></Labeled>
      <div className="fx g8">
        <Button variant={logs ? 'default' : 'primary'} disabled={!enough} onClick={() => void list()}>Refresh</Button>
        <Button variant={logs ? 'primary' : 'default'} disabled={ticked.size === 0} count={ticked.size || undefined} onClick={() => void download(logs!.filter((l) => ticked.has(l.name)))}>Download</Button>
        <Button disabled={!logs?.length} onClick={() => void download(logs!)}>Download All</Button>
        <span className="grow" />
        <Button variant="danger-text" disabled={!logs?.length} onClick={() => void erase()}>Clear Logs</Button>
      </div>
      <div className="col" style={{ height: 260 }}>
        <VirtualTable label="Logs on the computer" rows={logs ?? []} columns={columns} rowKey={(l) => l.name} rowHeight={30} onSelect={tick} empty={<EmptyState icon="folder" title={logs ? 'No logs' : 'No logs listed'}>{logs ? 'There are no .bin files in that folder.' : 'Press Refresh to list the logs of the companion computer.'}</EmptyState>} />
      </div>
      {files.length > 0 && <div className="fx g8"><span className="gn s12 grow" role="status">Downloaded {countText(files.length, 'log')}</span><Button size="small" onClick={() => showInFolder(files[0]!)}>Open Log Folder</Button><Button size="small" onClick={() => convertTo('kmz', files)}>Convert…</Button>{files.length === 1 && <Button size="small" onClick={() => browseLog(files[0]!)}>View Log</Button>}</div>}
    </div>
  )
}
