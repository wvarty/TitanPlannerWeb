/** node:fs/promises over ../files.ts. */
import { Buffer } from 'buffer'
import path from 'path-browserify'
import * as files from '../files.ts'
import { register, release } from './fs.ts'

type Text = string | { encoding?: string | null; flag?: string; mode?: number } | null | undefined
const encodingOf = (o: Text): string | undefined => (typeof o === 'string' ? o : o?.encoding ?? undefined)
const bytesOf = (data: string | Uint8Array, o?: Text): Uint8Array => (typeof data === 'string' ? Buffer.from(data, encodingOf(o) as BufferEncoding | undefined) : data)

export async function readFile(p: string, o?: Text): Promise<Buffer | string> {
  const b = Buffer.from(await (await files.fileAt(p)).arrayBuffer())
  const encoding = encodingOf(o)
  return encoding ? b.toString(encoding as BufferEncoding) : b
}
export async function writeFile(p: string, data: string | Uint8Array, o?: Text): Promise<void> {
  const flag = (typeof o === 'object' && o?.flag) || 'w'
  await files.write(p, bytesOf(data, o), { exclusive: flag.includes('x'), append: flag.startsWith('a') })
}
export const appendFile = (p: string, data: string | Uint8Array): Promise<void> => writeFile(p, data, { flag: 'a' })

function statsOf({ size, mtimeMs, directory }: files.Status, bigint: boolean) {
  const n = (v: number) => (bigint ? BigInt(Math.trunc(v)) : v)
  return { size: n(size), mtimeMs: n(mtimeMs), mtime: new Date(mtimeMs), mode: n(0o644), dev: n(0), ino: n(0), isFile: () => !directory, isDirectory: () => directory, isSymbolicLink: () => false }
}
export const stat = async (p: string, o: { bigint?: boolean } = {}) => statsOf(await files.statusOf(p), o.bigint ?? false)
export const lstat = stat
export async function access(p: string): Promise<void> { await files.statusOf(p) }
export const realpath = (p: string): Promise<string> => access(p).then(() => path.resolve('/', p))

export async function mkdir(p: string, { recursive = false }: { recursive?: boolean } = {}): Promise<void> {
  if (!recursive && await files.exists(p)) throw new files.FileError('EEXIST', 'file already exists', p)
  await files.makeFolder(p)
}
export async function readdir(p: string, { withFileTypes = false, recursive = false }: { withFileTypes?: boolean; recursive?: boolean } = {}) {
  const out: { name: string; parentPath: string; directory: boolean }[] = []
  const look = async (at: string): Promise<void> => {
    for (const e of await files.list(at)) {
      out.push({ ...e, parentPath: at })
      if (recursive && e.directory) await look(path.join(at, e.name))
    }
  }
  await look(p)
  return withFileTypes
    ? out.map(({ directory, ...e }) => ({ ...e, isFile: () => !directory, isDirectory: () => directory, isSymbolicLink: () => false }))
    : out.map((e) => path.relative(p, path.join(e.parentPath, e.name)))
}
export const rename = files.rename
export const rm = files.remove
export const unlink = (p: string): Promise<void> => files.remove(p)
export const copyFile = files.copy
export const cp = files.copy
// the storage has neither
export const chmod = async (): Promise<void> => undefined
export const utimes = async (): Promise<void> => undefined

class FileHandle {
  readonly fd: number
  readonly #file: File
  constructor(p: string, file: File) {
    this.#file = file
    this.fd = register(p, file)
  }
  async read(into: Uint8Array, offset = 0, length = into.length - offset, position = 0): Promise<{ bytesRead: number; buffer: Uint8Array }> {
    const b = new Uint8Array(await this.#file.slice(position, position + length).arrayBuffer())
    into.set(b, offset)
    return { bytesRead: b.length, buffer: into }
  }
  stat = async () => statsOf({ size: this.#file.size, mtimeMs: this.#file.lastModified, directory: false }, false)
  readFile = async (): Promise<Buffer> => Buffer.from(await this.#file.arrayBuffer())
  close = async (): Promise<void> => release(this.fd)
}
class OutputHandle {
  readonly #out: files.Output
  #at: number
  constructor(out: files.Output, at: number) {
    this.#out = out
    this.#at = at
  }
  async write(data: Uint8Array | string, offset = 0, length?: number, position?: number | null): Promise<{ bytesWritten: number }> {
    const all = bytesOf(data), b = all.subarray(offset, length === undefined ? undefined : offset + length)
    const at = position ?? this.#at
    await this.#out.write(b, at)
    if (position === undefined || position === null) this.#at = at + b.length
    return { bytesWritten: b.length }
  }
  close = (): Promise<void> => this.#out.close()
}
export async function open(p: string, flags = 'r'): Promise<FileHandle | OutputHandle> {
  if (flags === 'r') return new FileHandle(p, await files.fileAt(p))
  const append = flags.startsWith('a')
  const out = await files.output(p, { exclusive: flags.includes('x'), append, keep: flags === 'r+' })
  return new OutputHandle(out, append ? out.size : 0)
}
