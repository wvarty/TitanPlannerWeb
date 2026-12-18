/** What a graph of a log is made of. TP Log/LogBrowse.cs GraphItem and DataModifer. */
import type { DataLog } from './format.ts'

export interface Modifier { offset: number; scale: number; offsetFirst: boolean; mask?: number }
/** "x2", "/1000 +5", "-90,*0.5", or a mask "&12". undefined when it isn't one. TP DataModifer.ParseCommandString. */
export function parseModifier(text: string): Modifier | undefined {
  const m: Modifier = { offset: 0, scale: 1, offsetFirst: false }
  const trimmed = text.trim()
  const cut = /[ ,]+/.exec(trimmed)
  const parts = (cut ? [trimmed.slice(0, cut.index), trimmed.slice(cut.index + cut[0].length)] : [trimmed]).filter((p) => p !== '')
  if (parts.length === 0) return undefined
  for (const [i, p] of parts.entries()) {
    const s = p.trim()
    // TP also takes "1,000", and lets a division by zero put infinity on the graph
    if (!/^.\s*[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return undefined
    const value = Number(s.slice(1))
    switch (s[0]) {
      case 'x':
      case '*': m.scale = value; break
      case '\\':
      case '/':
        if (value === 0) return undefined
        m.scale = 1 / value
        break
      case '+':
      case '-':
        m.offsetFirst = i === 0
        m.offset = s[0] === '+' ? value : -value
        break
      case '&':
        if (value < 0 || value > 0xffff_ffff) return undefined
        m.mask = Math.trunc(value)
        break
      default: return undefined
    }
  }
  return m
}
export function applyModifier(x: number, m: Modifier): number {
  if (m.mask !== undefined) {
    if (m.mask === 0) return 0
    const lowest = (m.mask & -m.mask) >>> 0
    return ((x & m.mask) >>> 0) / lowest
  }
  return m.offsetFirst ? (x + m.offset) * m.scale : x * m.scale + m.offset
}

/** x in ms since the vehicle started, in the order of the log */
export interface Series { x: Float64Array; y: Float64Array; line: Uint32Array }
export class SeriesBuilder {
  #x = new Float64Array(1024)
  #y = new Float64Array(1024)
  #line = new Uint32Array(1024)
  count = 0
  push(line: number, x: number, y: number): void {
    if (this.count === this.#x.length) {
      const grow = <T extends Float64Array | Uint32Array>(a: T): T => {
        const b = new (a.constructor as new (n: number) => T)(a.length * 2)
        b.set(a)
        return b
      }
      this.#x = grow(this.#x)
      this.#y = grow(this.#y)
      this.#line = grow(this.#line)
    }
    this.#x[this.count] = x
    this.#y[this.count] = y
    this.#line[this.count++] = line
  }
  done(): Series {
    return { x: this.#x.slice(0, this.count), y: this.#y.slice(0, this.count), line: this.#line.slice(0, this.count) }
  }
}

const STEP = 200_000
/** One field of one type, or of one of its instances, scaled to its unit. Yields how far it is. */
export function* fieldSeries(log: DataLog, type: string, field: string, modifier?: Modifier): Generator<number, Series> {
  const selected = log.select(type)
  if (!selected) throw new Error(`The log has no ${type} messages`)
  const name = log.formats.has(type.replace(/\[[\d.]+\]$/, '')) ? type : type.replace(/\d$/, '')
  const { multiplier } = log.unit(name, field)
  const b = new SeriesBuilder()
  let time = 0
  for (let from = 0; from < log.count; from += STEP) {
    log.numbers(selected, field, (line, t, v) => {
      // a message without a time is drawn where the one before was
      time = Number.isNaN(t) ? time : t
      // a mask is for the number as it was logged
      b.push(line, time, modifier?.mask !== undefined ? applyModifier(v, modifier) : modifier ? applyModifier(v * multiplier, modifier) : v * multiplier)
    }, from, Math.min(log.count, from + STEP))
    yield Math.min(1, (from + STEP) / log.count)
  }
  return b.done()
}

/** The first index whose x is at or after `t`. Times can step back a little; a graph doesn't mind. */
export function lowerBound(x: Float64Array, t: number): number {
  let lo = 0
  let hi = x.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (x[mid]! < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * The part from `from` to `to` in at most four points for each of `width` columns: the first, lowest, highest and last, so
 * what is drawn is what all the points would draw. The points just outside are kept for the lines to the edges.
 */
export function decimate(s: Pick<Series, 'x' | 'y'>, from: number, to: number, width: number): { x: Float64Array; y: Float64Array } {
  const a = Math.max(0, lowerBound(s.x, from) - 1)
  let b = lowerBound(s.x, to)
  while (b < s.x.length && s.x[b]! <= to) b++
  b = Math.min(s.x.length, b + 1)
  if (b - a <= width * 4) return { x: s.x.slice(a, b), y: s.y.slice(a, b) }
  const x = new Float64Array(width * 4 + 8)
  const y = new Float64Array(width * 4 + 8)
  let n = 0
  const put = (i: number) => {
    x[n] = s.x[i]!
    y[n++] = s.y[i]!
  }
  const column = (i: number) => Math.min(width - 1, Math.max(0, Math.floor(((s.x[i]! - from) / (to - from)) * width)))
  put(a)
  for (let i = a + 1; i < b - 1;) {
    const c = column(i)
    let [low, high] = [i, i]
    let j = i
    for (; j < b - 1 && column(j) === c; j++) {
      const v = s.y[j]!
      // NaN compares with nothing
      if (v < s.y[low]! || Number.isNaN(s.y[low]!)) low = j
      if (v > s.y[high]! || Number.isNaN(s.y[high]!)) high = j
    }
    const keep = [...new Set([i, Math.min(low, high), Math.max(low, high), j - 1])]
    if (n + keep.length >= x.length) break
    keep.forEach(put)
    i = j
  }
  put(b - 1)
  return { x: x.slice(0, n), y: y.slice(0, n) }
}

export interface SeriesStats { count: number; min: number; max: number; mean: number; stdDev: number; first: number; last: number }
/** Of the values from `from` to `to`. The standard deviation is the sample one, as in TP's SeriesAnalysis.Summarize. */
export function stats(s: Pick<Series, 'x' | 'y'>, from = -Infinity, to = Infinity): SeriesStats {
  const out: SeriesStats = { count: 0, min: NaN, max: NaN, mean: NaN, stdDev: 0, first: NaN, last: NaN }
  let mean = 0
  let squares = 0
  for (let i = 0; i < s.y.length; i++) {
    const v = s.y[i]!
    if (!Number.isFinite(v) || s.x[i]! < from || s.x[i]! > to) continue
    if (out.count++ === 0) out.first = out.min = out.max = v
    out.min = Math.min(out.min, v)
    out.max = Math.max(out.max, v)
    const d = v - mean
    mean += d / out.count
    squares += d * (v - mean)
    out.last = v
  }
  if (out.count > 0) out.mean = mean
  if (out.count > 1) out.stdDev = Math.sqrt(squares / (out.count - 1))
  return out
}
