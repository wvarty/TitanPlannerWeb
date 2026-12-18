/** node:fs over ../files.ts. Only what is used of it here; what must answer at once can only know what this worker did itself. */
import path from 'path-browserify'
import { EventEmitter } from './events.ts'
import { exists, FileError, fileAt, makeFolder, output, pending, settled, write, type Output } from '../files.ts'

export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1, COPYFILE_EXCL: 1 }
interface Open { path: string; /** as it was when it was opened to be read */ file?: File; /** what is written to one that could not be opened at once */ bytes?: Uint8Array<ArrayBuffer>; size: number }
const files = new Map<number, Open>()
let next = 3
/** For shims/fs-promises.ts: a file whose reading may be asked for at once. */
export function register(at: string, file: File): number {
  files.set(next, { path: at, file, size: file.size })
  return next++
}
export const release = (fd: number): void => void files.delete(fd)
const get = (fd: number): Open => {
  const f = files.get(fd)
  if (!f) throw new FileError('EBADF', 'the file is not open', String(fd))
  return f
}

// in a worker only
declare const FileReaderSync: new () => { readAsArrayBuffer(b: Blob): ArrayBuffer }
export function readSync(fd: number, into: Uint8Array, offset = 0, length = into.length - offset, position = 0): number {
  const { file, path: at } = get(fd)
  if (!file) throw new FileError('EBADF', 'the file is only written to', at)
  const bytes = new Uint8Array(new FileReaderSync().readAsArrayBuffer(file.slice(position, position + length)))
  into.set(bytes, offset)
  return bytes.length
}

const made = new Set<string>()
/** Whether this worker has made it. The storage can't be asked at once; 'wx' finds the others. */
export const existsSync = (p: string): boolean => made.has(path.resolve('/', p))
const making = new Map<string, Promise<void>>()
export function mkdirSync(p: string): void {
  const at = path.resolve('/', p)
  making.set(at, makeFolder(at).catch((e: unknown) => console.error(e)).finally(() => making.delete(at)))
}

/** Held in memory until it is closed, and written then. */
export function openSync(p: string, flags = 'r'): number {
  if (flags !== 'w') throw new FileError('ENOTSUP', 'a file of the browser’s storage can’t be opened at once', p)
  made.add(path.resolve('/', p))
  files.set(next, { path: p, bytes: new Uint8Array(1 << 16), size: 0 })
  return next++
}
export function writeSync(fd: number, data: Uint8Array, offset = 0, length = data.length - offset, position?: number): number {
  const f = get(fd)
  if (!f.bytes) throw new FileError('EBADF', 'the file is only read', f.path)
  const at = position ?? f.size
  if (at + length > f.bytes.length) {
    const more = new Uint8Array(Math.max(f.bytes.length * 2, at + length))
    more.set(f.bytes.subarray(0, f.size))
    f.bytes = more
  }
  f.bytes.set(data.subarray(offset, offset + length), at)
  f.size = Math.max(f.size, at + length)
  return length
}
export const fstatSync = (fd: number): { size: number } => ({ size: get(fd).size })
export function closeSync(fd: number): void {
  const f = get(fd)
  release(fd)
  if (f.bytes) pending(f.path, write(f.path, f.bytes.subarray(0, f.size)).catch((e: unknown) => { console.error(`${f.path} was not written`, e) }))
}

const HIGH = 1 << 20
export class WriteStream extends EventEmitter {
  readonly path: string
  writable = true
  #out: Output | undefined
  #at = 0
  #waiting = 0
  #full = false
  #error: unknown
  #last: Promise<void>

  constructor(p: string, flags: string) {
    super()
    this.path = p
    made.add(path.resolve('/', p))
    this.#last = Promise.all([settled(p), making.get(path.dirname(path.resolve('/', p)))])
      .then(() => output(p, { exclusive: flags.includes('x'), append: flags.startsWith('a'), waited: true }))
      .then((out) => {
        this.#out = out
        this.#at = flags.startsWith('a') ? out.size : 0
        this.emit('open')
      })
    this.#last = this.#last.catch((e: unknown) => this.#fail(e))
  }
  #fail(e: unknown): void {
    if (this.#error) return
    this.#error = e
    this.writable = false
    this.emit('error', e)
  }
  #then(work: (out: Output) => Promise<void> | void): void {
    this.#last = this.#last.then(() => (this.#out && !this.#error ? work(this.#out) : undefined)).catch((e: unknown) => this.#fail(e))
  }
  write(data: Uint8Array | string): boolean {
    if (!this.writable) {
      // whoever waits for 'drain' must hear of it
      queueMicrotask(() => this.emit('error', this.#error ?? new Error('write after end')))
      return false
    }
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
    this.#waiting += bytes.length
    this.#then(async (out) => {
      const at = this.#at
      this.#at += bytes.length
      await out.write(bytes, at)
      this.#waiting -= bytes.length
      if (this.#full && this.#waiting < HIGH / 2) {
        this.#full = false
        this.emit('drain')
      }
    })
    this.#full ||= this.#waiting > HIGH
    return !this.#full
  }
  end(data?: Uint8Array | string | (() => void), done?: () => void): void {
    if (typeof data === 'function') done = data
    else if (data !== undefined) this.write(data)
    if (done) this.once('close', done)
    this.writable = false
    this.#then((out) => {
      this.#out = undefined
      return out.close()
    })
    const closed = this.#last.then(() => {
      this.emit('finish')
      this.emit('close')
    })
    pending(this.path, closed)
  }
  destroy(): void { this.end() }
}
export const createWriteStream = (p: string, { flags = 'w' }: { flags?: string } = {}): WriteStream => new WriteStream(p, flags)
/** Read by shims/readline.ts only. */
export const createReadStream = (p: string, o: { encoding?: string; signal?: AbortSignal } = {}): { path: string; encoding: string; signal: AbortSignal | undefined } =>
  ({ path: p, encoding: o.encoding ?? 'utf8', signal: o.signal })

// the callbacks geotiff reads a file with
type Done<T> = (e: Error | null, r?: T, b?: Uint8Array) => void
const open = (p: string, _flags: string, mode: number | Done<number> | undefined, done?: Done<number>): void => {
  const answer = (typeof mode === 'function' ? mode : done)!
  fileAt(p).then((f) => answer(null, register(p, f)), (e: Error) => answer(e))
}
const read = (fd: number, into: Uint8Array, offset: number, length: number, position: number, done: Done<number>): void => {
  get(fd).file!.slice(position, position + length).arrayBuffer().then((b) => {
    into.set(new Uint8Array(b), offset)
    done(null, b.byteLength, into)
  }, (e: Error) => done(e))
}
const close = (fd: number, done: Done<void>): void => {
  release(fd)
  done(null)
}
export { open, read, close }
export default { constants, open, read, close, existsSync, mkdirSync, openSync, readSync, writeSync, closeSync, fstatSync, createWriteStream, createReadStream, exists }
