/** Titan Planner's .tlog: each packet after eight bytes of time, big-endian microseconds since 1970. */
import { checkFrame, frameLength, STX1, STX2, type MavFrame } from '../mavlink/frame.ts'
import type { Link } from './link.ts'

export function tlogRecord(bytes: Uint8Array, time: number): Uint8Array {
  const out = new Uint8Array(8 + bytes.length)
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.round(time)) * 1000n)
  out.set(bytes, 8)
  return out
}

/** Sends every packet of a link, both ways, to `write`. TP SaveToTlog. */
export function recordTlog(link: Link, write: (record: Uint8Array) => void): () => void {
  const save = (b: Uint8Array) => write(tlogRecord(b, link.clock()))
  const offs = [link.onRaw(save), link.onSent(save)]
  return () => offs.forEach((f) => f())
}

/** TP reads a time only when it is before the year 3110, and goes on without one that isn't. */
const MAX_US = 9_999_999n * 3_600_000_000n

export class TlogFile {
  readonly bytes: Uint8Array
  readonly start: number = 0
  readonly end: number = 0
  /** offset and time of a packet about every second, for seeking */
  readonly #index: { at: number; time: number }[] = []
  readonly #view: DataView
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let first = 0
    let last = 0
    for (let at = 0; ;) {
      const r = this.#locate(at)
      if (!r) break
      if (r.time !== undefined) {
        if (!first) first = r.time
        last = Math.max(last, r.time)
        const prev = this.#index.at(-1)
        if (!prev || r.time - prev.time >= 1000) this.#index.push({ at, time: r.time })
      }
      at = r.next
    }
    this.start = first
    this.end = last
  }

  /** Where the next packet at or after `at` is. Bytes that aren't one are passed over, as TP does after lost sync. */
  #locate(at: number): { from: number; next: number; time: number | undefined } | undefined {
    const b = this.bytes
    let time: number | undefined
    let o = at
    if (o + 8 >= b.length) return undefined
    // a timestamp's first byte is 0 until long after 3110
    if (b[o] !== STX1 && b[o] !== STX2) {
      const us = this.#view.getBigUint64(o)
      if (us < MAX_US) time = Number(us) / 1000
      o += 8
    }
    while (o < b.length && b[o] !== STX1 && b[o] !== STX2) o++
    const n = frameLength(b, o, b.length)
    return n === undefined || o + n > b.length ? undefined : { from: o, next: o + n, time }
  }

  /** The packet at `at` and where the next one starts; `frame` is undefined when it is damaged. */
  read(at: number, time: number): { frame: MavFrame | undefined; time: number; next: number } | undefined {
    const r = this.#locate(at)
    if (!r) return undefined
    const t = r.time ?? time
    const frame = checkFrame(this.bytes.slice(r.from, r.next), t)
    // a false start byte must not swallow good packets
    return { frame, time: t, next: frame ? r.next : r.from + 1 }
  }

  offsetAt(time: number): number {
    let lo = 0
    let hi = this.#index.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.#index[mid]!.time <= time) lo = mid + 1
      else hi = mid
    }
    return this.#index[Math.max(0, lo - 1)]?.at ?? 0
  }
}

/** Plays a log into a link at a speed. */
export class TlogPlayer {
  readonly log: TlogFile
  readonly link: Link
  playing = false
  speed = 1
  #at = 0
  #from = 0
  #wall = 0
  #timer: TimerHandle | undefined
  readonly #onChange: () => void

  constructor(log: TlogFile, link: Link, onChange: () => void = () => {}) {
    this.log = log
    this.link = link
    this.#onChange = onChange
    link.state = 'playback'
    link.logTime = log.start
  }
  get time(): number {
    return this.link.logTime
  }
  get atEnd(): boolean {
    return this.#at >= this.log.bytes.length
  }
  play(): void {
    if (this.playing) return
    if (this.atEnd) this.seek(this.log.start)
    this.playing = true
    this.#rebase()
    this.#timer = setInterval(() => this.#step(), 20)
    this.#onChange()
  }
  pause(): void {
    if (!this.playing) return
    this.playing = false
    clearInterval(this.#timer)
    this.#onChange()
  }
  setSpeed(x: number): void {
    this.speed = x
    this.#rebase()
    this.#onChange()
  }
  seek(time: number): void {
    const t = Math.min(Math.max(time, this.log.start), this.log.end)
    this.#at = this.log.offsetAt(t)
    this.link.logTime = t
    this.#rebase()
    this.#onChange()
  }
  stop(): void {
    this.playing = false
    clearInterval(this.#timer)
  }
  #rebase(): void {
    this.#from = this.link.logTime
    this.#wall = this.link.clock()
  }
  #step(): void {
    this.advanceTo(this.#from + (this.link.clock() - this.#wall) * this.speed)
    if (this.atEnd) this.pause()
  }
  /** Feeds every packet up to a log time. */
  advanceTo(time: number): void {
    while (!this.atEnd) {
      const r = this.log.read(this.#at, this.link.logTime)
      if (!r) {
        this.#at = this.log.bytes.length
        break
      }
      if (r.time > time) break
      this.#at = r.next
      this.link.logTime = Math.max(r.time, this.log.start)
      if (r.frame) this.link.handle(r.frame)
    }
  }
}
