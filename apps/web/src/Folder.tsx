/** A folder of the browser's storage: what the desktop app shows in the system's file manager. */
import { useCallback, useEffect, useState } from 'react'
import path from 'path-browserify'
import { Button, confirm, Dialog, EmptyState, Icon, IconButton, showError, showMessage, VirtualTable, type Column } from '@tgcs/ui/components/index.ts'
import { ask } from '@tgcs/ui/components/dialogs.tsx'
import { exists, fileAt, list, remove, statusOf, write } from './files.ts'
import { download, pickFiles, pickFolder } from './pick.ts'

interface Entry { name: string; directory: boolean; size: number; time: number }
const sizeText = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} kB` : `${(n / 1048576).toFixed(1)} MB`)

/** A file's own folder is shown, as the desktop app does. */
export async function showFolder(at: string): Promise<void> {
  try {
    if (at.startsWith('/picked/')) return await showMessage('Open Folder', `${path.basename(at)} is in the folder you chose. A browser can't open folders of this computer.`)
    if (!(await exists(at))) return await showMessage('Open Folder', `${at} isn't there yet.`)
    const start = (await statusOf(at)).directory ? at : path.dirname(at)
    await ask<void>((done) => <Folder start={start} onClose={() => done()} />)
  } catch (e) {
    await showError('Open Folder', e)
  }
}
function Folder({ start, onClose }: { start: string; onClose(): void }) {
  const [at, setAt] = useState(start)
  const [entries, setEntries] = useState<Entry[]>()
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const all = await Promise.all((await list(at)).map(async ({ name, directory }): Promise<Entry> => {
      const { size, mtimeMs } = directory ? { size: 0, mtimeMs: 0 } : await statusOf(path.join(at, name))
      return { name, directory, size, time: mtimeMs }
    }))
    setEntries(all.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)))
  }, [at])
  useEffect(() => { load().catch((e: unknown) => showError('Open Folder', e)) }, [load])
  const act = (title: string, work: () => Promise<unknown>) => {
    setBusy(true)
    work().then(load).catch((e: unknown) => showError(title, e)).finally(() => setBusy(false))
  }
  const add = () => act('Add Files', async () => {
    for (const f of (await pickFiles([], true)) ?? []) await put(path.join(at, f.name), f instanceof File ? f : await f.getFile())
  })
  const addFolder = () => act('Add a Folder', async () => {
    const folder = await pickFolder()
    if (folder) await copyIn(folder, path.join(at, folder.name))
  })
  const erase = (e: Entry) => act('Delete', async () => {
    if (await confirm({ title: 'Delete', text: `Delete ${e.name}${e.directory ? ' and everything in it' : ''}?`, action: 'Delete', danger: true })) await remove(path.join(at, e.name), { recursive: true })
  })
  const columns: Column<Entry>[] = [
    { id: 'name', header: 'Name', width: 260, grow: true, sort: (e) => e.name, render: (e) => (
      <span className="fx g6 el"><Icon name={e.directory ? 'folder' : 'file'} size={14} /><span className="el">{e.name}</span></span>) },
    { id: 'size', header: 'Size', width: 90, align: 'right', sort: (e) => e.size, render: (e) => (e.directory ? '' : <span className="n">{sizeText(e.size)}</span>) },
    { id: 'time', header: 'Modified', width: 170, sort: (e) => e.time, render: (e) => (e.directory ? '' : <span className="n">{new Date(e.time).toLocaleString()}</span>) },
    { id: 'do', header: '', width: 130, render: (e) => (
      <span className="fx g4">
        {e.directory ? <Button size="small" onClick={() => setAt(path.join(at, e.name))}>Open</Button>
          : <Button size="small" aria-label={`Download ${e.name}`} onClick={() => void fileAt(path.join(at, e.name)).then((f) => download(e.name, f), (x: unknown) => showError('Download', x))}>Download</Button>}
        <IconButton icon="trash" label={`Delete ${e.name}`} disabled={busy} onClick={() => erase(e)} />
      </span>) },
  ]
  return (
    <Dialog title="Files in this browser" subtitle={at} width={760} onClose={onClose} footer={<>
      <Button disabled={busy} onClick={add}>Add Files…</Button>
      <Button disabled={busy} onClick={addFolder}>Add a Folder…</Button>
    </>}>
      <div><Button size="small" disabled={at === '/'} onClick={() => setAt(path.dirname(at))}>Up</Button></div>
      <div className="col" style={{ height: 'min(420px, 55vh)' }}>
        {entries?.length === 0 ? <EmptyState icon="folder" title="Empty" /> : <VirtualTable label={at} rows={entries ?? []} columns={columns} rowKey={(e) => e.name} onActivate={(e) => e.directory && setAt(path.join(at, e.name))} />}
      </div>
    </Dialog>
  )
}
const put = async (to: string, f: File): Promise<void> => write(to, new Uint8Array(await f.arrayBuffer()))
async function copyIn(from: FileSystemDirectoryHandle, to: string): Promise<void> {
  // not in TypeScript's DOM library
  for await (const h of (from as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    const next = path.join(to, h.name)
    if (h.kind === 'directory') await copyIn(h as FileSystemDirectoryHandle, next)
    else await put(next, await (h as FileSystemFileHandle).getFile())
  }
}
