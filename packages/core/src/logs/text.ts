/** ArduPilot's text dataflash log (.log), and turning a binary one into it. TP ExtLibs/Utilities/DFLog.cs and BinaryLog.cs. */
import {
  DataLog, drain, drive, LogFormat, LogRecord, type LogValue, type OpenOptions, type Selected,
} from './format.ts'
import { Lines, wantedTypes } from './lines.ts'
import { modeName } from './names.ts'
import { bytesSource, Window, type ByteSource } from './source.ts'

const CHUNK = 4 * 1024 * 1024
const NEWLINE = 10
const utf8 = new TextDecoder()

const ESCAPES: Record<string, string> = { '\\\\': '\\', '\\n': '\n', '\\r': '\r', '\\t': '\t' }
/** What TP writes for the characters a line can't have. BinaryLog.EscapeText. */
export const escapeText = (s: string): string =>
  // eslint-disable-next-line no-control-regex -- control characters are what it is for
  s.replace(/[\\\x00-\x1f\x7f-\xff]/g, (c) => Object.keys(ESCAPES).find((k) => ESCAPES[k] === c) ?? `\\x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
export const unescapeText = (s: string): string =>
  s.includes('\\') ? s.replace(/\\(?:x([0-9a-fA-F]{2})|[\\nrt])/g, (m, hex: string | undefined) => (hex ? String.fromCharCode(parseInt(hex, 16)) : ESCAPES[m]!)) : s

const TEXT = new Set(['n', 'N', 'Z'])
/** what was escaped was bytes: UTF-8 in a message's text */
const plain = (s: string): string => {
  const t = unescapeText(s)
  return t !== s && /[\x80-\xff]/.test(t) ? utf8.decode(Uint8Array.from(t, (c) => c.charCodeAt(0))) : t
}

class TextRecord extends LogRecord {
  readonly line: number
  readonly format: LogFormat
  readonly #texts: string[]
  constructor(line: number, format: LogFormat, texts: string[]) {
    super()
    this.line = line
    this.format = format
    this.#texts = texts
  }
  override at(i: number): LogValue | undefined {
    const s = this.#texts[i]
    const letter = this.format.letters[i] ?? ''
    if (s === undefined || i >= this.format.fields.length) return undefined
    if (TEXT.has(letter)) return plain(s)
    if (letter === 'a') return Int16Array.from(s.replace(/^\[|\]$/g, '').split(/\s+/), Number)
    const x = s === '' ? NaN : Number(s)
    // a mode's name, or NaN as C# writes it
    if (Number.isNaN(x)) return s === 'NaN' || s === '' ? NaN : s
    return (letter === 'Q' || letter === 'q') && !Number.isSafeInteger(x) && /^-?\d+$/.test(s) ? BigInt(s) : x
  }
  override textAt(i: number): string {
    const s = this.#texts[i] ?? ''
    return TEXT.has(this.format.letters[i] ?? '') ? plain(s) : s
  }
  override bytesAt(i: number): Uint8Array {
    return Uint8Array.from(unescapeText(this.#texts[i] ?? ''), (c) => c.charCodeAt(0))
  }
}

export class TextLog extends DataLog {
  readonly kind = 'log'
  readonly source: ByteSource
  readonly #lines = new Lines()
  readonly #window: Window

  private constructor(source: ByteSource) {
    super()
    this.source = source
    this.#window = new Window(source)
  }
  static from(bytes: Uint8Array): TextLog {
    const log = new TextLog(bytesSource(bytes))
    drain(log.#scan())
    return log
  }
  static async open(source: ByteSource, o: OpenOptions = {}): Promise<TextLog> {
    const log = new TextLog(source)
    await drive(log.#scan(), o)
    return log
  }

  *#scan(): Generator<number, void> {
    const { source } = this
    this.define(new LogFormat(0x80, 'FMT', 89, 'BBnNZ', ['Type', 'Length', 'Name', 'Format', 'Columns']))
    const counts = new Map<LogFormat['name'], number>()
    let o = 0
    while (o < source.size) {
      const b = source.read(o, CHUNK)
      const last = o + b.length >= source.size
      let p = 0
      while (p < b.length) {
        const n = b.indexOf(NEWLINE, p)
        if (n < 0 && !last) break
        const end = n < 0 ? b.length : n
        let name = ''
        let q = p
        // old firmware wrote "GPS: 3, ..."
        for (; q < end && b[q] !== 44 && b[q] !== 58 && q - p < 16; q++) name += String.fromCharCode(b[q]!)
        if (name === 'FMT') this.#define(utf8.decode(b.subarray(q + 1, end)))
        const f = q < end ? this.formats.get(name) : undefined
        if (f) {
          this.#lines.push(o + p, f.id)
          counts.set(name, (counts.get(name) ?? 0) + 1)
        } else this.skipped += end - p
        p = end + 1
      }
      // a line longer than the chunk is no log's
      o += p === 0 ? b.length : p
      yield Math.min(1, o / source.size)
      if (last) break
    }
    this.count = this.#lines.count
    for (const [name, n] of counts) this.counts.set(name, n)
    this.readHeader()
  }
  /** "128, 89, FMT, BBnNZ, Type,Length,..." */
  #define(rest: string): void {
    const [id = '', length = '', name = '', letters = '', ...fields] = rest.split(/[,:]/).map((s) => s.trim())
    const n = Number(id)
    if (id === '' || !(n >= 0 && n < 256) || name === '' || name === 'FMT') return
    const known = this.formats.get(name)
    if (known && known.id === n && known.letters === letters && known.fields.join() === fields.join()) return
    this.define(new LogFormat(n, name, Number(length), letters, fields))
  }

  record(line: number): LogRecord {
    if (!(line >= 0 && line < this.count)) throw new RangeError(`The log has no line ${line}`)
    const format = this.byId.get(this.#lines.type(line))!
    const start = this.#lines.start(line)
    for (let size = 1024; ; size *= 8) {
      const at = this.#window.fill(start, Math.min(size, this.source.size - start))
      const b = this.#window.bytes
      const n = b.indexOf(NEWLINE, at)
      if (n < 0 && start - at + b.length < this.source.size && size < CHUNK) continue
      return new TextRecord(line, format, splitFields(utf8.decode(b.subarray(at, n < 0 ? b.length : n)), format))
    }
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

/** A last field of text has the commas it has: TP cuts a message at its first comma or colon. */
function splitFields(line: string, format: LogFormat): string[] {
  const body = line.replace(/\r$/, '').replace(/^[^,:]*[,:]/, '')
  const parts = body.split(',')
  const n = format.fields.length
  if (parts.length > n && n > 0 && format.letters[n - 1] === 'Z') return [...parts.slice(0, n - 1), parts.slice(n - 1).join(',')].map((s) => s.trim())
  return parts.map((s) => s.trim())
}

/** One message as TP's .log has it, without the line's end. BinaryLog.ProcessMessage. */
export function recordLine(log: DataLog, r: LogRecord): string {
  const { letters, fields } = r.format
  const values = fields.map((_, i) => {
    const letter = letters[i] ?? ''
    if (letter === 'M') return modeName(log.firmware, r.numberAt(i)) ?? r.textAt(i)
    if (letter !== 'Z') return r.textAt(i)
    const bytes = r.bytesAt(i)
    // a file's bytes are all wanted, a text ends at its first NUL
    const nul = bytes.indexOf(0)
    const n = r.type === 'FILE' && r.has('Length') ? r.number('Length') : nul < 0 ? bytes.length : nul
    return escapeText(String.fromCharCode(...bytes.subarray(0, n)))
  })
  return `${r.type}, ${values.join(', ')}`
}
