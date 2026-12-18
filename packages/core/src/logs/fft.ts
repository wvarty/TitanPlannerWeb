/**
 * How much there is of each frequency in a log's fast samples: TP fft.cs, Controls/fftui.cs, Utilities/Spectrogram.cs and
 * Controls/SpectrogramUI.cs. A sine of amplitude 1 gives 1 at its frequency (0 dB).
 */
import type { FftResult, FftSource, SpectrogramResult } from '../api/services-logs.ts'
import type { DataLog, LogRecord } from './format.ts'

/** Samples without a hole, at an even rate. */
export interface Run { time: number; rate: number; axes: Float64Array[] }
export interface Samples { names: string[]; runs: Run[] }

/** Hann's window, scaled so that a sine's amplitude comes out. */
const hann = (n: number): Float64Array => Float64Array.from({ length: n }, (_, i) => (2 / n) * (1 - Math.cos((2 * Math.PI * i) / n)))

/** The magnitudes of the first half of a real signal's transform. `size` is a power of 2. */
export class Fft {
  readonly size: number
  readonly #window: Float64Array
  readonly #cos: Float64Array
  readonly #sin: Float64Array
  readonly #order: Uint32Array
  readonly #re: Float64Array
  readonly #im: Float64Array
  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error('The size of an FFT is a power of 2')
    this.size = size
    this.#window = hann(size)
    this.#cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size))
    this.#sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size))
    this.#order = new Uint32Array(size)
    for (let i = 1; i < size; i++) this.#order[i] = (this.#order[i >> 1]! >> 1) | (i & 1 ? size >> 1 : 0)
    this.#re = new Float64Array(size)
    this.#im = new Float64Array(size)
  }
  magnitudes(x: Float64Array, at: number, out: Float64Array): void {
    const n = this.size, re = this.#re, im = this.#im
    for (let i = 0; i < n; i++) re[this.#order[i]!] = x[at + i]! * this.#window[i]!
    im.fill(0)
    for (let half = 1; half < n; half *= 2) {
      const step = n / (2 * half)
      for (let start = 0; start < n; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const c = this.#cos[k * step]!, s = this.#sin[k * step]!, a = start + k, b = a + half
          const r = re[b]! * c - im[b]! * s, q = re[b]! * s + im[b]! * c
          re[b] = re[a]! - r
          im[b] = im[a]! - q
          re[a]! += r
          im[a]! += q
        }
      }
    }
    for (let i = 0; i < n / 2; i++) out[i] = Math.hypot(re[i]!, im[i]!)
  }
}
/** The smallest is TP's: double.Epsilon. */
export const toDb = (magnitude: number): number => 20 * Math.log10(magnitude + Number.MIN_VALUE)

// ---- what a log has ----

const AXES = { ACC: ['AccX', 'AccY', 'AccZ'], GYR: ['GyrX', 'GyrY', 'GyrZ'] } as const
/** A pause this long isn't the sensor's pace. */
const GAP_MS = 1000
const sampleTime = (r: LogRecord): number => (r.number('SampleUS') > 0 ? r.number('SampleUS') / 1000 : r.timeMs)

/** From the first samples: the pace, without its pauses and what goes back in time. */
function paceOf(log: DataLog, type: string): number {
  let last = NaN, steps = 0, elapsed = 0
  for (const r of log.of(type)) {
    const t = sampleTime(r)
    if (t > last && t - last < GAP_MS) {
      steps++
      elapsed += t - last
    }
    last = t
    if (steps >= 5000) break
  }
  return elapsed > 0 ? Math.round((10_000 * steps) / elapsed) / 10 : 0
}
export function fftSources(log: DataLog): FftSource[] {
  const out: FftSource[] = []
  const batches = new Map<string, FftSource>()
  if (log.counts.has('ISBH') && log.counts.has('ISBD')) {
    for (const r of log.of('ISBH')) {
      const sensor = r.number('type') === 0 ? 'ACC' : 'GYR'
      const instance = r.number('instance')
      const id = `batch:${sensor}:${instance}`
      const s = batches.get(id) ?? { id, name: `${sensor}${instance + 1} batches`, kind: 'batch', sensor, instance, rate: r.number('smp_rate'), samples: 0 }
      s.samples += r.number('smp_cnt')
      batches.set(id, s)
    }
  }
  out.push(...[...batches.values()].sort((a, b) => (a.id < b.id ? -1 : 1)))
  const add = (kind: 'raw' | 'imu', type: string, sensor: 'ACC' | 'GYR', instance: number, samples: number) => {
    const rate = paceOf(log, type)
    if (rate > 0) out.push({ id: `${kind}:${sensor}:${type}`, name: kind === 'raw' ? `${sensor}${instance + 1}` : `IMU${instance + 1} ${sensor}`, kind, sensor, instance, rate, samples })
  }
  const each = (base: string, cb: (type: string, instance: number, samples: number) => void) => {
    const types = [...log.counts.keys()].filter((t) => t === base || (t.startsWith(base) && /^\d$/.test(t.slice(base.length)))).sort()
    for (const type of types) {
      const count = log.counts.get(type)!
      const all = log.instances.get(type) ?? []
      if (log.hasInstances(type) && all.length > 0) for (const i of all) cb(`${type}[${i}]`, Number(i), Math.round(count / all.length))
      else cb(type, type === base ? 0 : Number(type.slice(base.length)) - 1, count)
    }
  }
  for (const sensor of ['ACC', 'GYR'] as const) each(sensor, (type, i, n) => add('raw', type, sensor, i, n))
  each('IMU', (type, i, n) => {
    add('imu', type, 'ACC', i, n)
    add('imu', type, 'GYR', i, n)
  })
  return out
}

/** The samples of a source from `from` to `to` (ms). Yields how far it is, from 0 to 1. */
export function* samplesOf(log: DataLog, id: string, from = -Infinity, to = Infinity): Generator<number, Samples> {
  const [kind, sensor, type] = id.split(':') as [string, 'ACC' | 'GYR', string]
  const names = [...AXES[sensor]]
  const runs: Run[] = []
  let seen = 0
  if (kind === 'batch') {
    let batch: { n: number; mul: number; count: number; got: number; run: Run } | undefined
    for (const r of log.of('ISBH', 'ISBD')) {
      if (++seen % 2000 === 0) yield r.line / log.count
      if (r.type === 'ISBH') {
        batch = undefined
        if ((r.number('type') === 0 ? 'ACC' : 'GYR') !== sensor || r.number('instance') !== Number(type)) continue
        const time = sampleTime(r), count = r.number('smp_cnt'), rate = r.number('smp_rate')
        if (time < from || time > to || !(count > 0) || !(rate > 0)) continue
        batch = { n: r.number('N'), mul: r.number('mul') || 1, count, got: 0, run: { time, rate, axes: names.map(() => new Float64Array(count)) } }
      } else if (batch && r.number('N') === batch.n) {
        const parts = ['x', 'y', 'z'].map((f) => r.value(f)) as unknown as Int16Array[]
        const size = parts[0]?.length ?? 0
        // a part that was lost takes its batch with it
        if (r.number('seqno') * size !== batch.got) {
          batch = undefined
          continue
        }
        for (const [a, p] of parts.entries()) for (let i = 0; i < size && batch.got + i < batch.count; i++) batch.run.axes[a]![batch.got + i] = p[i]! / batch.mul
        batch.got += size
        if (batch.got < batch.count) continue
        runs.push(batch.run)
        batch = undefined
      }
    }
    return { names, runs }
  }
  let times: number[] = [], values: number[][] = [[], [], []], steps = 0, elapsed = 0
  const rows: { time: number; values: number[][] }[] = []
  const end = () => {
    if (times.length > 1) rows.push({ time: times[0]!, values })
    times = []
    values = [[], [], []]
  }
  for (const r of log.of(type)) {
    if (++seen % 20_000 === 0) yield r.line / log.count
    const t = sampleTime(r)
    if (t < from || t > to) continue
    const step = t - (times.at(-1) ?? t)
    if (step < 0 || step >= GAP_MS) end()
    else if (step > 0) {
      steps++
      elapsed += step
    }
    times.push(t)
    for (const [a, f] of names.entries()) values[a]!.push(r.number(f))
  }
  end()
  const rate = elapsed > 0 ? Math.round((10_000 * steps) / elapsed) / 10 : 0
  return { names, runs: rate > 0 ? rows.map((x) => ({ time: x.time, rate, axes: x.values.map((v) => Float64Array.from(v)) })) : [] }
}
/** The first channel of a 16-bit PCM recording. */
export function wavSamples(bytes: Uint8Array): Samples {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 12 || word(0) !== 'RIFF' || word(8) !== 'WAVE') throw new Error("It isn't a WAV file")
  let channels = 1, rate = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = v.getUint32(at + 4, true), body = at + 8
    if (word(at) === 'fmt ' && body + 16 <= bytes.length) {
      const format = v.getUint16(body, true)
      channels = Math.max(1, v.getUint16(body + 2, true))
      rate = v.getUint32(body + 4, true)
      // 1 for plain samples, 0xFFFE for those described further on
      if (v.getUint16(body + 14, true) !== 16 || (format !== 1 && format !== 0xfffe)) throw new Error('Only 16-bit recordings can be read')
    } else if (word(at) === 'data') {
      const n = Math.floor(Math.min(size, bytes.length - body) / (2 * channels))
      return { names: ['Sound'], runs: rate > 0 ? [{ time: 0, rate, axes: [Float64Array.from({ length: n }, (_, i) => v.getInt16(body + 2 * channels * i, true))] }] : [] }
    }
    at = body + size + (size % 2)
  }
  return { names: ['Sound'], runs: [] }
}

// ---- spectrum and spectrogram ----

/** No larger than the longest run, so short batches still give one. */
function usable(s: Samples, size: number): number {
  const longest = Math.max(0, ...s.runs.map((r) => r.axes[0]!.length))
  while (size > longest) size /= 2
  if (size < 16) throw new Error('There are too few samples for a spectrum')
  return size
}
const meanRate = (s: Samples): number => s.runs.reduce((n, r) => n + r.rate, 0) / s.runs.length
const frequencies = (rate: number, size: number): Float64Array => Float64Array.from({ length: size / 2 }, (_, i) => (i * rate) / size)

/** The mean of as many parts as there are. */
export function* spectrum(s: Samples, wanted: number): Generator<number, FftResult> {
  const size = usable(s, wanted)
  const fft = new Fft(size)
  const sums = s.names.map(() => new Float64Array(size / 2))
  const one = new Float64Array(size / 2)
  let windows = 0
  for (const [n, run] of s.runs.entries()) {
    for (let at = 0; at + size <= run.axes[0]!.length; at += size) {
      for (const [a, x] of run.axes.entries()) {
        fft.magnitudes(x, at, one)
        for (let i = 0; i < one.length; i++) sums[a]![i]! += one[i]!
      }
      if (++windows % 16 === 0) yield n / s.runs.length
    }
  }
  const rate = meanRate(s)
  return {
    freq: frequencies(rate, size), rate, size, windows,
    axes: s.names.map((name, a) => {
      const magnitude = sums[a]!.map((x) => x / windows)
      return { name, magnitude, db: magnitude.map(toDb) }
    }),
  }
}
const MOST_COLUMNS = 2000
/** Columns that overlap by three quarters as TP's, except batches and where there would be more than can be seen. */
export function* spectrogram(s: Samples, axis: number, wanted: number): Generator<number, SpectrogramResult> {
  const size = usable(s, wanted)
  const fft = new Fft(size)
  const starts = (step: number) => s.runs.reduce((n, r) => n + Math.max(0, Math.floor((r.axes[0]!.length - size) / step) + 1), 0)
  const step = starts(size) > MOST_COLUMNS / 4 ? size : size / 4
  const every = Math.ceil(starts(step) / MOST_COLUMNS)
  const times: number[] = []
  const rows: Float32Array[] = []
  const one = new Float64Array(size / 2)
  let n = 0
  for (const [k, run] of s.runs.entries()) {
    const x = run.axes[axis]
    if (!x) throw new Error('The source has no such axis')
    for (let at = 0; at + size <= x.length; at += step) {
      if (n++ % every !== 0) continue
      fft.magnitudes(x, at, one)
      times.push(run.time + ((at + size / 2) * 1000) / run.rate)
      rows.push(Float32Array.from(one, toDb))
      if (rows.length % 32 === 0) yield k / s.runs.length
    }
  }
  const db = new Float32Array(rows.length * (size / 2))
  for (const [i, r] of rows.entries()) db.set(r, i * (size / 2))
  const rate = meanRate(s)
  return { times: Float64Array.from(times), freq: frequencies(rate, size), db, rate }
}
/** TP's spectrogram colors, red (most) to blue: 0 to 255 each. */
export function spectrogramColor(db: number, min = -80, max = -20): [number, number, number] {
  const scale = Math.max(0, Math.min(255, ((db - min) / (max - min)) * 255))
  const h = (255 - (Number.isNaN(scale) ? 0 : scale)) / 255
  const channel = (t: number) => {
    const x = ((t % 1) + 1) % 1
    const v = x < 1 / 6 ? 0.25 + 3 * x : x < 0.5 ? 0.75 : x < 2 / 3 ? 0.25 + 3 * (2 / 3 - x) : 0.25
    return Math.round(v * 255)
  }
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)]
}
