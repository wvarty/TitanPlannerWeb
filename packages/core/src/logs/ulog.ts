/**
 * PX4's .ulg. TP ExtLibs/Utilities/ULog.cs, which only prints one; the format is
 * https://docs.px4.io/main/en/dev_log/ulog_file_format.html
 */
import { DataLog, drain, drive, LogFormat, LogRecord, type LogValue, type OpenOptions, type Selected } from './format.ts'
import { Lines, wantedTypes } from './lines.ts'
import { bytesSource, Window, type ByteSource } from './source.ts'

const HEADER = 16
const CHUNK = 4 * 1024 * 1024
const MOST = 3 + 0xffff
const u64 = (v: DataView, at: number): number => v.getUint32(at + 4, true) * 0x1_0000_0000 + v.getUint32(at, true)
type Read = (v: DataView, at: number) => number
const TYPES: Readonly<Record<string, { size: number; letter: string; read: Read }>> = {
  int8_t: { size: 1, letter: 'b', read: (v, at) => v.getInt8(at) },
  uint8_t: { size: 1, letter: 'B', read: (v, at) => v.getUint8(at) },
  bool: { size: 1, letter: 'B', read: (v, at) => v.getUint8(at) },
  char: { size: 1, letter: 'Z', read: (v, at) => v.getUint8(at) },
  int16_t: { size: 2, letter: 'h', read: (v, at) => v.getInt16(at, true) },
  uint16_t: { size: 2, letter: 'H', read: (v, at) => v.getUint16(at, true) },
  int32_t: { size: 4, letter: 'i', read: (v, at) => v.getInt32(at, true) },
  uint32_t: { size: 4, letter: 'I', read: (v, at) => v.getUint32(at, true) },
  int64_t: { size: 8, letter: 'q', read: (v, at) => v.getInt32(at + 4, true) * 0x1_0000_0000 + v.getUint32(at, true) },
  uint64_t: { size: 8, letter: 'Q', read: u64 },
  float: { size: 4, letter: 'f', read: (v, at) => v.getFloat32(at, true) },
  double: { size: 8, letter: 'd', read: (v, at) => v.getFloat64(at, true) },
}

interface Field { name: string; letter: string; offset: number; read: Read; text: number }
class UlogFormat extends LogFormat {
  readonly parts: readonly Field[]
  constructor(id: number, name: string, size: number, parts: readonly Field[]) {
    super(id, name, size, parts.map((p) => p.letter).join(''), parts.map((p) => p.name))
    this.parts = parts
  }
}
const utf8 = new TextDecoder()

class UlogRecord extends LogRecord {
  readonly line: number
  override readonly format: UlogFormat
  readonly #v: DataView
  readonly #at: number
  readonly #instance: string
  /** `at`: its values, after the message's header and id */
  constructor(line: number, format: UlogFormat, v: DataView, at: number, instance: string) {
    super()
    this.line = line
    this.format = format
    this.#v = v
    this.#at = at
    this.#instance = instance
  }
  override at(i: number): LogValue | undefined {
    const f = this.format.parts[i]
    if (!f) return undefined
    const at = this.#at + f.offset
    if (f.text > 0) {
      const b = new Uint8Array(this.#v.buffer, this.#v.byteOffset + at, Math.min(f.text, this.#v.byteLength - at))
      const end = b.indexOf(0)
      return utf8.decode(end < 0 ? b : b.subarray(0, end))
    }
    return this.numberAt(i)
  }
  override numberAt(i: number): number {
    const f = this.format.parts[i]
    if (!f || f.text > 0) return NaN
    const at = this.#at + f.offset
    // the logger cuts the padding from a message's end
    return at + TYPE_SIZE[f.letter]! <= this.#v.byteLength ? f.read(this.#v, at) : NaN
  }
  override get instance(): string {
    return this.#instance
  }
  override get timeMs(): number {
    return this.numberAt(this.format.indexOf('timestamp')) / 1000
  }
}
const TYPE_SIZE: Record<string, number> = Object.fromEntries(Object.values(TYPES).map((t) => [t.letter, t.size]))

class ParamRecord extends LogRecord {
  readonly line: number
  readonly format: LogFormat
  readonly #values: readonly LogValue[]
  constructor(line: number, format: LogFormat, values: readonly LogValue[]) {
    super()
    this.line = line
    this.format = format
    this.#values = values
  }
  override at(i: number): LogValue | undefined {
    return this.#values[i]
  }
}

export class ULog extends DataLog {
  readonly kind = 'ulog'
  readonly source: ByteSource
  readonly #lines = new Lines(true)
  readonly #window: Window
  /** messages the header has, and those logged as text: kept, they are few */
  readonly #kept = new Map<number, ParamRecord>()
  readonly #subscriptions = new Map<number, { format: UlogFormat; instance: string }>()
  /** "I" messages: ver_hw, sys_name, ... */
  readonly info = new Map<string, LogValue>()
  /** ms the logger lost */
  dropout = 0
  version = 0

  private constructor(source: ByteSource) {
    super()
    this.source = source
    this.#window = new Window(source)
  }
  static from(bytes: Uint8Array): ULog {
    const log = new ULog(bytesSource(bytes))
    drain(log.#scan())
    return log
  }
  static async open(source: ByteSource, o: OpenOptions = {}): Promise<ULog> {
    const log = new ULog(source)
    await drive(log.#scan(), o)
    return log
  }
  override hasInstances(type: string): boolean {
    return (this.instances.get(type)?.length ?? 0) > 1
  }

  *#scan(): Generator<number, void> {
    const { source } = this
    this.version = source.read(7, 1)[0] ?? 0
    const definitions = new Map<string, [type: string, name: string][]>()
    const instances = new Map<string, Set<string>>()
    const text = new LogFormat(65_000, 'MSG', 0, 'QBZ', ['TimeUS', 'Level', 'Message'])
    const param = new LogFormat(65_001, 'PARM', 0, 'QNfb', ['TimeUS', 'Name', 'Value', 'Default'])
    const keep = (start: number, format: LogFormat, values: LogValue[]) => {
      if (!this.byId.has(format.id)) this.define(format)
      this.#kept.set(this.#lines.count, new ParamRecord(this.#lines.count, format, values))
      this.#lines.push(start, format.id)
      this.counts.set(format.name, (this.counts.get(format.name) ?? 0) + 1)
    }
    let appended: number[] = []
    let time = 0
    for (let o = HEADER; o < source.size;) {
      const b = source.read(o, CHUNK)
      const v = new DataView(b.buffer, b.byteOffset, b.length)
      const last = o + b.length >= source.size
      const end = last ? b.length : b.length - MOST
      let p = 0
      while (p + 3 <= end) {
        // the data of a log written to again after a crash starts where the header says, wherever the last message is cut
        const next = appended.find((a) => a > o + p)
        const size = v.getUint16(p, true)
        if (next !== undefined && o + p + 3 + size > next) {
          this.skipped += next - o - p
          p = next - o
          appended = appended.filter((a) => a > next)
          if (p >= b.length) break
          continue
        }
        if (p + 3 + size > b.length) {
          this.skipped += b.length - p
          p = b.length
          break
        }
        const at = p + 3
        const str = (from: number, to: number) => utf8.decode(b.subarray(from, to))
        /** "float[3] name", and what follows as that */
        const keyed = (from: number): [key: string, value: LogValue] => {
          const n = b[from]!
          const [type = '', key = ''] = str(from + 1, from + 1 + n).split(' ')
          const start = from + 1 + n
          const m = /^(\w+)(?:\[(\d+)\])?$/.exec(type)
          const t = TYPES[m?.[1] ?? '']
          if (!t || m?.[1] === 'char') return [key, str(start, at + size)]
          if (m?.[2]) return [key, Array.from({ length: Number(m[2]) }, (_, i) => (start + (i + 1) * t.size <= at + size ? t.read(v, start + i * t.size) : NaN))]
          return [key, start + t.size <= at + size ? t.read(v, start) : NaN]
        }
        switch (String.fromCharCode(b[p + 2]!)) {
          case 'B':
            if (b[at + 8]! & 1) appended = [0, 1, 2].map((i) => u64(v, at + 16 + i * 8)).filter((a) => a > 0)
            // flags we don't know mean a log we can't read
            if (b[at + 8]! & ~1 || b.subarray(at + 9, at + 16).some((x) => x !== 0)) throw new Error('This ULog needs a newer reader')
            break
          case 'F': {
            const [name = '', fields = ''] = str(at, at + size).split(/:(.*)/s)
            definitions.set(name, fields.split(';').flatMap((f) => (f.trim() ? [f.trim().split(/\s+/) as [string, string]] : [])))
            break
          }
          case 'I': {
            const [key, value] = keyed(at)
            this.info.set(key, value)
            break
          }
          case 'P': {
            const [key, value] = keyed(at)
            keep(o + p, param, [time, key, value, NaN])
            break
          }
          case 'Q': {
            // bit 0: the system's default, bit 1: the configuration's
            const [key, value] = keyed(at + 1)
            keep(o + p, param, [time, key, NaN, value])
            break
          }
          case 'A': {
            const id = v.getUint16(at + 1, true)
            const name = str(at + 3, at + size)
            const instance = String(b[at]!)
            let format = this.formats.get(name) as UlogFormat | undefined
            if (!format) {
              const parts = flatten(definitions, name)
              if (!parts) break
              format = new UlogFormat(this.formats.size, name, parts.size, parts.fields)
              this.define(format)
            }
            this.#subscriptions.set(id, { format, instance })
            break
          }
          case 'D': {
            const s = this.#subscriptions.get(v.getUint16(at, true))
            if (!s) break
            const t = s.format.parts[s.format.indexOf('timestamp')]
            if (t) time = t.read(v, at + 2 + t.offset)
            const seen = instances.get(s.format.name) ?? new Set()
            instances.set(s.format.name, seen.add(s.instance))
            this.#lines.push(o + p, s.format.id)
            this.counts.set(s.format.name, (this.counts.get(s.format.name) ?? 0) + 1)
            break
          }
          case 'L': keep(o + p, text, [u64(v, at + 1), b[at]! - 48, str(at + 9, at + size)]); break
          case 'C': keep(o + p, text, [u64(v, at + 3), b[at]! - 48, str(at + 11, at + size)]); break
          case 'O': this.dropout += v.getUint16(at, true); break
        }
        p = at + size
      }
      o += p
      yield Math.min(1, o / source.size)
      if (last) break
    }
    this.count = this.#lines.count
    for (const [name, s] of instances) this.instances.set(name, [...s].sort((a, b) => Number(a) - Number(b)))
    this.bootTime = this.#gpsTime()
  }
  /** PX4 logs the GPS's UTC beside the time since the start */
  #gpsTime(): number | undefined {
    for (const name of ['vehicle_gps_position', 'sensor_gps']) {
      for (const r of this.of(name)) {
        const utc = r.number('time_utc_usec')
        if (utc > Date.UTC(2000, 0, 1) * 1000) return utc / 1000 - r.timeMs
      }
    }
    return undefined
  }

  record(line: number): LogRecord {
    if (!(line >= 0 && line < this.count)) throw new RangeError(`The log has no line ${line}`)
    const kept = this.#kept.get(line)
    if (kept) return kept
    const start = this.#lines.start(line)
    let at = this.#window.fill(start, 5)
    const size = this.#window.view.getUint16(at, true)
    at = this.#window.fill(start, 3 + size)
    const v = this.#window.view
    const id = v.getUint16(at + 3, true)
    const format = this.byId.get(this.#lines.type(line)) as UlogFormat
    // an id can be given to another topic in an appended part: the line's own type stands
    const s = this.#subscriptions.get(id)
    return new UlogRecord(line, format, new DataView(v.buffer, v.byteOffset + at + 5, size - 2), 0, s?.instance ?? '0')
  }
  *records(selected?: Selected, from = 0, to = this.count): IterableIterator<LogRecord> {
    const wanted = selected && wantedTypes(selected.ids)
    for (let i = this.#lines.next(from, to, wanted); i < to; i = this.#lines.next(i + 1, to, wanted)) {
      const r = this.record(i)
      const only = selected?.instance.get(r.format.id)
      if (!only || only.has(r.instance)) yield r
    }
  }
}

/** A format's fields with those of the formats in it in their place: "pos.x", "voltages[3]". Padding has its space only. */
function flatten(all: ReadonlyMap<string, [string, string][]>, name: string, depth = 0): { size: number; fields: Field[] } | undefined {
  const def = all.get(name)
  if (!def || depth > 8) return undefined
  const fields: Field[] = []
  let offset = 0
  for (const [type, field] of def) {
    const m = /^([\w/-]+)(?:\[(\d+)\])?$/.exec(type)
    if (!m) return undefined
    const [, base = '', n] = m
    const count = n === undefined ? 1 : Number(n)
    const padding = field.startsWith('_padding')
    const t = TYPES[base]
    if (t) {
      if (base === 'char') {
        if (!padding) fields.push({ name: field, letter: 'Z', offset, read: t.read, text: count })
      } else if (!padding) {
        for (let i = 0; i < count; i++) fields.push({ name: n === undefined ? field : `${field}[${i}]`, letter: t.letter, offset: offset + i * t.size, read: t.read, text: 0 })
      }
      offset += count * t.size
      continue
    }
    const inner = flatten(all, base, depth + 1)
    if (!inner) return undefined
    for (let i = 0; i < count; i++) {
      if (!padding) for (const f of inner.fields) fields.push({ ...f, name: `${field}${n === undefined ? '' : `[${i}]`}.${f.name}`, offset: offset + f.offset })
      offset += inner.size
    }
  }
  return { size: offset, fields }
}
