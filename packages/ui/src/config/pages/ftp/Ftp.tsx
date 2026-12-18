import './ftp.css'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { FtpProgress } from '@tpn/core/api/ftp.ts'
import { Button, confirm, cx, Icon, IconButton, LinkButton, ProgressBar, prompt, showMessage, useContextMenu, type MenuEntry } from '../../../components/index.ts'
import { desktop, link, useSelectedKey } from '../../../stores/index.ts'
import { badName, crumbs, dateText, deleteQuestion, entriesOf, joinPath, parentOf, sizeText, sorted, summary, typeOf, uploadOf, type Entry, type SortBy, type Upload } from './files.ts'

interface Job { title: string; progress?: Partial<FtpProgress>; since: number; abort: AbortController }
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
const columns: readonly [SortBy, string][] = [['name', 'Name'], ['type', 'Type'], ['size', 'Size'], ['date', 'Date']]

/** TP Controls/MavFTPUI.cs and FileBrowser.cs. */
function Files({ vehicle }: { vehicle: string }) {
  const [folder, setFolder] = useState('/')
  const [entries, setEntries] = useState<readonly Entry[]>([])
  const [found, setFound] = useState<'reading' | 'read' | string>('reading')
  const [listed, setListed] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [focus, setFocus] = useState<string>()
  const [sort, setSort] = useState<{ by: SortBy; descending: boolean }>({ by: 'name', descending: false })
  const [job, setJob] = useState<Job>()
  const [said, setSaid] = useState<{ text: string; file?: string | undefined }>({ text: 'Ready' })
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const listing = useRef<AbortController>(undefined)
  const rows = sorted(entries, sort.by, sort.descending)
  const some = rows.filter((e) => picked.has(e.name))
  const one = some.length === 1 ? some[0] : undefined
  const busy = job !== undefined

  const open = useCallback(async (path: string, pick?: string) => {
    listing.current?.abort()
    const abort = new AbortController()
    listing.current = abort
    setFolder(path)
    setEntries([])
    setPicked(new Set(pick === undefined ? [] : [pick]))
    setFocus(pick)
    setFound('reading')
    setListed('')
    try {
      const files = await link.call('ftp.list', { vehicle, path }, { signal: abort.signal, onProgress: (p) => { if (listing.current === abort) setListed(/ (\d+)$/.exec(p.text)?.[1] ?? '') } })
      if (listing.current !== abort) return
      setEntries(entriesOf(path, files))
      setFound('read')
    } catch (e) {
      if (listing.current === abort && !abort.signal.aborted) setFound(messageOf(e))
    }
  }, [vehicle])
  // left and come back to, it is as it was
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void open('/')
  }, [open])

  /** One thing at a time, with its progress and Cancel. False when it failed or was stopped. */
  const work = async (title: string, run: (o: { signal: AbortSignal; onProgress: (p: Partial<FtpProgress>) => void }) => Promise<string | { text: string; file?: string | undefined } | void>): Promise<boolean> => {
    const abort = new AbortController()
    setJob({ title, since: Date.now(), abort })
    try {
      const done = await run({ signal: abort.signal, onProgress: (p) => { setJob((j) => (j?.abort === abort ? { ...j, progress: p } : j)) } })
      setSaid(typeof done === 'object' ? done : { text: done ?? 'Ready' })
      return true
    } catch (e) {
      setSaid({ text: abort.signal.aborted ? `${title}: canceled` : `${title}: failed` })
      if (!abort.signal.aborted) void showMessage(title, messageOf(e))
      return false
    } finally {
      setJob((j) => (j?.abort === abort ? undefined : j))
    }
  }
  const download = async (burst = true) => {
    if (some.length === 0 || busy) return
    const to = await desktop.call('file.choosePath', { title: 'Where to put the files', filters: [], directory: true })
    if (to === null) return
    const items = some.map(({ path, isDirectory, size }) => ({ path, isDirectory, size }))
    await work(some.length === 1 ? `Downloading ${some[0]!.name}` : `Downloading ${some.length} items`, async (o) => {
      const { files, refused } = await link.call('ftp.download', { vehicle, folder: to, burst, items }, o)
      if (refused.length > 0) void showMessage('Download', `These have names a file can't have here, and were left out:\n${refused.join('\n')}`)
      return { text: files.length === 1 ? `Downloaded to ${files[0]}` : `${files.length} files downloaded to ${to}`, file: files[0] }
    })
  }
  const upload = async ({ folders, files }: Upload) => {
    if (busy || (files.length === 0 && folders.length === 0)) return
    const there = files.filter((f) => entries.some((e) => !e.isDirectory && e.name === f.path)).map((f) => f.path)
    if (there.length > 0 && !(await confirm({ title: 'Upload', text: `Replace ${there.length > 3 ? `${there.length} files` : there.join(', ')} on the vehicle?`, action: 'Replace', danger: true }))) return
    for (const f of folders) if (!(await work(`Making the folder ${f}`, async () => { await link.call('ftp.createDirectory', { vehicle, path: joinPath(folder, f) }) }))) return void open(folder)
    let sent = 0
    for (const { path, file } of files) {
      const ok = await work(`Uploading ${file.name}`, async (o) => {
        await link.call('ftp.upload', { vehicle, path: joinPath(folder, path), data: new Uint8Array(await file.arrayBuffer()) }, o)
        return `Uploaded ${file.name}`
      })
      if (!ok) break
      sent++
    }
    if (files.length > 1) setSaid({ text: sent === files.length ? `${sent} files uploaded` : `${sent} of ${files.length} files uploaded` })
    void open(folder, files[0]?.path.split('/')[0])
  }
  const remove = async () => {
    if (some.length === 0 || busy || !(await confirm({ title: 'Delete', text: deleteQuestion(some), action: 'Delete', danger: true }))) return
    for (const e of some) if (!(await work(`Deleting ${e.name}`, async (o) => {
      await link.call('ftp.remove', { vehicle, path: e.path, directory: e.isDirectory }, o)
      return `Deleted ${e.name}`
    }))) break
    void open(folder)
  }
  const rename = async () => {
    if (!one || busy) return
    const name = await prompt({ title: 'Rename', label: 'Name', value: one.name, action: 'Rename', check: (t) => badName(t) ?? (entries.some((e) => e.name === t && t !== one.name) ? 'There is one of that name' : undefined) })
    if (name === null || name === one.name) return
    const ok = await work(`Renaming ${one.name}`, async () => { await link.call('ftp.rename', { vehicle, from: one.path, to: joinPath(folder, name) }) })
    void open(folder, ok ? name : one.name)
  }
  const newFolder = async () => {
    if (busy) return
    const name = await prompt({ title: 'New Folder', label: 'Name of the folder', action: 'Make', check: (t) => badName(t) ?? (entries.some((e) => e.name === t) ? 'There is one of that name' : undefined) })
    if (name === null) return
    await work(`Making the folder ${name}`, async () => { await link.call('ftp.createDirectory', { vehicle, path: joinPath(folder, name) }) })
    void open(folder, name)
  }
  const checksum = async () => {
    if (!one || one.isDirectory || busy) return
    await work(`Getting the checksum of ${one.name}`, async ({ signal }) => {
      const crc = await link.call('ftp.crc', { vehicle, path: one.path }, { signal })
      void showMessage('Checksum (CRC32)', `${one.name}: 0x${crc.toString(16).toUpperCase().padStart(8, '0')}`)
    })
  }

  const pick = (e: Entry, how: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    if (how.shiftKey && focus !== undefined) {
      const [a, b] = [rows.findIndex((r) => r.name === focus), rows.indexOf(e)].sort((x, y) => x - y) as [number, number]
      return setPicked(new Set(rows.slice(Math.max(0, a), b + 1).map((r) => r.name)))
    }
    setFocus(e.name)
    if (!how.ctrlKey && !how.metaKey) return setPicked(new Set([e.name]))
    const next = new Set(picked)
    if (!next.delete(e.name)) next.add(e.name)
    setPicked(next)
  }
  const enter = (e: Entry) => (e.isDirectory ? !busy && void open(e.path) : void download())
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const at = rows.findIndex((r) => r.name === focus && picked.has(r.name)), by = { ArrowDown: 1, ArrowUp: -1, Home: -rows.length, End: rows.length }[e.key]
    if (by !== undefined) {
      const to = rows[Math.max(0, Math.min(rows.length - 1, at + by))]
      if (to) {
        pick(to, { ctrlKey: false, metaKey: false, shiftKey: false })
        e.currentTarget.querySelector(`[data-name="${CSS.escape(to.name)}"]`)?.scrollIntoView({ block: 'nearest' })
      }
    } else if (e.key === 'Enter' && one) enter(one)
    else if (e.key === 'Delete') void remove()
    else if (e.key === 'F2') void rename()
    else if (e.key === 'F5') void (busy || open(folder))
    else if (e.key === 'Backspace') void (busy || folder === '/' || open(parentOf(folder)))
    else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) setPicked(new Set(rows.map((r) => r.name)))
    else return
    e.preventDefault()
  }
  const menu = useContextMenu((): MenuEntry[] => [
    { label: 'Download', icon: 'dl', disabled: busy || some.length === 0, onSelect: () => void download() },
    { label: 'Download Part by Part', disabled: busy || some.length === 0, onSelect: () => void download(false) },
    { label: 'Upload', icon: 'ul', disabled: busy, onSelect: () => input.current?.click() },
    { label: 'New Folder', icon: 'folder', disabled: busy, onSelect: () => void newFolder() },
    { label: 'Rename', shortcut: 'F2', disabled: busy || !one, onSelect: () => void rename() },
    { label: 'Checksum (CRC32)', disabled: busy || !one || one.isDirectory, onSelect: () => void checksum() },
    { label: 'Delete', icon: 'trash', tone: 'danger', shortcut: 'Delete', disabled: busy || some.length === 0, onSelect: () => void remove() },
  ], 'Files')
  const { done = 0, total = 0, percent = -1, text } = job?.progress ?? {}
  const rate = job && done > 0 ? done / Math.max(1, (Date.now() - job.since) / 1000) : 0
  return (
    <>
      <h1 className="h1">MAVFtp</h1>
      <div className="fx g6">
        <IconButton icon="up" label="Up a folder" disabled={busy || folder === '/'} onClick={() => void open(parentOf(folder))} />
        <nav className="fld grow crumbs" aria-label="Folder">
          {crumbs(folder).map((c, i, all) => (
            <span key={c.path} className="fx g8">{i > 0 && <span className="t3">/</span>}<button type="button" className="b" aria-current={i === all.length - 1 ? 'location' : undefined} disabled={busy} onClick={() => void open(c.path)}>{c.name}</button></span>
          ))}
        </nav>
        <Button onClick={() => void open(folder)} disabled={busy} tip="F5">Refresh</Button>
      </div>
      <div className={cx('tb ftp', over && 'over')} onContextMenu={(e: MouseEvent) => menu.onContextMenu(e)}
        onDragOver={(e) => {
          if (busy || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setOver(true)
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
        onDrop={(e) => {
          setOver(false)
          if (busy || found === 'reading') return
          e.preventDefault()
          // they are gone once this returns
          const dropped = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((i) => i !== null)
          void uploadOf(dropped).then(upload).catch((x: unknown) => showMessage('Upload', messageOf(x)))
        }}>
        <div className="hd cap" role="presentation">
          {columns.map(([by, name]) => (
            <button key={by} type="button" className={`c ${by} fx g4`} aria-label={`Sort by ${name.toLowerCase()}`} onClick={() => setSort({ by, descending: sort.by === by && !sort.descending })}>
              {name}{sort.by === by && <Icon name={sort.descending ? 'down' : 'up'} size={11} />}
            </button>
          ))}
        </div>
        <div className="list" role="listbox" aria-multiselectable aria-label="Files" tabIndex={0} onKeyDown={keys}>
          {rows.map((e) => (
            <div key={e.name} data-name={e.name} role="option" aria-selected={picked.has(e.name)} className={cx('row', picked.has(e.name) && 'on')} onClick={(x) => pick(e, x)} onDoubleClick={() => enter(e)}
              onContextMenu={() => picked.has(e.name) || pick(e, { ctrlKey: false, metaKey: false, shiftKey: false })}>
              <span className="c name fx g12"><Icon name={e.isDirectory ? 'folder' : 'file'} size={15} /><span className="el b">{e.name}</span></span>
              <span className="c type t2">{typeOf(e)}</span>
              <span className="c size n">{e.isDirectory ? '' : sizeText(e.size)}</span>
              <span className="c date t2">{dateText(e.modified)}</span>
            </div>
          ))}
          {found === 'reading' ? <p className="none t2">Getting the list of files{listed ? ` (${listed} so far)` : ''}</p>
            : found !== 'read' ? <p className="none rd" role="alert">The vehicle didn't list this folder: {found}. Press Refresh to try again.</p>
              : rows.length === 0 && <p className="none t2">This folder is empty. Drop files here, or press Upload, to put some in it.</p>}
        </div>
      </div>
      <div className="fx g6 wrap">
        <Button variant="primary" disabled={busy || some.length === 0} onClick={() => void download()}>Download</Button>
        <Button disabled={busy} onClick={() => input.current?.click()}>Upload</Button>
        <Button disabled={busy} onClick={() => void newFolder()}>New Folder</Button>
        <Button disabled={busy || !one} onClick={() => void rename()}>Rename</Button>
        <Button variant="danger-text" disabled={busy || some.length === 0} onClick={() => void remove()}>Delete</Button>
        <Button disabled={busy || some.length === 0} tip="Slower: for a link that the other download fails on" onClick={() => void download(false)}>Download Part by Part</Button>
        <Button disabled={busy || !one || one.isDirectory} onClick={() => void checksum()}>Checksum</Button>
        <span className="grow" /><span className="t2 s12">{found === 'read' && summary(rows, picked)}</span>
      </div>
      <input ref={input} type="file" multiple hidden aria-label="Files to upload" onChange={(e) => {
        const files = [...(e.target.files ?? [])].map((file) => ({ path: file.name, file }))
        e.target.value = ''
        void upload({ folders: [], files })
      }} />
      {job ? (
        <div className="fx g10">
          <span className="el" role="status">{text || job.title}</span>
          <div className="grow"><ProgressBar value={percent} label={job.title} /></div>
          {total > 0 && <span className="n nw">{sizeText(done)} of {sizeText(total)}</span>}
          {rate > 0 && <span className="t2 nw">{sizeText(Math.round(rate))}/s</span>}
          <Button onClick={() => job.abort.abort()}>Cancel</Button>
        </div>
      ) : <div className="fx g8 t2"><span className="el" role="status">{said.text}</span>{said.file !== undefined && <LinkButton onClick={() => void desktop.call('shell.showItem', { path: said.file! })}>Show in folder</LinkButton>}</div>}
      {menu.menu}
    </>
  )
}
export default function Ftp() {
  const vehicle = useSelectedKey()
  return vehicle === undefined ? <p className="t2">Connect to the vehicle to see its files.</p> : <Files key={vehicle} vehicle={vehicle} />
}
