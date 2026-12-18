/** ArduPilot's binary dataflash log (.bin). TP ExtLibs/Utilities/BinaryLog.cs and DFLogBuffer.cs. */
import {
  DataLog, drain, drive, LETTERS, LogFormat, LogRecord, type LogValue, type OpenOptions, type Selected,
} from './format.ts'
import { Lines, wantedTypes } from './lines.ts'
import { bytesSource, Window, type ByteSource } from './source.ts'

const HEAD1 = 0xa3
const HEAD2 = 0x95
const FMT = 0x80
const FMT_LENGTH = 89
const CHUNK = 4 * 1024 * 1024
/** the longest message a length of one byte can give */
const MOST = 255

const utf8 = new TextDecoder()
/** up to its first NUL */
export function fixedText(b: Uint8Array, at: number, size: number): string {
  const end = Math.min(at + size, b.length)
  let text = ''
  for (let i = at; i < end; i++) {
    const c = b[i]!
    if (c === 0) break
    if (c >= 0x80) {
      const nul = b.indexOf(0, at)
      return utf8.decode(b.subarray(at, nul < 0 || nul > end ? end : nul))
    }
    text += String.fromCharCode(c)
  }
  return text
}

class BinRecord extends LogRecord {
  readonly line: number
  readonly format: LogFormat
  readonly #v: DataView
  readonly #at: number
  constructor(line: number, format: LogFormat, v: DataView, at: number) {
    super()
    this.line = line
    this.format = format
    this.#v = v
    this.#at = at
  }
  override at(i: number): LogValue | undefined {
    const offset = this.format.offsets[i] ?? -1
    if (offset < 0) return undefined
    const at = this.#at + offset
    const letter = this.format.letters[i]!
    const read = LETTERS[letter]!.number
    if (read) {
      const x = read(this.#v, at)
      if ((letter === 'Q' || letter === 'q') && !Number.isSafeInteger(x)) return letter === 'Q' ? this.#v.getBigUint64(at, true) : this.#v.getBigInt64(at, true)
      return x
    }
    if (letter === 'a') return Int16Array.from({ length: 32 }, (_, n) => this.#v.getInt16(at + n * 2, true))
    const { buffer, byteOffset, byteLength } = this.#v
    return fixedText(new Uint8Array(buffer, byteOffset, byteLength), at, LETTERS[letter]!.size)
  }
  override numberAt(i: number): number {
    const offset = this.format.offsets[i] ?? -1
    const read = offset < 0 ? undefined : LETTERS[this.format.letters[i]!]!.number
    return read ? read(this.#v, this.#at + offset) : NaN
  }
  override bytesAt(i: number): Uint8Array {
    const offset = this.format.offsets[i] ?? -1
    if (offset < 0) return new Uint8Array(0)
    return new Uint8Array(this.#v.buffer, this.#v.byteOffset + this.#at + offset, LETTERS[this.format.letters[i]!]!.size)
  }
}

export class BinLog extends DataLog {
  readonly kind = 'bin'
  readonly source: ByteSource
  readonly #lines = new Lines()
  readonly #window: Window

  private constructor(source: ByteSource) {
    super()
    this.source = source
    this.#window = new Window(source)
  }
  static from(bytes: Uint8Array): BinLog {
    const log = new BinLog(bytesSource(bytes))
    drain(log.#scan())
    return log
  }
  static async open(source: ByteSource, o: OpenOptions = {}): Promise<BinLog> {
    const log = new BinLog(source)
    await drive(log.#scan(), o)
    return log
  }

  /** Finds every message. The FMT messages met on the way give the sizes of those after them. TP ScanMessages. */
  *#scan(): Generator<number, void> {
    const { source } = this
    const lengths = new Uint8Array(256)
    const counts = new Float64Array(256)
    lengths[FMT] = FMT_LENGTH
    this.define(new LogFormat(FMT, 'FMT', FMT_LENGTH, 'BBnNZ', ['Type', 'Length', 'Name', 'Format', 'Columns']))
    let o = 0
    while (o + 3 <= source.size) {
      const b = source.read(o, CHUNK)
      const last = o + b.length >= source.size
      const end = last ? b.length : b.length - MOST
      let p = 0
      while (p < end) {
        const type = b[p + 2]!
        const length = b[p] === HEAD1 && b[p + 1] === HEAD2 ? lengths[type]! : 0
        if (length === 0 || p + length > b.length) {
          p++
          this.skipped++
          continue
        }
        if (type === FMT) {
          const id = b[p + 3]!
          // the one for FMT itself says what we know; a length that can't be would never move on
          if (id !== FMT && b[p + 4]! >= 3) {
            lengths[id] = b[p + 4]!
            const letters = fixedText(b, p + 9, 16)
            const names = fixedText(b, p + 25, 64)
            this.define(new LogFormat(id, fixedText(b, p + 5, 4).trim(), b[p + 4]!, letters, names === '' ? [] : names.split(',').map((n) => n.trim())))
          }
        }
        this.#lines.push(o + p, type)
        counts[type]!++
        p += length
      }
      o += p
      yield Math.min(1, o / source.size)
      if (last) break
    }
    this.count = this.#lines.count
    for (const [id, f] of this.byId) if (counts[id]! > 0) this.counts.set(f.name, (this.counts.get(f.name) ?? 0) + counts[id]!)
    this.readHeader()
  }

  #at(line: number): { format: LogFormat; at: number } {
    const format = this.byId.get(this.#lines.type(line))!
    return { format, at: this.#window.fill(this.#lines.start(line), format.length) }
  }
  record(line: number): LogRecord {
    if (!(line >= 0 && line < this.count)) throw new RangeError(`The log has no line ${line}`)
    const { format, at } = this.#at(line)
    return new BinRecord(line, format, this.#window.view, at)
  }
  /** A message's bytes, with its header. */
  bytes(line: number): Uint8Array {
    const { format, at } = this.#at(line)
    return this.#window.bytes.subarray(at, at + format.length)
  }
  *records(selected?: Selected, from = 0, to = this.count): IterableIterator<LogRecord> {
    const wanted = selected && wantedTypes(selected.ids)
    for (let i = this.#lines.next(from, to, wanted); i < to; i = this.#lines.next(i + 1, to, wanted)) {
      const r = this.record(i)
      const only = selected?.instance.get(r.format.id)
      if (!only || only.has(r.instance)) yield r
    }
  }
  override numbers(selected: Selected, field: string, cb: (line: number, timeMs: number, value: number) => void, from = 0, to = this.count): void {
    const wanted = wantedTypes(selected.ids)
    const readers = new Map([...selected.ids].map((id) => {
      const f = this.byId.get(id)!
      const of = (i: number) => ({ offset: f.offsets[i] ?? -1, read: LETTERS[f.letters[i] ?? '']?.number })
      const only = selected.instance.get(id)
      return [id, { value: of(f.indexOf(field)), time: of(f.timeField), scale: f.timeScale, only, inst: of(f.instanceField) }]
    }))
    for (let i = this.#lines.next(from, to, wanted); i < to; i = this.#lines.next(i + 1, to, wanted)) {
      const { format, at } = this.#at(i)
      const r = readers.get(format.id)!
      const v = this.#window.view
      if (r.only) {
        const inst = r.inst.read && r.inst.offset >= 0 ? String(r.inst.read(v, at + r.inst.offset)) : this.record(i).instance
        if (!r.only.has(inst)) continue
      }
      const time = r.time.read && r.time.offset >= 0 ? r.time.read(v, at + r.time.offset) / r.scale : NaN
      cb(i, time, r.value.read && r.value.offset >= 0 ? r.value.read(v, at + r.value.offset) : NaN)
    }
  }
}
