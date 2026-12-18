/** A telemetry log read as the other logs are: its messages are types, a vehicle's "1.1" is the instance. TP Log/MavlinkLog.cs. */
import { checkFrame, frameLength, STX1, STX2, type MavFrame } from '../mavlink/frame.ts'
import type { FieldDef, MessageDef } from '../mavlink/payload.ts'
import { MAV_AUTOPILOT, MAV_TYPE } from '../mavlink/index.ts'
import { DataLog, drain, drive, LogFormat, LogRecord, type LogValue, type OpenOptions, type Selected } from './format.ts'
import { Lines, wantedTypes } from './lines.ts'
import { bytesSource, Window, type ByteSource } from './source.ts'

const CHUNK = 4 * 1024 * 1024
const MOST = 8 + 300
/** TP takes a time only from before the year 3110 */
const MAX_MS = 9_999_999 * 3_600_000

class TlogFormat extends LogFormat {
  readonly def: MessageDef
  /** for each field here, the message's, and which of its values */
  readonly from: readonly [field: FieldDef, index: number][]
  constructor(id: number, def: MessageDef) {
    const from = def.fields.flatMap((f): [FieldDef, number][] => (f.array && f.type !== 'char' ? Array.from({ length: f.array }, (_, i) => [f, i]) : [[f, 0]]))
    super(id, def.name, def.length, from.map(([f]) => (f.type === 'char' ? 'Z' : f.type === 'float' ? 'f' : 'd')).join(''),
      from.map(([f, i]) => (f.array && f.type !== 'char' ? `${f.name}[${i}]` : f.name)))
    this.def = def
    this.from = from
  }
}

export class TlogRecord extends LogRecord {
  readonly line: number
  override readonly format: TlogFormat
  readonly frame: MavFrame
  readonly #timeMs: number
  constructor(line: number, format: TlogFormat, frame: MavFrame, timeMs: number) {
    super()
    this.line = line
    this.format = format
    this.frame = frame
    this.#timeMs = timeMs
  }
  override at(i: number): LogValue | undefined {
    const [f, index] = this.format.from[i] ?? []
    if (!f) return undefined
    const v = (this.frame.data as Record<string, unknown>)[f.name] as LogValue | readonly LogValue[]
    return f.array && f.type !== 'char' ? (v as readonly LogValue[])[index!] : (v as LogValue)
  }
  override get timeMs(): number {
    return this.#timeMs
  }
  override get instance(): string {
    return `${this.frame.sysid}.${this.frame.compid}`
  }
}

export class TlogLog extends DataLog {
  readonly kind = 'tlog'
  readonly source: ByteSource
  readonly #lines = new Lines(true)
  readonly #window: Window
  /** ms since 1970 of each packet */
  #times = new Float64Array(4096)
  readonly #formats = new Map<number, TlogFormat>()

  private constructor(source: ByteSource) {
    super()
    this.source = source
    this.#window = new Window(source)
  }
  static from(bytes: Uint8Array): TlogLog {
    const log = new TlogLog(bytesSource(bytes))
    drain(log.#scan())
    return log
  }
  static async open(source: ByteSource, o: OpenOptions = {}): Promise<TlogLog> {
    const log = new TlogLog(source)
    await drive(log.#scan(), o)
    return log
  }
  override hasInstances(): boolean {
    return true
  }

  *#scan(): Generator<number, void> {
    const { source } = this
    const seen = new Map<string, Set<string>>()
    let time: number | undefined
    for (let o = 0; o < source.size;) {
      const b = source.read(o, CHUNK)
      const v = new DataView(b.buffer, b.byteOffset, b.length)
      const last = o + b.length >= source.size
      const end = last ? b.length : b.length - MOST
      let p = 0
      while (p < end) {
        let q = p
        // a time's first byte is 0 until long after 3110
        if (b[q] !== STX1 && b[q] !== STX2 && q + 8 < b.length) {
          const ms = Number(v.getBigUint64(q)) / 1000
          if (ms < MAX_MS && (b[q + 8] === STX1 || b[q + 8] === STX2)) {
            time = ms
            q += 8
          } else {
            p++
            this.skipped++
            continue
          }
        }
        const n = frameLength(b, q, b.length)
        const frame = n !== undefined && q + n <= b.length ? checkFrame(b.slice(q, q + n), time ?? 0) : undefined
        if (!frame?.def) {
          // one we don't know is passed over whole, false starts a byte at a time
          p = frame ? q + frame.bytes.length : q + 1
          this.skipped += frame ? frame.bytes.length : 1
          continue
        }
        let f = this.#formats.get(frame.msgid)
        if (!f) {
          this.#formats.set(frame.msgid, (f = new TlogFormat(this.#formats.size, frame.def)))
          this.define(f)
          seen.set(f.name, new Set())
        }
        seen.get(f.name)!.add(`${frame.sysid}.${frame.compid}`)
        this.#push(o + q, f.id, time ?? 0)
        this.counts.set(f.name, (this.counts.get(f.name) ?? 0) + 1)
        p = q + frame.bytes.length
      }
      o += p
      yield Math.min(1, o / source.size)
      if (last) break
    }
    this.count = this.#lines.count
    for (const [name, s] of seen) this.instances.set(name, [...s].sort((a, b) => Number(a) - Number(b)))
    this.bootTime = this.count ? this.#times[0] : undefined
    this.firmware = this.#vehicle()
  }
  #push(start: number, type: number, time: number): void {
    if (this.#lines.count === this.#times.length) {
      const more = new Float64Array(this.#times.length * 2)
      more.set(this.#times)
      this.#times = more
    }
    this.#times[this.#lines.count] = time
    this.#lines.push(start, type)
  }
  #vehicle(): DataLog['firmware'] {
    for (const r of this.of('HEARTBEAT')) {
      if (r.number('autopilot') !== MAV_AUTOPILOT.ARDUPILOTMEGA) continue
      switch (r.number('type')) {
        case MAV_TYPE.FIXED_WING:
        case MAV_TYPE.VTOL_TAILSITTER_DUOROTOR:
        case MAV_TYPE.VTOL_TAILSITTER_QUADROTOR:
        case MAV_TYPE.VTOL_TILTROTOR: return 'ArduPlane'
        case MAV_TYPE.GROUND_ROVER:
        case MAV_TYPE.SURFACE_BOAT: return 'ArduRover'
        case MAV_TYPE.ANTENNA_TRACKER: return 'ArduTracker'
        case MAV_TYPE.QUADROTOR:
        case MAV_TYPE.COAXIAL:
        case MAV_TYPE.HELICOPTER:
        case MAV_TYPE.HEXAROTOR:
        case MAV_TYPE.OCTOROTOR:
        case MAV_TYPE.TRICOPTER:
        case MAV_TYPE.DODECAROTOR:
        case MAV_TYPE.DECAROTOR: return 'ArduCopter2'
      }
    }
    return undefined
  }

  override unit(type: string, field: string): { unit: string; multiplier: number } {
    const f = this.formats.get(type.replace(/\[[\d.]+\]$/, '')) as TlogFormat | undefined
    return { unit: f?.from[f.indexOf(field)]?.[0].units ?? '', multiplier: 1 }
  }

  record(line: number): TlogRecord {
    if (!(line >= 0 && line < this.count)) throw new RangeError(`The log has no line ${line}`)
    const start = this.#lines.start(line)
    const at = this.#window.fill(start, Math.min(MOST, this.source.size - start))
    const b = this.#window.bytes
    const time = this.#times[line]!
    const frame = checkFrame(b.slice(at, at + frameLength(b, at, b.length)!), time)!
    return new TlogRecord(line, this.byId.get(this.#lines.type(line)) as TlogFormat, frame, time - this.bootTime!)
  }
  *records(selected?: Selected, from = 0, to = this.count): IterableIterator<TlogRecord> {
    const wanted = selected && wantedTypes(selected.ids)
    for (let i = this.#lines.next(from, to, wanted); i < to; i = this.#lines.next(i + 1, to, wanted)) {
      const r = this.record(i)
      const only = selected?.instance.get(r.format.id)
      if (!only || only.has(r.instance)) yield r
    }
  }
}
