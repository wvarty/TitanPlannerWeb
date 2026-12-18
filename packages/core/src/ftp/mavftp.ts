/** Files on the vehicle over MAVLink. Ports TP ExtLibs/ArduPilot/Mavlink/MAVFtp.cs and RetryTimeout.cs. */
import { Chunks } from './chunks.ts'
import { decodeFtp, encodeFtp, FTP_DATA, FtpErr, FtpError, FtpOp, nakError, type FtpPacket } from './protocol.ts'

/** What carries the packets: one vehicle component's FILE_TRANSFER_PROTOCOL messages. */
export interface FtpPort {
  /** the 251 bytes of the message's payload field */
  send(payload: Uint8Array): void
  onPayload(cb: (payload: Uint8Array) => void): () => void
}

export interface FtpOptions {
  /** Aborting rejects at once with the signal's reason. */
  signal?: AbortSignal | undefined
  /** percent is -1 when unknown */
  /** `bytes`: of the file so far, while one is read or written */
  onProgress?: ((text: string, percent: number, bytes?: number) => void) | undefined
}
export interface GetFileOptions extends FtpOptions {
  /** false asks for each piece in turn */
  burst?: boolean
  /** bytes a packet, 1 to 239 */
  readSize?: number
}

export interface FtpFileInfo {
  /** empty for an entry the vehicle skipped */
  name: string
  /** the directory it is in */
  parent: string
  fullPath: string
  isDirectory: boolean
  size: number
  /** ms since 1970, when the vehicle reported it */
  modified: number | undefined
}

/** TP rwSize: "low to keep some radios happy" */
const RW_SIZE = 80
/** TP sends this many pieces of an upload, then waits for the last one's answer */
const WRITE_BATCH = 5

const utf8 = new TextEncoder()
const fromUtf8 = new TextDecoder()

type Request = Partial<FtpPacket> & { seq: number; op: number }

/** One request, or a chain of them, being waited on. */
interface Waiting<T> {
  done(value: T): void
  fail(e: Error): void
  /** There was progress: the retries start over. */
  alive(): void
  /** Sends the next request. */
  next(r: Request): void
  /** What to send if nothing more comes. */
  orElse(r: Request): void
}

export class MavFtp {
  readonly #port: FtpPort
  // the vehicle answers a number it has just seen with the answer it gave then, whoever asked: not from 0 every time
  #seq = Math.floor(Math.random() * 0x10000)
  #queue: Promise<unknown> = Promise.resolve()
  #noListWithTime = false

  constructor(port: FtpPort) {
    this.#port = port
  }

  // ---- whole jobs

  /** TP GetFile. */
  getFile(path: string, o: GetFileOptions = {}): Promise<Uint8Array> {
    return this.#closing(o, async () => {
      o.onProgress?.(`Opening file ${path}`, -1)
      await this.#reset(o)
      const { size } = await this.#openFileRO(path, o, true)
      return o.burst === false ? this.#readFile(path, size, o, 0, o.readSize) : this.#burstReadFile(path, size, o, o.readSize)
    })
  }

  /** TP UploadFile: replaces the file. */
  uploadFile(path: string, data: Uint8Array, o: FtpOptions = {}): Promise<void> {
    return this.#closing(o, async () => {
      await this.#reset(o)
      await this.#command(`create ${path}`, FtpOp.CreateFile, path, o)
      await this.#writeFile(path.slice(path.lastIndexOf('/') + 1), data, o)
      await this.#reset(o)
    })
  }

  /**
   * Removes a directory and everything in it. TP RemoveDirectoryRecursive: ArduPilot refuses a directory that still holds
   * anything, so its files and directories go first.
   */
  removeDirectoryRecursive(path: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, () => this.#removeTree(path, o))
  }
  async #removeTree(path: string, o: FtpOptions): Promise<void> {
    const dir = path.replaceAll('//', '/').replace(/(?<=.)\/+$/, '')
    for (const e of await this.#list(dir, o)) {
      // SITL lists "." and ".."; a nameless entry stands for one the vehicle skipped
      if (e.name === '' || e.name === '.' || e.name === '..') continue
      o.onProgress?.(`Delete ${e.fullPath}`, -1)
      if (e.isDirectory) await this.#removeTree(e.fullPath, o)
      else await this.#remove(e.fullPath, FtpOp.RemoveFile, o)
    }
    o.onProgress?.(`Delete ${dir}`, -1)
    await this.#remove(dir, FtpOp.RemoveDirectory, o)
  }

  // ---- single requests

  /** TP kCmdListDirectory: with modification times where the vehicle has them. */
  listDirectory(path: string, o: FtpOptions = {}): Promise<FtpFileInfo[]> {
    return this.#exclusive(o, () => this.#list(path, o))
  }
  removeFile(path: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, () => this.#remove(path, FtpOp.RemoveFile, o))
  }
  /** The directory must be empty. */
  removeDirectory(path: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, () => this.#remove(path, FtpOp.RemoveDirectory, o))
  }
  async #remove(path: string, op: number, o: FtpOptions): Promise<void> {
    const p = path.replaceAll('//', '/')
    await this.#command(`remove ${p}`, op, p, o)
  }
  /** One that already exists will do. */
  createDirectory(path: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, async () => {
      try {
        await this.#command(`create the directory ${path}`, FtpOp.CreateDirectory, path, o)
      } catch (e) {
        if (!(e instanceof FtpError && (e.code === FtpErr.FileExists || e.errno === 17))) throw e
      }
    })
  }
  rename(from: string, to: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, async () => void (await this.#command(`rename ${from} to ${to}`, FtpOp.Rename, `${from}\0${to}`, o)))
  }
  truncateFile(path: string, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, async () => void (await this.#command(`truncate ${path}`, FtpOp.TruncateFile, path, o)))
  }
  /** Compare with `ftpCrc32(0, data)`. The vehicle reads the whole file first: up to 30 s a try. */
  calcFileCrc32(path: string, o: FtpOptions = {}): Promise<number> {
    return this.#exclusive(o, async () => {
      const r = await this.#command(`calculate the checksum of ${path}`, FtpOp.CalcFileCRC32, path, o, { tries: 3, timeout: 30_000 })
      return new DataView(r.data.buffer, r.data.byteOffset).getUint32(0, true)
    })
  }
  /** Closes every file this station has open on the vehicle. */
  resetSessions(o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, async () => void (await this.#command('reset the MAVFTP sessions', FtpOp.ResetSessions, '', o, { tries: 5 })))
  }

  // ---- a file opened, read or written, and closed step by step

  /** `resetOnNoSessions: false` leaves other tools' files open when the vehicle has no session to spare. */
  openFileRO(path: string, o: FtpOptions & { resetOnNoSessions?: boolean } = {}): Promise<{ size: number; session: number }> {
    return this.#exclusive(o, () => this.#openFileRO(path, o, o.resetOnNoSessions ?? true))
  }
  openFileWO(path: string, o: FtpOptions = {}): Promise<{ session: number }> {
    return this.#exclusive(o, async () => ({ session: (await this.#command(`open ${path}`, FtpOp.OpenFileWO, path, o)).session }))
  }
  createFile(path: string, o: FtpOptions = {}): Promise<{ session: number }> {
    return this.#exclusive(o, async () => ({ session: (await this.#command(`create ${path}`, FtpOp.CreateFile, path, o)).session }))
  }
  readFile(path: string, size: number, o: FtpOptions & { session?: number; readSize?: number } = {}): Promise<Uint8Array> {
    return this.#exclusive(o, () => this.#readFile(path, size, o, o.session, o.readSize))
  }
  burstReadFile(path: string, size: number, o: FtpOptions & { readSize?: number } = {}): Promise<Uint8Array> {
    return this.#exclusive(o, () => this.#burstReadFile(path, size, o, o.readSize))
  }
  /** The whole of the open file, several pieces at a time. `name` is for the progress text. */
  writeFile(name: string, data: Uint8Array, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, () => this.#writeFile(name, data, o))
  }
  /** Into the open file at `offset`, each piece answered before the next. TP kCmdWriteFile(byte[], uint, ...). */
  writeFileAt(name: string, offset: number, data: Uint8Array, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, () => this.#writeFileAt(name, offset, data, o))
  }
  terminateSession(session = 0, o: FtpOptions = {}): Promise<void> {
    return this.#exclusive(o, async () => void (await this.#command('close the file', FtpOp.TerminateSession, '', o, { session })))
  }

  // ---- how

  async #openFileRO(path: string, o: FtpOptions, resetOnNoSessions: boolean): Promise<{ size: number; session: number }> {
    const r = await this.#command(`open ${path}`, FtpOp.OpenFileRO, path, o, { tries: 5, timeout: 2000, resetOnNoSessions })
    o.onProgress?.(`Opened ${path}`, -1)
    return { size: new DataView(r.data.buffer, r.data.byteOffset).getUint32(0, true), session: r.session }
  }

  #readFile(path: string, size: number, o: FtpOptions, session = 0, readSize = RW_SIZE): Promise<Uint8Array> {
    readSize = Math.min(readSize, FTP_DATA)
    const got = new Chunks()
    let req: Request = { seq: this.#nextSeq(), op: FtpOp.ReadFile, session, size: readSize, offset: 0 }
    const what = `read ${path}`
    o.onProgress?.(path, 0)
    return this.#exchange<Uint8Array>(req, o, (r, w) => {
      if (!answers(r, req)) return
      if (r.op === FtpOp.Nak) {
        if (r.data[0] !== FtpErr.EOF) return w.fail(nakError(what, r))
      } else {
        if (r.session !== session || r.offset !== got.contiguous) return
        got.add(r.offset, r.data.subarray(0, Math.min(r.size, size - r.offset)))
      }
      if (r.op === FtpOp.Nak || r.size === 0 || got.contiguous >= size) {
        o.onProgress?.(path, 100)
        return w.done(got.bytes(got.contiguous))
      }
      w.alive()
      o.onProgress?.(path, percentOf(got.contiguous, size), got.contiguous)
      w.next((req = { ...req, seq: this.#nextSeq(), offset: got.contiguous }))
    }, { what })
  }

  /** Has the vehicle send the file in one go, then asks for the pieces that were lost. */
  #burstReadFile(path: string, size: number, o: FtpOptions, readSize = RW_SIZE): Promise<Uint8Array> {
    readSize = Math.min(readSize, FTP_DATA)
    const got = new Chunks()
    const what = `read ${path}`
    // the size the vehicle gave can be a guess (@PARAM/param.pck): a short piece is the end of the file
    let end = size
    let req: Request = { seq: this.#nextSeq(), op: FtpOp.BurstReadFile, session: 0, size: readSize, offset: 0 }
    o.onProgress?.(path, 0)
    return this.#exchange<Uint8Array>(req, o, (r, w) => {
      const finish = () => {
        o.onProgress?.(path, 100)
        w.done(got.bytes(got.contiguous))
      }
      const fillGap = () => w.next((req = { seq: this.#nextSeq(), op: FtpOp.ReadFile, session: 0, size: readSize, offset: got.contiguous }))
      const filling = req.op === FtpOp.ReadFile
      const ours = filling ? answers(r, req) : r.reqOp === FtpOp.BurstReadFile

      if (r.op === FtpOp.Nak) {
        if (!ours) return
        this.#sawSeq(r.seq)
        if (r.data[0] !== FtpErr.EOF) return w.fail(nakError(what, r))
        // The burst is over, but its last pieces may be among the lost. Only asking for what would come next tells.
        if (!filling) {
          if (got.contiguous >= end) return finish()
          w.alive()
          return fillGap()
        }
        return got.received > got.contiguous ? w.fail(nakError(what, r)) : finish()
      }
      if (r.op !== FtpOp.Ack || (r.reqOp !== FtpOp.BurstReadFile && !ours) || r.offset > end) return
      const fresh = got.add(r.offset, r.data.subarray(0, Math.min(r.size, end - r.offset)))
      if (r.size < readSize) end = Math.min(end, r.offset + r.size)
      w.alive()
      this.#sawSeq(r.seq)
      if (fresh) o.onProgress?.(path, percentOf(got.received, end), got.received)
      if (got.contiguous >= end) return finish()
      if (filling) {
        if (ours) fillGap()
        return
      }
      // a retry goes on from the furthest piece; the vehicle starts a new burst, so it needs a new number
      req = { ...req, seq: this.#seq, offset: Math.max(req.offset!, r.offset + r.size) }
      if (r.offset + r.size >= end) fillGap()
      else if (r.burstComplete && fresh) w.next(req)
      else w.orElse(req)
    }, { what })
  }

  async #writeFile(name: string, data: Uint8Array, o: FtpOptions): Promise<void> {
    if (data.length === 0) return
    const what = `write ${name}`
    const left = new Set<number>()
    for (let i = 0; i < data.length; i += RW_SIZE) left.add(i)
    const asked = new Set<number>()
    const started = performance.now()
    let acked = 0
    const piece = (offset: number): Request => {
      const seq = this.#nextSeq()
      asked.add(seq)
      return { seq, op: FtpOp.WriteFile, session: 0, offset, data: data.subarray(offset, offset + RW_SIZE) }
    }
    let req = piece(0)
    await this.#exchange<void>(req, o, (r, w) => {
      if (r.reqOp !== FtpOp.WriteFile || !asked.has((r.seq - 1) & 0xffff)) return
      if (r.op === FtpOp.Nak) return w.fail(nakError(what, r))
      if (r.op !== FtpOp.Ack) return
      if (left.delete(r.offset)) acked += Math.min(RW_SIZE, data.length - r.offset)
      if (left.size === 0) {
        o.onProgress?.(name, 100)
        return w.done()
      }
      // the last of the batch: whatever isn't answered by now goes again with the next
      if (!answers(r, req)) return
      w.alive()
      const bps = Math.round(acked / Math.max(0.001, (performance.now() - started) / 1000))
      for (const offset of [...left].slice(0, WRITE_BATCH)) {
        w.next((req = piece(offset)))
        o.onProgress?.(`${name}\n${bps} Bps`, percentOf(offset, data.length), offset)
      }
    }, { what })
  }

  async #writeFileAt(name: string, at: number, data: Uint8Array, o: FtpOptions): Promise<void> {
    if (data.length === 0) return
    const what = `write ${name}`
    let sent = 0
    const piece = (): Request =>
      ({ seq: this.#nextSeq(), op: FtpOp.WriteFile, session: 0, offset: at + sent, data: data.subarray(sent, sent + RW_SIZE) })
    let req = piece()
    await this.#exchange<void>(req, o, (r, w) => {
      if (!answers(r, req)) return
      if (r.op === FtpOp.Nak) return w.fail(nakError(what, r))
      sent += RW_SIZE
      if (sent >= data.length) {
        o.onProgress?.(name, 100)
        return w.done()
      }
      w.alive()
      o.onProgress?.(name, percentOf(sent, data.length), sent)
      w.next((req = piece()))
    }, { what })
  }

  async #list(path: string, o: FtpOptions): Promise<FtpFileInfo[]> {
    const dir = path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
    if (!this.#noListWithTime) {
      const list = await this.#listWith(FtpOp.ListDirectoryWithTime, dir, o)
      if (list) return list
      this.#noListWithTime = true
    }
    return (await this.#listWith(FtpOp.ListDirectory, dir, o))!
  }

  /** Undefined when the vehicle doesn't know `op`. */
  #listWith(op: number, dir: string, o: FtpOptions): Promise<FtpFileInfo[] | undefined> {
    const withTime = op === FtpOp.ListDirectoryWithTime
    const what = `list ${dir}`
    const list: FtpFileInfo[] = []
    const data = pathBytes(dir)
    let req: Request = { seq: this.#nextSeq(), op, offset: 0, data }
    o.onProgress?.(`${dir} Listing`, 0)
    return this.#exchange<FtpFileInfo[] | undefined>(req, o, (r, w) => {
      if (!answers(r, req)) return
      if (r.op === FtpOp.Nak) {
        const code = r.data[0]
        // only the first answer can mean that; later it is a real error
        if (withTime && list.length === 0 && (code === FtpErr.UnknownCommand || code === FtpErr.Fail)) return w.done(undefined)
        if (code !== FtpErr.EOF) return w.fail(nakError(what, r))
      }
      const more = r.op === FtpOp.Ack ? parseListing(r.data.subarray(0, r.size), dir, withTime) : []
      if (more.length === 0) {
        o.onProgress?.(`${dir} Ready`, 100)
        return w.done(list)
      }
      list.push(...more)
      w.alive()
      o.onProgress?.(`${dir} ${list.length}`, list.length % 100)
      w.next((req = { seq: this.#nextSeq(), op, offset: list.length, data }))
    }, { what, tries: 5 })
  }

  /** TP starts and ends its jobs with a reset, and goes on without an answer to it. */
  async #reset(o: FtpOptions): Promise<void> {
    try {
      await this.#command('reset the MAVFTP sessions', FtpOp.ResetSessions, '', o, { tries: 5 })
    } catch (e) {
      if (!(e instanceof FtpError && e.errno === undefined)) throw e
    }
  }

  /** One request with one answer. With no session free, closes ours and asks again. */
  async #command(
    what: string, op: number, text: string, o: FtpOptions,
    { tries = 30, timeout = 1000, session = 0, resetOnNoSessions = true } = {},
  ): Promise<FtpPacket> {
    const data = pathBytes(text)
    for (let attempt = 1; ; attempt++) {
      const req: Request = { seq: this.#nextSeq(), op, session, data }
      try {
        return await this.#exchange<FtpPacket>(req, o, (r, w) => {
          if (!answers(r, req)) return
          if (r.op === FtpOp.Nak) w.fail(nakError(what, r))
          else w.done(r)
        }, { what, tries, timeout })
      } catch (e) {
        const full = e instanceof FtpError && e.code === FtpErr.NoSessionsAvailable
        if (!full || !resetOnNoSessions || op === FtpOp.ResetSessions || attempt >= tries) throw e
        await this.#reset(o)
        // others' sessions come free only after they have been idle a while
        if (attempt > 1) await sleep(timeout, o.signal)
      }
    }
  }

  /** Sends `first`, and again whatever was sent last each time `timeout` passes without progress, `tries` times in all. */
  #exchange<T>(
    first: Request, o: FtpOptions, onPacket: (r: FtpPacket, w: Waiting<T>) => void,
    { what, tries = 30, timeout = 1000 }: { what: string; tries?: number; timeout?: number },
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      o.signal?.throwIfAborted()
      let req = first
      let tried = 1
      let timer: TimerHandle | undefined
      let over = false
      const finish = (f: () => void) => {
        if (over) return
        over = true
        clearTimeout(timer)
        off()
        o.signal?.removeEventListener('abort', abort)
        f()
      }
      const fail = (e: unknown) => finish(() => reject(e as Error))
      const abort = () => fail(o.signal!.reason)
      const send = () => {
        try {
          this.#port.send(encodeFtp(req))
        } catch (e) {
          fail(e)
        }
      }
      const arm = () => {
        clearTimeout(timer)
        if (!over) timer = setTimeout(expired, timeout)
      }
      const expired = () => {
        if (tried >= tries) return fail(new FtpError(what))
        tried++
        send()
        arm()
      }
      const waiting: Waiting<T> = {
        done: (v) => finish(() => resolve(v)),
        fail,
        alive() {
          tried = 1
          arm()
        },
        next(r) {
          if (over) return
          req = r
          send()
        },
        orElse(r) {
          req = r
        },
      }
      const off = this.#port.onPayload((p) => {
        if (!over) onPacket(decodeFtp(p), waiting)
      })
      o.signal?.addEventListener('abort', abort, { once: true })
      arm()
      send()
    })
  }

  #nextSeq(): number {
    const s = this.#seq
    this.#seq = (s + 1) & 0xffff
    return s
  }
  /** After a burst the vehicle's number is far ahead of ours: the next request follows on from it. TP seq_no. */
  #sawSeq(seq: number): void {
    if (((seq + 1 - this.#seq) & 0xffff) < 0x8000) this.#seq = (seq + 1) & 0xffff
  }

  /** Every request of ours uses the vehicle's session 0, so they take turns. */
  #exclusive<T>(o: FtpOptions, f: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(() => {
      o.signal?.throwIfAborted()
      return f()
    })
    this.#queue = run.catch(() => {})
    const { signal } = o
    if (!signal) return run
    // one still waiting its turn need not wait to be cancelled
    return new Promise<T>((resolve, reject) => {
      const abort = () => reject(signal.reason as Error)
      signal.addEventListener('abort', abort, { once: true })
      run.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    })
  }
  /** Runs a job that has a file open. If it fails or is cancelled the vehicle is told to close it, without waiting. */
  #closing<T>(o: FtpOptions, f: () => Promise<T>): Promise<T> {
    return this.#exclusive(o, async () => {
      try {
        return await f()
      } catch (e) {
        try {
          this.#port.send(encodeFtp({ seq: this.#nextSeq(), op: FtpOp.ResetSessions }))
        } catch {
          // the link is gone, and the first error says so
        }
        throw e
      }
    })
  }
}

const answers = (r: FtpPacket, req: Request): boolean =>
  r.reqOp === req.op && r.seq === ((req.seq + 1) & 0xffff) && (r.op === FtpOp.Ack || r.op === FtpOp.Nak)

const percentOf = (n: number, of: number): number => Math.min(100, Math.floor((n / of) * 100))

function pathBytes(path: string): Uint8Array {
  const b = utf8.encode(path)
  if (b.length > FTP_DATA) throw new RangeError(`The path is too long for MAVFTP: ${path}`)
  return b
}

function parseListing(data: Uint8Array, dir: string, withTime: boolean): FtpFileInfo[] {
  const out: FtpFileInfo[] = []
  for (let o = 0; o < data.length;) {
    let end = data.indexOf(0, o)
    if (end < 0) end = data.length
    const kind = String.fromCharCode(data[o]!)
    const text = fromUtf8.decode(data.subarray(o + 1, end))
    const entry = (name: string, isDirectory: boolean, size = 0, modified?: number): FtpFileInfo =>
      ({ name, parent: dir, fullPath: `${dir.endsWith('/') ? dir : `${dir}/`}${name}`, isDirectory, size, modified })
    if (kind === 'F') {
      const [name, size, time] = text.split('\t')
      out.push(entry(name!, false, Number(size) || 0, withTime ? listingTime(time) : undefined))
    } else if (kind === 'D') {
      // a plain listing gives a directory's name alone, where a tab would be part of it
      const [name, , time] = withTime ? text.split('\t') : [text]
      out.push(entry(name!, true, 0, listingTime(time)))
    } else if (kind === 'S') out.push(entry('', true))
    else if (text) out.push(entry(text, false))
    o = end + 1
  }
  return out
}

/** Seconds since 1970 as text. 0 is a time the vehicle doesn't know, and over 32 bits a corrupt entry. */
function listingTime(text: string | undefined): number | undefined {
  const s = text && /^\d+$/.test(text) ? Number(text) : 0
  return s > 0 && s <= 0xffffffff ? s * 1000 : undefined
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const stop = () => {
      clearTimeout(t)
      reject(signal!.reason as Error)
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}
