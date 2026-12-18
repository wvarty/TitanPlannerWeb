/** ArduPilot's end of MAVFTP, after libraries/GCS_MAVLink/GCS_FTP.cpp (4.7), with a link that can lose things. */
import { decodeFtp, encodeFtp, FtpErr, FtpOp, ftpCrc32, type FtpPacket } from '../../src/ftp/protocol.ts'
import type { FtpPort } from '../../src/ftp/mavftp.ts'

export interface Faults {
  /** chances, 0 to 1, each way */
  drop?: number
  duplicate?: number
  /** held back long enough for later packets to pass */
  reorder?: number
  seed?: number
}

/** mulberry32 */
export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const dec = new TextDecoder()
const enc = new TextEncoder()

export class FakeFtpServer implements FtpPort {
  readonly files = new Map<string, Uint8Array>()
  readonly dirs = new Set<string>(['/'])
  /** the size reported for a file, where it isn't the file's */
  readonly sizes = new Map<string, number>()
  readonly requests: FtpPacket[] = []
  /** packets in one burst */
  burstLength = 2000
  listWithTime = false
  /** the session the server gives out, whatever was asked; ArduPilot uses the request's */
  session: number | undefined
  /** answers NoSessionsAvailable to this many requests */
  busy = 0
  silent = false
  /** return true to have handled it; `reply` sends an answer */
  intercept: ((r: FtpPacket, reply: (p: Partial<FtpPacket>) => void) => boolean) | undefined
  #open: { path: string; write: boolean } | undefined
  #last: Uint8Array | undefined
  #listeners = new Set<(p: Uint8Array) => void>()
  readonly #faults: Faults
  readonly #rand: () => number

  constructor(faults: Faults = {}) {
    this.#faults = faults
    this.#rand = random(faults.seed ?? 1)
  }
  get isOpen(): boolean {
    return this.#open !== undefined
  }
  count(op: number): number {
    return this.requests.filter((r) => r.op === op).length
  }

  send(payload: Uint8Array): void {
    if (payload.length !== 251) throw new Error(`payload of ${payload.length}`)
    this.#wire(payload.slice(), (p) => this.#receive(p))
  }
  onPayload(cb: (payload: Uint8Array) => void): () => void {
    this.#listeners.add(cb)
    return () => this.#listeners.delete(cb)
  }
  /** straight to the client */
  inject(p: Partial<FtpPacket> & { seq: number; op: number }): void {
    for (const l of [...this.#listeners]) l(encodeFtp(p))
  }

  #wire(p: Uint8Array, deliver: (p: Uint8Array) => void): void {
    const f = this.#faults
    if (this.#rand() < (f.drop ?? 0)) return
    const times = this.#rand() < (f.duplicate ?? 0) ? 2 : 1
    for (let i = 0; i < times; i++) setTimeout(() => deliver(p), 5 + (this.#rand() < (f.reorder ?? 0) ? Math.floor(this.#rand() * 40) : 0))
  }
  #reply(p: Uint8Array): void {
    this.#last = p
    this.#wire(p, (b) => {
      for (const l of [...this.#listeners]) l(b)
    })
  }

  #receive(payload: Uint8Array): void {
    const r = decodeFtp(payload)
    this.requests.push(r)
    if (this.silent) return
    const base = { seq: (r.seq + 1) & 0xffff, session: this.session ?? r.session, reqOp: r.op }
    const ack = (p: Partial<FtpPacket> = {}) => this.#reply(encodeFtp({ ...base, op: FtpOp.Ack, ...p }))
    const nak = (code: number, errno?: number, p: Partial<FtpPacket> = {}) =>
      this.#reply(encodeFtp({ ...base, op: FtpOp.Nak, data: Uint8Array.from(errno === undefined ? [code] : [code, errno]), ...p }))
    if (this.intercept?.(r, ack)) return

    if (r.op === FtpOp.ResetSessions) {
      this.#open = undefined
      return ack()
    }
    if (this.busy > 0) {
      this.busy--
      return nak(FtpErr.NoSessionsAvailable)
    }
    // a number just answered gets the same answer, whatever it asks
    if (this.#last && decodeFtp(this.#last).seq === base.seq && this.#last[12] !== FtpErr.NoSessionsAvailable) return this.#reply(this.#last)

    const path = dec.decode(r.data.subarray(0, r.size))
    const size = new Uint8Array(4)
    switch (r.op) {
      case FtpOp.TerminateSession:
        this.#open = undefined
        return ack()
      case FtpOp.OpenFileRO: {
        if (this.#open) return nak(FtpErr.Fail)
        const f = this.files.get(path)
        if (!f) return nak(FtpErr.FileNotFound)
        this.#open = { path, write: false }
        new DataView(size.buffer).setUint32(0, this.sizes.get(path) ?? f.length, true)
        return ack({ data: size })
      }
      case FtpOp.OpenFileWO:
      case FtpOp.CreateFile:
        if (this.#open) return nak(FtpErr.Fail)
        if (r.op === FtpOp.CreateFile || !this.files.has(path)) this.files.set(path, new Uint8Array())
        this.#open = { path, write: true }
        return ack()
      case FtpOp.ReadFile: {
        if (!this.#open) return nak(FtpErr.FileNotFound)
        const data = this.files.get(this.#open.path)!.subarray(r.offset, r.offset + r.size)
        return data.length ? ack({ offset: r.offset, data }) : nak(FtpErr.EOF)
      }
      case FtpOp.BurstReadFile: {
        if (!this.#open) return nak(FtpErr.FileNotFound)
        const f = this.files.get(this.#open.path)!
        let seq = base.seq
        for (let i = 0; i < this.burstLength; i++) {
          const offset = r.offset + i * r.size
          const data = f.subarray(offset, offset + r.size)
          if (data.length === 0) return nak(FtpErr.EOF, undefined, { seq, offset })
          ack({ seq, offset, data, burstComplete: data.length < r.size || i === this.burstLength - 1 })
          seq = (seq + 1) & 0xffff
        }
        return
      }
      case FtpOp.WriteFile: {
        if (!this.#open) return nak(FtpErr.FileNotFound)
        if (!this.#open.write) return nak(FtpErr.Fail)
        const old = this.files.get(this.#open.path)!
        const f = new Uint8Array(Math.max(old.length, r.offset + r.size))
        f.set(old)
        f.set(r.data.subarray(0, r.size), r.offset)
        this.files.set(this.#open.path, f)
        return ack({ offset: r.offset })
      }
      case FtpOp.RemoveFile:
      case FtpOp.RemoveDirectory:
        if (this.files.delete(path)) return ack()
        if (!this.dirs.has(path)) return nak(FtpErr.FileNotFound)
        if (this.#children(path).some((e) => !/^D\.\.?$/.test(e))) return nak(FtpErr.FailErrno, 13)
        this.dirs.delete(path)
        return ack()
      case FtpOp.CreateDirectory:
        if (this.dirs.has(path)) return nak(FtpErr.FileExists)
        this.dirs.add(path)
        return ack()
      case FtpOp.Rename: {
        const [from, to] = path.split('\0') as [string, string]
        const f = this.files.get(from)
        if (!f) return nak(FtpErr.FileNotFound)
        this.files.delete(from)
        this.files.set(to, f)
        return ack()
      }
      case FtpOp.CalcFileCRC32: {
        const f = this.files.get(path)
        if (!f) return nak(FtpErr.FileNotFound)
        new DataView(size.buffer).setUint32(0, ftpCrc32(0, f), true)
        return ack({ data: size })
      }
      case FtpOp.ListDirectoryWithTime:
      case FtpOp.ListDirectory: {
        const time = r.op === FtpOp.ListDirectoryWithTime
        if (time && !this.listWithTime) return nak(FtpErr.Fail)
        if (!this.dirs.has(path)) return nak(FtpErr.FileNotFound)
        let data = new Uint8Array()
        for (const e of this.#children(path, time).slice(r.offset)) {
          const b = enc.encode(`${e}\0`)
          if (data.length + b.length > 239) break
          data = Uint8Array.from([...data, ...b])
        }
        return data.length ? ack({ data, offset: r.offset }) : nak(FtpErr.EOF)
      }
      default:
        return nak(FtpErr.Fail)
    }
  }

  #children(dir: string, time = false): string[] {
    const under = (p: string): string | undefined => {
      const base = dir === '/' ? '/' : `${dir}/`
      return p !== dir && p.startsWith(base) && !p.slice(base.length).includes('/') ? p.slice(base.length) : undefined
    }
    return [
      'D.', 'D..',
      ...[...this.dirs].map(under).filter((n) => n).map((n) => (time ? `D${n}\t0\t1700000000` : `D${n}`)),
      ...[...this.files].map(([p, f]) => [under(p), f.length] as const).filter(([n]) => n).map(([n, s]) => `F${n}\t${s}${time ? '\t1700000001' : ''}`),
    ].filter((e) => dir !== '/' || !e.startsWith('D.'))
  }
}
