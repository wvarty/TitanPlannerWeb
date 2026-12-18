/** A node's files, and the ones served to nodes. TP DroneCAN.cs FileGetDirectoryEntrys, FileRead, FileWrite, SetupFileServer. */
import { bytesOf, textOf, typeOf, type DsdlStruct } from './dsdl.ts'
import { FILE_DIRECTORY, FILE_GET_INFO, FILE_READ, FILE_WRITE, type FileError, type FilePath } from './messages.ts'
import type { DroneCan } from './node.ts'

const ERROR = typeOf('uavcan.protocol.file.Error').constants
const ENTRY = typeOf('uavcan.protocol.file.EntryType').constants
const OK = ERROR.get('OK')!
const NOT_FOUND = ERROR.get('NOT_FOUND')!
const READ_SIZE = 256
const WRITE_SIZE = 192

export interface CanFile { name: string; path: string; directory: boolean }

/** "File not found" for NOT_FOUND. */
const errorText = (value: number): string => {
  const name = [...ERROR].find(([, v]) => v === value)?.[0]
  if (name === undefined) return `error ${value}`
  return name === 'NOT_FOUND' ? 'there is no such file' : name.toLowerCase().replaceAll('_', ' ')
}
function check(r: DsdlStruct, node: number): void {
  const { value } = r.error as FileError
  if (value !== OK) throw new Error(`Node ${node}: ${errorText(value)}`)
}

export async function listFiles(can: DroneCan, node: number, directory: string, signal?: AbortSignal): Promise<CanFile[]> {
  const files: CanFile[] = []
  for (let index = 0; index < 10_000; index++) {
    const r = await can.call(node, FILE_DIRECTORY, { entry_index: index, directory_path: { path: bytesOf(directory) } }, {
      what: index === 0 ? 'list its files. Many nodes have none' : 'list its files', every: index === 0 ? 1500 : 2000, tries: 3, signal,
    })
    if ((r.error as FileError).value === NOT_FOUND) break
    check(r, node)
    const path = textOf((r.entry_full_path as FilePath).path)
    files.push({ path, name: path.split('/').filter(Boolean).at(-1) ?? path, directory: (((r.entry_type as { flags: number }).flags) & ENTRY.get('FLAG_DIRECTORY')!) !== 0 })
  }
  return files
}
/** Read in pieces until a short one. `onRead`: bytes so far; how many there are isn't known. */
export async function readFile(can: DroneCan, node: number, path: string, signal?: AbortSignal, onRead?: (bytes: number) => void): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  let offset = 0
  for (;;) {
    const r = await can.call(node, FILE_READ, { offset, path: { path: bytesOf(path) } }, { what: `read ${path}`, every: 2000, tries: 10, signal })
    check(r, node)
    const data = r.data as Uint8Array
    parts.push(data)
    offset += data.length
    onRead?.(offset)
    if (data.length < READ_SIZE) break
  }
  const out = new Uint8Array(offset)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
/** An empty piece at the end says that it is over. */
export async function writeFile(can: DroneCan, node: number, path: string, data: Uint8Array, signal?: AbortSignal, onWritten?: (bytes: number) => void): Promise<void> {
  const write = async (offset: number, piece: Uint8Array) =>
    check(await can.call(node, FILE_WRITE, { offset, path: { path: bytesOf(path) }, data: piece }, { what: `write ${path}`, every: 300, tries: 30, signal }), node)
  for (let offset = 0; offset < data.length; offset += WRITE_SIZE) {
    const piece = data.subarray(offset, offset + WRITE_SIZE)
    await write(offset, piece)
    onWritten?.(offset + piece.length)
  }
  await write(data.length, new Uint8Array())
}

/** Lets one node read one file here. `onRead`: up to where it has been asked for, and whether that tells the node it was all. */
export function serveFile(can: DroneCan, node: number, paths: readonly string[], data: Uint8Array, onRead: (upTo: number, all: boolean) => void): () => void {
  return can.onMessage((m) => {
    if (m.kind !== 'request' || m.source !== node || m.dest !== can.id || (m.type !== FILE_READ && m.type !== FILE_GET_INFO)) return
    const mine = paths.includes(textOf((m.data.path as FilePath).path).toLowerCase())
    const error = { value: mine ? OK : NOT_FOUND }
    if (m.type === FILE_GET_INFO) {
      const flags = ENTRY.get('FLAG_FILE')! | ENTRY.get('FLAG_READABLE')!
      can.respond(m, { error, size: mine ? data.length : 0, entry_type: { flags: mine ? flags : 0 } })
      return
    }
    const offset = Number(m.data.offset)
    const piece = mine ? data.subarray(offset, offset + READ_SIZE) : new Uint8Array()
    can.respond(m, { error, data: piece })
    // a piece shorter than asked for is the last; when the file ends with a whole one there is an empty one after it
    if (mine) onRead(Math.min(offset + piece.length, data.length), piece.length < READ_SIZE)
  })
}
