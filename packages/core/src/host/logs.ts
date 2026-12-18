/** Downloading, listing and erasing a vehicle's dataflash logs. TP MAVLinkInterface.GetLogEntry, GetLog and EraseLog, Log/LogDownloadMavLink.cs, RemoteLog.cs. */
import type { vehicleLogsMethods, DownloadedLog, LogDownloadProgress, VehicleLog } from '../api/logs.ts'
import { BinLog } from '../logs/bin.ts'
import type { ByteSource } from '../logs/source.ts'
import { LinkError, type Link, type Vehicle } from '../link/index.ts'
import { MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS, MAV_REMOTE_LOG_DATA_BLOCK_STATUSES, MAV_TYPE } from '../mavlink/generated/enums.ts'
import type { Feature, HostContext } from './feature.ts'

/** A log being downloaded: a file of its own until it is whole. */
export interface LogFile {
  /** a bit for each chunk of 90 bytes there is, from an earlier try; empty for a new one */
  readonly have: Uint8Array
  write(at: number, bytes: Uint8Array): void
  /** the bytes so far, to find when the log starts */
  source(): ByteSource
  /** Makes it a log of its own name, in place of an older copy of it. `size`: it is cut there. */
  finish(name: string, size: number): Promise<string>
  /** Closes it and keeps what there is, for the next try; with nothing received it goes. */
  keep(have: Uint8Array): Promise<void>
}
export interface LogFiles {
  open(dir: string, name: string): Promise<LogFile>
  /** the names `open` was given whose downloads were not finished */
  partial(dir: string): Promise<string[]>
}

const CHUNK = 90
const GAP_MS = 500
const STALL_MS = 3000
const TELL_MS = 200
/** half-second tries for the rest before giving up; TP goes on for ever */
const GAP_TRIES = 20
const STREAM_BLOCK = 200

export class Chunks {
  #bits: Uint8Array
  /** the first one missing */
  #first = 0
  count = 0
  constructor(bits: Uint8Array = new Uint8Array(0)) {
    this.#bits = Uint8Array.from(bits)
    for (const b of bits) for (let x = b; x; x &= x - 1) this.count++
    this.#advance()
  }
  #advance(): void {
    while (this.has(this.#first)) this.#first++
  }
  has(i: number): boolean {
    return ((this.#bits[i >> 3] ?? 0) & (1 << (i & 7))) !== 0
  }
  add(i: number): void {
    if (this.has(i)) return
    if (i >> 3 >= this.#bits.length) {
      const more = new Uint8Array(Math.max(1024, (i >> 3) * 2))
      more.set(this.#bits)
      this.#bits = more
    }
    this.#bits[i >> 3]! |= 1 << (i & 7)
    this.count++
    if (i === this.#first) this.#advance()
  }
  get bits(): Uint8Array {
    return this.#bits.slice()
  }
  get first(): number {
    return this.#first
  }
  /** the first run that is missing at or after `from`, below `end` */
  gap(end: number, from = 0): [start: number, count: number] | undefined {
    let i = Math.max(from, this.#first)
    while (i < end && this.has(i)) i++
    if (i >= end) return undefined
    let n = 1
    while (i + n < end && !this.has(i + n)) n++
    return [i, n]
  }
}

const two = (n: number) => String(n).padStart(2, '0')
/** "yyyy-MM-dd HH-mm-ss" in the computer's time zone */
const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`
}
const Y1990 = Date.UTC(1990, 0, 1)
const typeName = (v: Vehicle) => Object.entries(MAV_TYPE).find(([, n]) => n === v.aptype)?.[0] ?? String(v.aptype)
// not its size or time: those of the log being written go on, and change once more as a download closes it
const partName = (id: number) => `log ${id}`

export function vehicleLogs(ctx: HostContext): Feature<typeof vehicleLogsMethods> {
  const running = new Set<string>()
  const dirOf = (v: Vehicle) => {
    const dir = ctx.logDir()
    if (!dir) throw new Error('No folder for logs is set')
    return `${dir}/${typeName(v)}/${v.sysid}`
  }
  const files = () => {
    const f = ctx.platform.logFiles
    if (!f) throw new Error('Logs can\'t be saved here')
    return f
  }
  /** One at a time: the vehicle has one transfer, and a second would end the first. */
  async function only<T>(key: string, f: (link: Link, v: Vehicle) => Promise<T>): Promise<T> {
    const [link, v] = ctx.at(key)
    if (link.readOnly) throw new LinkError('This link is read only')
    if (running.has(v.key)) throw new Error('Existing log download already in progress.')
    running.add(v.key)
    try {
      return await f(link, v)
    } finally {
      running.delete(v.key)
    }
  }
  const to = (v: Vehicle) => ({ target_system: v.sysid, target_component: v.compid })

  return {
    handlers: {
      'dataflash.list': ({ vehicle }, { signal, progress }) => only(vehicle, async (link, v) => {
        if (v.state.armed) throw new Error('Disarm the vehicle to list its logs.')
        const entries = await listLogs(link, v, signal, (n, of) => progress({ percent: of ? (n * 100) / of : -1, text: `Getting the list of logs: ${n}${of ? ` of ${of}` : ''}` }))
        const started = new Set(ctx.logDir() ? await ctx.platform.logFiles?.partial(dirOf(v)).catch(() => []) : [])
        return entries.map((e) => {
          const time = e.time_utc * 1000 >= Y1990 ? e.time_utc * 1000 : null
          return { id: e.id, size: e.size, time, ...(started.has(partName(e.id)) ? { partial: true } : {}) } satisfies VehicleLog
        })
      }),
      'dataflash.download': ({ vehicle, id, size, time }, { signal, progress }) => only(vehicle, async (link, v): Promise<DownloadedLog> => {
        let file = await files().open(dirOf(v), partName(id))
        let chunks = new Chunks(file.have)
        if (chunks.count > 0 && !(await sameLog(link, v, id, chunks.first - 1, file.source(), signal).catch(async (e: unknown) => {
          await file.keep(chunks.bits)
          throw e
        }))) {
          // the logs were erased and the number given to another
          await file.keep(new Uint8Array(0))
          file = await files().open(dirOf(v), partName(id))
          chunks = new Chunks()
        }
        const began = link.clock()
        let length: number
        try {
          length = await download(link, v, id, size, chunks, (at, b) => file.write(at, b), signal, progress)
        } catch (e) {
          await file.keep(chunks.bits)
          throw e
        }
        const start = await startOf(file.source())
        const name = start === undefined ? `${id} ${time === null ? 'No date' : stamp(time)}` : stamp(start)
        return { path: await file.finish(`${name}.bin`, length), size: length, seconds: (link.clock() - began) / 1000 }
      }),
      'dataflash.erase': ({ vehicle }) => only(vehicle, async (link, v) => {
        if (v.state.armed) throw new Error('Disarm the vehicle to erase its logs.')
        // TP sends it twice, as nothing answers it
        for (let i = 0; i < 2; i++) if (!link.send('LOG_ERASE', to(v), v)) throw new LinkError('The link closed')
      }),
      'dataflash.stream': ({ vehicle }, { signal, progress }) => only(vehicle, async (link, v): Promise<DownloadedLog> => {
        const name = stamp(link.clock())
        const file = await files().open(dirOf(v), name)
        const began = link.clock()
        let size = 0
        let blocks = 0
        const status = (seqno: number) => link.send('REMOTE_LOG_BLOCK_STATUS', { ...to(v), seqno, status: MAV_REMOTE_LOG_DATA_BLOCK_STATUSES.MAV_REMOTE_LOG_DATA_BLOCK_ACK }, v)
        const off = link.subscribe('REMOTE_LOG_DATA_BLOCK', v, (d) => {
          file.write(d.seqno * STREAM_BLOCK, Uint8Array.from(d.data))
          size = Math.max(size, (d.seqno + 1) * STREAM_BLOCK)
          blocks++
          status(d.seqno)
        })
        let timer: TimerHandle | undefined
        const closed = { off: (): void => undefined, gone: false }
        try {
          status(MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS.MAV_REMOTE_LOG_DATA_BLOCK_START)
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true })
            if (signal.aborted) resolve()
            closed.off = link.onClosed(() => {
              closed.gone = true
              resolve()
            })
            let was = 0
            timer = setInterval(() => {
              const rate = (blocks - was) * STREAM_BLOCK
              was = blocks
              // asked again until it starts: it may be booting
              if (blocks === 0) status(MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS.MAV_REMOTE_LOG_DATA_BLOCK_START)
              progress({ percent: -1, text: blocks === 0 ? 'Waiting for the vehicle to send its log' : `Received ${Math.round(size / 1024)} KB`, received: size, total: 0, rate })
            }, 1000)
          })
        } finally {
          clearInterval(timer)
          closed.off()
          off()
          if (!closed.gone) status(MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS.MAV_REMOTE_LOG_DATA_BLOCK_STOP)
        }
        if (size === 0) {
          await file.keep(new Uint8Array(0))
          throw new Error('The vehicle sent no log. Its LOG_BACKEND_TYPE must include MAVLink.')
        }
        return { path: await file.finish(`${name}.bin`, size), size, seconds: (link.clock() - began) / 1000 }
      }),
    },
  }
}

interface Entry { id: number; num_logs: number; last_log_num: number; time_utc: number; size: number }
/** 5 seconds and 4 tries for the first answer; then what is missing is asked for again. */
async function listLogs(link: Link, v: Vehicle, signal: AbortSignal, seen: (n: number, of: number) => void): Promise<Entry[]> {
  const found = new Map<number, Entry>()
  let of = 0
  let last = 0
  const missing = (): [number, number] => {
    for (let id = Math.max(0, last - of + 1); id <= last; id++) if (!found.has(id)) return [id, last]
    return [0, 0xffff]
  }
  const list = await link.request<Entry[]>({
    what: 'the list of logs', timeout: 5000, retries: 4, signal,
    send: () => {
      const [start, end] = found.size > 0 ? missing() : [0, 0xffff]
      link.send('LOG_REQUEST_LIST', { target_system: v.sysid, target_component: v.compid, start, end }, v)
    },
    expect: (done, again, fail) => {
      let quiet: TimerHandle | undefined
      return [
        link.subscribe('LOG_ENTRY', v, (e) => {
          of = e.num_logs
          last = e.last_log_num
          if (of === 0 && last === 0) return done([])
          found.set(e.id, e)
          seen(found.size, of)
          if (found.size >= of) return done([...found.values()])
          again(false, 4)
          // its last one came and some before it did not
          clearTimeout(quiet)
          quiet = setTimeout(() => again(true), e.id === last ? 0 : 1000)
        }),
        // a transfer from before, or another ground station's
        link.subscribe('LOG_DATA', v, () => fail(new Error('Existing log download already in progress.'))),
        () => clearTimeout(quiet),
      ]
    },
  })
  return list.sort((a, b) => a.id - b.id)
}

/** Whether what there is of a log is of this one: the last of it, which has the time in it, is asked for again. */
async function sameLog(link: Link, v: Vehicle, id: number, chunk: number, source: ByteSource, signal: AbortSignal): Promise<boolean> {
  if (chunk < 0) return false
  const target = { target_system: v.sysid, target_component: v.compid }
  const mine = Uint8Array.from(source.read(chunk * CHUNK, CHUNK))
  return link.request<boolean>({
    what: `log ${id}`, timeout: STALL_MS, retries: 3, signal,
    send: () => void link.send('LOG_REQUEST_DATA', { ...target, id, ofs: chunk * CHUNK, count: CHUNK }, v),
    expect: (done) => [link.subscribe('LOG_DATA', v, (d) => {
      if (d.id === id && d.ofs === chunk * CHUNK) done(d.count === CHUNK && mine.every((b, i) => b === d.data[i]))
    })],
  })
}

/** Answers with how long the log is. */
function download(
  link: Link, v: Vehicle, id: number, listed: number, chunks: Chunks, write: (at: number, bytes: Uint8Array) => void, signal: AbortSignal, progress: (p: LogDownloadProgress) => void,
): Promise<number> {
  const target = { target_system: v.sysid, target_component: v.compid }
  return new Promise<number>((resolve, reject) => {
    let length: number | undefined
    let heard = link.clock()
    let told = heard
    let toldBytes = chunks.count * CHUNK
    let tries = 0
    let next = chunks.first
    let over = false
    const offs: (() => void)[] = []
    const ask = (chunk: number, count?: number) => {
      link.send('LOG_REQUEST_DATA', { ...target, id, ofs: chunk * CHUNK, count: count === undefined ? 0xffff_ffff : count * CHUNK }, v)
    }
    const end = (f: () => void) => {
      if (over) return
      over = true
      offs.forEach((off) => off())
      link.send('LOG_REQUEST_END', target, v)
      f()
    }
    const lost = () => end(() => reject(new Error(`Couldn't download log ${id}: the vehicle stopped sending it`)))
    const tell = (now: number) => {
      const bytes = chunks.count * CHUNK
      const total = length ?? Math.max(listed, bytes)
      const rate = ((bytes - toldBytes) * 1000) / Math.max(1, now - told)
      told = now
      toldBytes = bytes
      progress({ percent: total ? Math.min(100, (bytes * 100) / total) : -1, text: `Downloading log ${id}`, received: Math.min(bytes, total), total, rate })
    }
    const whole = () => {
      if (length === undefined) return false
      if (chunks.gap(Math.ceil(length / CHUNK))) return false
      const n = length
      end(() => resolve(n))
      return true
    }
    offs.push(
      link.subscribe('LOG_DATA', v, (d) => {
        if (d.id !== id || d.ofs % CHUNK !== 0) return
        const now = (heard = link.clock())
        tries = 0
        const i = d.ofs / CHUNK
        if (d.count > 0 && !chunks.has(i)) {
          write(d.ofs, Uint8Array.from(d.data.slice(0, d.count)))
          chunks.add(i)
        }
        // only the end of the log is short: everything we ask for is whole chunks
        if (d.count < CHUNK) length = d.ofs + d.count
        next = Math.max(next, i + 1)
        if (now - told >= TELL_MS) tell(now)
        if (whole()) return
        if (length === undefined) {
          // a log of whole chunks has no short one at its end; asking past it gets an empty one
          if (d.ofs + d.count >= listed && listed > 0 && d.ofs + d.count === next * CHUNK) ask(next, 1)
        } else if (chunks.has(i + 1)) {
          // the end of one gap: straight to the next
          const gap = chunks.gap(Math.ceil(length / CHUNK), i + 1) ?? chunks.gap(Math.ceil(length / CHUNK))
          if (gap) ask(...gap)
        }
      }),
      link.onClosed(() => end(() => reject(new LinkError('The link closed')))),
    )
    const timer = setInterval(() => {
      const now = link.clock()
      if (now - told >= TELL_MS) tell(now)
      if (length === undefined) {
        if (now - heard < STALL_MS) return
        if (++tries > 3) return lost()
        heard = now
        ask(next)
      } else if (now - heard >= GAP_MS) {
        if (++tries > GAP_TRIES) return lost()
        heard = now
        const gap = chunks.gap(Math.ceil(length / CHUNK))
        if (gap) ask(...gap)
      }
    }, 100)
    offs.push(() => clearInterval(timer))
    const stop = () => end(() => reject(signal.reason instanceof Error ? signal.reason : new Error('Canceled')))
    signal.addEventListener('abort', stop, { once: true })
    offs.push(() => signal.removeEventListener('abort', stop))
    if (signal.aborted) return stop()
    tell(heard)
    ask(next)
  })
}

/** When the log's vehicle had its first fix: TP's name for the file. undefined without one, or for something that is no log. */
async function startOf(source: ByteSource): Promise<number | undefined> {
  try {
    const log = await BinLog.open(source)
    const start = log.bootTime
    if (start === undefined) return undefined
    for (const r of log.of('GPS')) if (r.number('Status') >= 3) return log.epoch(r.timeMs)
    return start
  } catch {
    return undefined
  }
}
