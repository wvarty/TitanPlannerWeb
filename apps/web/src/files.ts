/**
 * Files by path, over the browser's private storage for this site (the Origin Private File System). Files and folders the
 * person picked are at /picked/<id>/<name>, as long as the page is open. What packages/services and packages/outputs ask of
 * node:fs is answered from here (shims/fs.ts).
 */
import path from 'path-browserify'
import { asFolder, MemoryFolder } from './memory.ts'

export const dataDir = '/TitanPlanner'
/** Where a file goes that is written beside one that was picked: the browser gives no way to that folder. */
const beside = '/.picked'

export interface SyncHandle {
  read(into: Uint8Array, o: { at: number }): number
  write(from: Uint8Array, o: { at: number }): number
  truncate(size: number): void
  getSize(): number
  flush(): void
  close(): void
}
/** What TypeScript's DOM library leaves out of the handles */
type FileHandle = FileSystemFileHandle & { createSyncAccessHandle?: () => Promise<SyncHandle>; move?: (to: FileSystemDirectoryHandle, name: string) => Promise<void> }
type Folder = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemFileHandle | FileSystemDirectoryHandle]> }
export type Picked = FileSystemHandle | File

export class FileError extends Error {
  readonly code: string
  constructor(code: string, text: string, path: string) {
    super(`${code}: ${text}, '${path}'`)
    this.code = code
  }
}
const codes: Record<string, [string, string]> = {
  NotFoundError: ['ENOENT', 'no such file or directory'], TypeMismatchError: ['ENOTDIR', 'not a file or folder of that kind'],
  NoModificationAllowedError: ['EBUSY', 'the file is in use'], InvalidModificationError: ['ENOTEMPTY', 'the folder is not empty'],
  NotAllowedError: ['EACCES', 'the browser does not allow it'], QuotaExceededError: ['ENOSPC', 'the browser has no more storage for this site'],
}
function fileError(e: unknown, at: string): unknown {
  const [code, text] = codes[e instanceof DOMException ? e.name : ''] ?? []
  return code && text ? new FileError(code, text, at) : e
}

/** Only a secure page has storage: another, as a phone's that came from a laptop, keeps its files until it is closed. */
const memory = asFolder(new MemoryFolder())
let root: () => Promise<FileSystemDirectoryHandle> = () => (navigator.storage as StorageManager | undefined)?.getDirectory() ?? Promise.resolve(memory)
/** Another place than the browser's storage: the tests. */
export function setRoot(to: FileSystemDirectoryHandle): void {
  root = () => Promise.resolve(to)
  folders.clear()
}

const picked = new Map<string, ReadonlyMap<string, Picked>>()
export const mount = (id: string, entries: readonly (readonly [string, Picked])[]): void => void picked.set(id, new Map(entries))

const clean = (p: string): string => path.resolve('/', p)
interface Place { /** undefined at the root of a pick */ entry: Picked | undefined; /** under the entry, or in the storage */ rest: string[]; id?: string | undefined }
function placeOf(p: string): Place {
  const parts = clean(p).split('/').filter(Boolean)
  if (parts[0] !== 'picked') return { entry: undefined, rest: parts }
  const [, id = '', name = '', ...rest] = parts
  const entry = picked.get(id)?.get(name)
  return entry ? { entry, rest, id } : { entry: undefined, rest: [beside.slice(1), id, ...(name ? [name] : []), ...rest], id }
}

/** Folders that were found, so that a tile does not walk down from the root each time. */
const folders = new Map<string, FileSystemDirectoryHandle>()
async function descend(from: FileSystemDirectoryHandle, key: string, parts: readonly string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let [at, name] = [from, key]
  for (const part of parts) {
    name += `/${part}`
    const known = folders.get(name)
    at = known ?? await at.getDirectoryHandle(part, { create })
    folders.set(name, at)
  }
  return at
}
/** A folder may have gone since it was found: it is looked for once more. */
async function again<T>(at: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'NotFoundError') || folders.size === 0) throw fileError(e, at)
    folders.clear()
    return work().catch((e2: unknown) => { throw fileError(e2, at) })
  }
}
const isFolder = (h: Picked): h is FileSystemDirectoryHandle => !(h instanceof Blob) && h.kind === 'directory'

async function folder(p: string, create = false): Promise<FileSystemDirectoryHandle> {
  const { entry, rest, id } = placeOf(p)
  if (!entry) return descend(await root(), '', rest, create)
  if (!isFolder(entry)) throw new FileError('ENOTDIR', 'not a directory', p)
  return descend(entry, `/picked/${id}/${entry.name}`, rest, create)
}
async function handleOf(p: string, create = false): Promise<FileHandle | File> {
  const { entry, rest } = placeOf(p)
  if (entry && !rest.length) {
    if (isFolder(entry)) throw new FileError('EISDIR', 'illegal operation on a directory', p)
    return entry as FileHandle | File
  }
  const name = path.basename(clean(p))
  return (await folder(path.dirname(clean(p)))).getFileHandle(name, { create }) as Promise<FileHandle>
}

/** What is still being written to a path by someone who could not wait for it (openSync, a stream). */
const writing = new Map<string, Promise<unknown>>()
export function pending(p: string, work: Promise<unknown>): void {
  const key = clean(p)
  const all = Promise.allSettled([writing.get(key), work]).finally(() => {
    if (writing.get(key) === all) writing.delete(key)
  })
  writing.set(key, all)
}
export const settled = (p: string): Promise<unknown> | undefined => writing.get(clean(p))

/** The file as it is now. It can no longer be read once it was changed. */
export async function fileAt(p: string): Promise<File> {
  await settled(p)
  return again(p, async () => {
    const h = await handleOf(p)
    return h instanceof Blob ? h : h.getFile()
  })
}
export interface Status { size: number; mtimeMs: number; directory: boolean }
export async function statusOf(p: string): Promise<Status> {
  try {
    const f = await fileAt(p)
    return { size: f.size, mtimeMs: f.lastModified, directory: false }
  } catch (e) {
    if (!(e instanceof FileError) || !['ENOTDIR', 'EISDIR'].includes(e.code)) {
      // the root of the storage and of a pick have no name of their own to look for
      if (placeOf(p).rest.length > 0 && !/^\/picked\/[^/]+$/.test(clean(p))) throw e
    }
    await list(p)
    return { size: 0, mtimeMs: 0, directory: true }
  }
}
export const exists = (p: string): Promise<boolean> => statusOf(p).then(() => true, () => false)

export async function makeFolder(p: string): Promise<void> {
  await again(p, () => folder(p, true))
}
export async function list(p: string): Promise<{ name: string; directory: boolean }[]> {
  const found = new Map<string, boolean>()
  const id = /^\/picked\/([^/]+)$/.exec(clean(p))?.[1]
  const own = id === undefined ? undefined : picked.get(id)
  try {
    await again(p, async () => {
      for await (const [name, h] of ((await folder(p)) as Folder).entries()) found.set(name, h.kind === 'directory')
    })
  } catch (e) {
    if (!own) throw e
  }
  for (const [name, h] of own ?? []) found.set(name, isFolder(h))
  return [...found].map(([name, directory]) => ({ name, directory })).sort((a, b) => (a.name < b.name ? -1 : 1))
}

export interface WriteOptions {
  /** fails when there is one */
  exclusive?: boolean
  append?: boolean
  /** the writer has waited for those before it: what is pending now is its own */
  waited?: boolean
}
async function toWrite(p: string, { exclusive = false, waited = false }: WriteOptions): Promise<FileHandle> {
  if (!waited) await settled(p)
  if (exclusive && (await again(p, () => handleOf(p)).then(() => true, () => false))) throw new FileError('EEXIST', 'file already exists', p)
  const h = await again(p, async () => {
    if (placeOf(p).rest[0] === beside.slice(1)) await folder(path.dirname(clean(p)), true)
    return handleOf(p, true)
  })
  if (h instanceof Blob) throw new FileError('EROFS', 'this file can only be read', p)
  return h
}
/** The whole file, put in place when all of it is written. */
export async function write(p: string, data: Uint8Array | Blob, o: WriteOptions = {}): Promise<void> {
  const h = await toWrite(p, o)
  try {
    const out = await h.createWritable({ keepExistingData: o.append ?? false })
    try {
      if (o.append) await out.seek((await h.getFile()).size)
      await out.write(data as Uint8Array<ArrayBuffer> | Blob)
      await out.close()
    } catch (e) {
      await out.abort().catch(() => undefined)
      throw e
    }
  } catch (e) {
    throw fileError(e, p)
  }
}

/** A file that is written piece by piece, or here and there. */
export interface Output {
  write(data: Uint8Array, at: number): Promise<void> | void
  readonly size: number
  close(): Promise<void>
}
/** In the storage, and in a worker, each piece is kept as it is written: a page that is closed loses nothing before it. */
export async function output(p: string, o: WriteOptions & { keep?: boolean } = {}): Promise<Output> {
  const h = await toWrite(p, o)
  try {
    const sync = await syncHandle(h)
    if (sync) {
      if (!o.append && !o.keep) sync.truncate(0)
      let size = sync.getSize()
      return {
        get size() { return size },
        write(data, at) {
          for (let n = 0; n < data.length;) {
            const wrote = sync.write(n ? data.subarray(n) : data, { at: at + n })
            if (wrote <= 0) throw new FileError('ENOSPC', 'the browser has no more storage for this site', p)
            n += wrote
          }
          size = Math.max(size, at + data.length)
        },
        close: async () => {
          sync.flush()
          sync.close()
        },
      }
    }
    const keep = (o.append ?? false) || (o.keep ?? false)
    let size = keep ? (await h.getFile()).size : 0
    const out = await h.createWritable({ keepExistingData: keep })
    return {
      get size() { return size },
      async write(data, at) {
        size = Math.max(size, at + data.length)
        await out.write({ type: 'write', position: at, data: data as Uint8Array<ArrayBuffer> })
      },
      close: () => out.close(),
    }
  } catch (e) {
    throw fileError(e, p)
  }
}
/** Undefined for a file that was picked, and in a page: only a worker has these, and only for the storage's own files. */
async function syncHandle(h: FileHandle): Promise<SyncHandle | undefined> {
  try {
    return await h.createSyncAccessHandle?.()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'InvalidStateError') return undefined
    throw e
  }
}
/** For reading and writing the same file, in a worker. It stays locked until it is closed. */
export async function openSync(p: string): Promise<SyncHandle> {
  const h = await syncHandle(await toWrite(p, {})).catch((e: unknown) => { throw fileError(e, p) })
  if (!h) throw new FileError('ENOTSUP', 'only a file of the storage can be opened for this', p)
  return h
}

export async function remove(p: string, { recursive = false, force = false } = {}): Promise<void> {
  await settled(p)
  const at = clean(p)
  try {
    if (placeOf(at).rest.length === 0) throw new FileError('EACCES', 'this can not be removed', p)
    await again(p, async () => (await folder(path.dirname(at))).removeEntry(path.basename(at), { recursive }))
  } catch (e) {
    if (!(force && e instanceof FileError && e.code === 'ENOENT')) throw e
  } finally {
    for (const known of [...folders.keys()]) if (known === at || known.startsWith(`${at}/`)) folders.delete(known)
  }
}
export async function copy(from: string, to: string): Promise<void> {
  if ((await statusOf(from)).directory) {
    await makeFolder(to)
    for (const { name } of await list(from)) await copy(path.join(from, name), path.join(to, name))
  } else await write(to, await fileAt(from))
}
export async function rename(from: string, to: string): Promise<void> {
  if (clean(from) === clean(to)) return
  await Promise.all([settled(from), settled(to)])
  const [a, b] = [placeOf(from), placeOf(to)]
  if (!a.entry && !b.entry && !(await statusOf(from)).directory) {
    const h = await again(from, () => handleOf(from)) as FileHandle
    if (h.move) {
      const into = await again(to, () => folder(path.dirname(clean(to))))
      // it is not put over one that is there everywhere
      await remove(to, { force: true })
      return h.move(into, path.basename(clean(to))).catch((e: unknown) => { throw fileError(e, from) })
    }
  }
  await copy(from, to)
  await remove(from, { recursive: true })
}
