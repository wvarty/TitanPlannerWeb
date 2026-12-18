/**
 * What every kind of log (dataflash .bin and .log, ULog) is read as: numbered messages of named types with named fields,
 * units and instances. TP ExtLibs/Utilities/DFLog.cs and DFLogBuffer.cs.
 * Format letters: ArduPilot libraries/AP_Logger/LogStructure.h.
 */
import { formatDouble, formatG, shortFloat } from '../mission/dotnet.ts'

export type LogValue = number | bigint | string | Int16Array | readonly LogValue[]

interface Letter {
  size: number
  /** undefined for text */
  number?: (v: DataView, at: number) => number
}
const u16 = (v: DataView, at: number) => v.getUint16(at, true)
const i16 = (v: DataView, at: number) => v.getInt16(at, true)
const u32 = (v: DataView, at: number) => v.getUint32(at, true)
const i32 = (v: DataView, at: number) => v.getInt32(at, true)
/** IEEE 754 binary16 */
export function halfFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 0x1f
  const m = h & 0x3ff
  return sign * (e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15))
}
export const LETTERS: Readonly<Record<string, Letter>> = {
  a: { size: 64 },
  b: { size: 1, number: (v, at) => v.getInt8(at) },
  B: { size: 1, number: (v, at) => v.getUint8(at) },
  M: { size: 1, number: (v, at) => v.getUint8(at) },
  h: { size: 2, number: i16 },
  H: { size: 2, number: u16 },
  i: { size: 4, number: i32 },
  I: { size: 4, number: u32 },
  f: { size: 4, number: (v, at) => v.getFloat32(at, true) },
  d: { size: 8, number: (v, at) => v.getFloat64(at, true) },
  g: { size: 2, number: (v, at) => halfFloat(u16(v, at)) },
  q: { size: 8, number: (v, at) => i32(v, at + 4) * 0x1_0000_0000 + u32(v, at) },
  Q: { size: 8, number: (v, at) => u32(v, at + 4) * 0x1_0000_0000 + u32(v, at) },
  c: { size: 2, number: (v, at) => i16(v, at) / 100 },
  C: { size: 2, number: (v, at) => u16(v, at) / 100 },
  e: { size: 4, number: (v, at) => i32(v, at) / 100 },
  E: { size: 4, number: (v, at) => u32(v, at) / 100 },
  L: { size: 4, number: (v, at) => i32(v, at) / 1e7 },
  n: { size: 4 },
  N: { size: 16 },
  Z: { size: 64 },
}
/** What the reader has scaled already: a multiplier in FMTU says the same again. */
const SCALED = new Set(['c', 'C', 'e', 'E', 'L'])

export class LogFormat {
  readonly id: number
  readonly name: string
  readonly length: number
  /** a letter for each field */
  readonly letters: string
  readonly fields: readonly string[]
  /** where each field is in a message, its header of 3 bytes included; -1 where the message is too short for it */
  readonly offsets: readonly number[]
  /** the field with the instance, or -1 */
  instanceField = -1
  /** which field has the time, and how many of it make a millisecond */
  readonly timeField: number
  readonly timeScale: number
  readonly #index: ReadonlyMap<string, number>

  constructor(id: number, name: string, length: number, letters: string, fields: readonly string[]) {
    this.id = id
    this.name = name
    this.length = length
    this.letters = letters
    this.fields = fields
    this.#index = new Map(fields.map((f, i) => [f, i]))
    let at = 3
    this.offsets = fields.map((_, i) => {
      const size = LETTERS[letters[i] ?? '']?.size ?? 0
      const from = at
      at += size
      return size > 0 && at <= length ? from : -1
    })
    // before TimeUS, a GPS message's TimeMS was the time of the week and its T the time since the start
    const of = (n: string) => this.#index.get(n) ?? -1
    const week = of('TimeMS') >= 0 && of('T') >= 0 && of('Week') >= 0
    const [us, ms, t] = [of('TimeUS'), of('TimeMS'), of('T')]
    if (us >= 0) [this.timeField, this.timeScale] = [us, 1000]
    else if (ms >= 0 && !week) [this.timeField, this.timeScale] = [ms, 1]
    else [this.timeField, this.timeScale] = [t, 1]
  }
  /** -1 when there is none by that name */
  indexOf(field: string): number {
    return this.#index.get(field) ?? -1
  }
}

/** A number as TP writes it in a text log. */
export function numberText(x: number, letter: string): string {
  if (Number.isInteger(x) && Math.abs(x) < 1e7) return Object.is(x, -0) ? '0' : String(x)
  return letter === 'f' || letter === 'g' ? formatG(shortFloat(x), 9) : formatDouble(x)
}
export function valueText(v: LogValue, letter = 'd'): string {
  if (typeof v === 'string') return v
  if (typeof v === 'number') return numberText(v, letter)
  if (typeof v === 'bigint') return String(v)
  return `[${Array.from(v as readonly LogValue[], (x) => valueText(x, letter)).join(' ')}]`
}

export abstract class LogRecord {
  /** its place in the log, from 0 */
  abstract readonly line: number
  abstract readonly format: LogFormat
  get type(): string {
    return this.format.name
  }
  abstract at(index: number): LogValue | undefined
  /** NaN where it isn't a number */
  numberAt(index: number): number {
    const v = this.at(index)
    if (typeof v === 'string') return v.trim() === '' ? NaN : Number(v)
    return typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : NaN
  }
  textAt(index: number): string {
    const v = this.at(index)
    return v === undefined ? '' : valueText(v, this.format.letters[index])
  }
  /** A text's bytes as they are, for the types that keep files in it. */
  bytesAt(index: number): Uint8Array {
    return new TextEncoder().encode(this.textAt(index))
  }
  value(field: string): LogValue | undefined {
    const i = this.format.indexOf(field)
    return i < 0 ? undefined : this.at(i)
  }
  number(field: string): number {
    const i = this.format.indexOf(field)
    return i < 0 ? NaN : this.numberAt(i)
  }
  text(field: string): string | undefined {
    const i = this.format.indexOf(field)
    return i < 0 ? undefined : this.textAt(i)
  }
  has(field: string): boolean {
    return this.format.indexOf(field) >= 0
  }
  /** every field as text */
  texts(): string[] {
    return this.format.fields.map((_, i) => this.textAt(i))
  }
  /** ms since the vehicle started; NaN for a message without a time */
  get timeMs(): number {
    const { timeField, timeScale } = this.format
    return timeField < 0 ? NaN : this.numberAt(timeField) / timeScale
  }
  /** "" when its type has none */
  get instance(): string {
    const i = this.format.instanceField
    return i < 0 ? '' : this.textAt(i).trim()
  }
}

/** One type, and one instance of it or all of them. */
export interface Selected {
  ids: ReadonlySet<number>
  /** for each type id, the instances wanted; a type that isn't here gives all */
  instance: ReadonlyMap<number, ReadonlySet<string>>
}

export interface OpenOptions {
  signal?: AbortSignal | undefined
  /** how much of the file is read, 0 to 1 */
  onProgress?: ((done: number) => void) | undefined
  /** lets something else run */
  pause?: () => Promise<void>
}
/** Runs a reader that yields how far it is. */
export async function drive<T>(steps: Generator<number, T>, o: OpenOptions): Promise<T> {
  const pause = o.pause ?? (() => new Promise<void>((r) => void setTimeout(r, 0)))
  for (;;) {
    o.signal?.throwIfAborted()
    const s = steps.next()
    if (s.done) return s.value
    o.onProgress?.(s.value)
    await pause()
  }
}
export function drain<T>(steps: Generator<number, T>): T {
  for (;;) {
    const s = steps.next()
    if (s.done) return s.value
  }
}

const GPS_EPOCH = Date.UTC(1980, 0, 6)
/** How far UTC was behind GPS time. IERS Bulletin C; there has been none since 2017. TP takes today's for any log. */
const LEAPS: readonly [from: number, seconds: number][] = [
  [Date.UTC(2017, 0, 1), 18], [Date.UTC(2015, 6, 1), 17], [Date.UTC(2012, 6, 1), 16], [Date.UTC(2009, 0, 1), 15],
  [Date.UTC(2006, 0, 1), 14], [Date.UTC(1999, 0, 1), 13], [Date.UTC(1997, 6, 1), 12], [Date.UTC(1996, 0, 1), 11],
]
/** ms since 1970 of a GPS week and time of the week. TP DFLog.gpsTimeToTime. */
export function gpsTimeToEpoch(week: number, weekMs: number): number {
  const gps = GPS_EPOCH + week * 7 * 86_400_000 + weekMs
  return gps - (LEAPS.find(([from, s]) => gps - s * 1000 >= from)?.[1] ?? 0) * 1000
}

export abstract class DataLog {
  abstract readonly kind: 'bin' | 'log' | 'ulog' | 'tlog'
  /** how many messages it has */
  count = 0
  /** by type name, in the order they were defined */
  readonly formats = new Map<string, LogFormat>()
  /** how many of each type there are; a type that is only defined is not here */
  readonly counts = new Map<string, number>()
  readonly units = new Map<string, string>()
  readonly multipliers = new Map<string, number>()
  /** the instances of a type, in the order they come */
  readonly instances = new Map<string, string[]>()
  /** TP's firmware names, for the names of modes: 'ArduCopter2', 'ArduPlane', ... */
  firmware: 'ArduCopter2' | 'ArduPlane' | 'ArduRover' | 'ArduTracker' | undefined
  /** When the vehicle started, in ms since 1970, by its GPS; undefined when it never had a fix. */
  bootTime: number | undefined
  /** bytes that were no message */
  skipped = 0
  protected readonly unitIds = new Map<number, { units: string; mults: string }>()

  abstract record(line: number): LogRecord
  /** In the order of the log. `to` is not included. */
  abstract records(selected?: Selected, from?: number, to?: number): IterableIterator<LogRecord>
  /** by the number the log has for the type; a name can have more than one */
  protected readonly byId = new Map<number, LogFormat>()

  protected define(f: LogFormat): void {
    this.byId.set(f.id, f)
    this.formats.set(f.name, f)
  }
  protected typeIds(name: string): number[] {
    return [...this.byId.values()].flatMap((f) => (f.name === name ? [f.id] : []))
  }
  /** "TYPE[1]" means something for it */
  hasInstances(type: string): boolean {
    return (this.formats.get(type)?.instanceField ?? -1) >= 0
  }

  /** Calls back with every number of a field: what a graph is made of. */
  numbers(selected: Selected, field: string, cb: (line: number, timeMs: number, value: number) => void, from = 0, to = this.count): void {
    for (const r of this.records(selected, from, to)) cb(r.line, r.timeMs, r.number(field))
  }

  /**
   * "GPS", "GPS[1]", or "GPS2": the type by that name, or the second instance where instances have one type. An index on a
   * type without instances is TP's way of naming "GPS2" too. undefined when the log has none. TP GetEnumeratorType.
   */
  select(...names: string[]): Selected | undefined {
    const ids = new Set<number>()
    const instance = new Map<number, Set<string>>()
    const add = (name: string, only?: string) => {
      const found = this.typeIds(name)
      for (const id of found) {
        // asked for whole as well, it stays whole
        if (only === undefined) instance.delete(id)
        else if (!ids.has(id) || instance.has(id)) instance.set(id, (instance.get(id) ?? new Set()).add(only))
        ids.add(id)
      }
      return found.length > 0
    }
    for (const name of names) {
      const m = /^(.+?)\[([\d.]+)\]$/.exec(name)
      if (m) {
        const [, type, n] = m as unknown as [string, string, string]
        if (this.hasInstances(type)) add(type, n)
        else add(n === '0' ? type : `${type}${Number(n) + 1}`)
        continue
      }
      if (add(name)) continue
      const last = /^(.*[^\d])([1-9])$/.exec(name)
      if (last && this.hasInstances(last[1]!)) add(last[1]!, String(Number(last[2]) - 1))
    }
    return ids.size > 0 ? { ids, instance } : undefined
  }
  of(...names: string[]): IterableIterator<LogRecord> {
    const s = this.select(...names)
    return s ? this.records(s) : [][Symbol.iterator]()
  }

  /** A field's unit and what its values are to be multiplied with. TP GetUnit. */
  unit(type: string, field: string): { unit: string; multiplier: number } {
    const format = this.formats.get(type.replace(/\[[\d.]+\]$/, ''))
    const i = format?.indexOf(field) ?? -1
    const ids = format && this.unitIds.get(format.id)
    if (i < 0 || !ids) return { unit: '', multiplier: 1 }
    const m = this.multipliers.get(ids.mults[i] ?? '')
    return {
      unit: this.units.get(ids.units[i] ?? '') ?? '',
      multiplier: !m || SCALED.has(format!.letters[i] ?? '') ? 1 : m,
    }
  }

  /** UNIT, MULT and FMTU, then what else has to be known before anything is shown. */
  protected readHeader(): void {
    for (const r of this.of('FMTU')) {
      const id = r.number('FmtType')
      const units = r.text('UnitIds') ?? ''
      this.unitIds.set(id, { units, mults: r.text('MultIds') ?? '' })
      const format = this.byId.get(id)
      if (format) format.instanceField = units.indexOf('#') < format.fields.length ? units.indexOf('#') : -1
    }
    for (const r of this.of('UNIT')) this.units.set(String.fromCharCode(r.number('Id') & 0xff), r.text('Label')?.trim() ?? '')
    for (const r of this.of('MULT')) this.multipliers.set(String.fromCharCode(r.number('Id') & 0xff), r.number('Mult'))
    for (const f of this.formats.values()) {
      if (f.instanceField < 0 || !this.counts.get(f.name)) continue
      const seen: string[] = []
      let n = 0
      for (const r of this.of(f.name)) {
        if (!seen.includes(r.instance)) seen.push(r.instance)
        if (++n > 2000) break
      }
      this.instances.set(f.name, seen)
    }
    this.firmware = this.#findFirmware()
    this.bootTime = this.#findBootTime()
  }

  #findFirmware(): DataLog['firmware'] {
    let n = 0
    for (const r of this.of('MSG')) {
      const m = r.text('Message')?.toLowerCase() ?? ''
      if (m.includes('copter') || m.includes('heli')) return 'ArduCopter2'
      if (m.includes('plane')) return 'ArduPlane'
      if (m.includes('rover') || m.includes('boat')) return 'ArduRover'
      if (m.includes('tracker')) return 'ArduTracker'
      if (++n > 200) break
    }
    n = 0
    for (const r of this.of('PARM')) {
      switch (r.text('Name')) {
        case 'H_SWASH_TYPE':
        case 'ATC_RAT_RLL_P':
        case 'RATE_RLL_P': return 'ArduCopter2'
        case 'RLL2SRV_TCONST':
        case 'PTCH2SRV_TCONST':
        case 'PTCH_RATE_P':
        case 'PTCH2SRV_P': return 'ArduPlane'
        case 'SKID_STEER_OUT':
        case 'CRUISE_THROTTLE': return 'ArduRover'
        case 'AHRS_ORIG_YAW':
        case 'YAW2SRV_P': return 'ArduTracker'
      }
      if (++n > 10_000) break
    }
    return undefined
  }

  /** The first fix with a time that can be one. TP DFLog.GetTimeGPS; TP also takes week 0, which dates a log in 1980. */
  #findBootTime(): number | undefined {
    let n = 0
    for (const r of this.of('GPS', 'GPS2', 'GPSB')) {
      if (++n > 100_000) break
      const status = r.number('Status')
      const week = r.has('Week') ? r.number('Week') : r.number('GWk')
      const ms = r.has('GMS') ? r.number('GMS') : r.number('TimeMS')
      if (status < 3 || !(week > 0 && week <= 5000) || !(ms >= 0 && ms <= 604_800_000)) continue
      const start = gpsTimeToEpoch(week, ms) - r.timeMs
      if (Number.isFinite(start)) return start
    }
    return undefined
  }

  /** ms since 1970, or since the vehicle started when the log doesn't know when that was */
  epoch(timeMs: number): number {
    return (this.bootTime ?? 0) + timeMs
  }
}
