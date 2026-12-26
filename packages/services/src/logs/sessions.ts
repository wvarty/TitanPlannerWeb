/** The logs that are open, and what has been read of them. */
import type { LogSeries, LogSeriesItem, OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import type { Progress } from '@tgcs/core/api/link.ts'
import { expressionSeries, parseExpression } from '@tgcs/core/logs/expression.ts'
import { drive } from '@tgcs/core/logs/format.ts'
import {
  decimate, fieldSeries, linesOf, logRow, logTypes, openLog, parseModifier, stats, vehicleOf, type DataLog, type LogRow, type Series,
} from '@tgcs/core/logs/index.ts'
import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import { FileSource } from './source.ts'

type Ctx = { signal: AbortSignal; progress: (p: Progress) => void }
/** of lines read for graphs, over all open logs */
const CACHE_BYTES = 400 * 1024 * 1024
const pause = () => new Promise<void>((r) => void setImmediate(r))

interface Open {
  info: OpenLogInfo
  log: DataLog
  source: FileSource
  series: Map<string, { series: Series; unit: string }>
  lines: Map<string, Uint32Array | undefined>
}

export class LogSessions {
  readonly #open = new Map<string, Open>()

  async open(path: string, ctx: Ctx): Promise<OpenLogInfo> {
    const file = resolve(path)
    const name = basename(file)
    const source = await FileSource.open(file)
    try {
      const log = await openLog(source, name, { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: d * 100, text: `Reading ${name}` }) })
      if (log.count === 0) throw new Error(`${name} has no log messages`)
      const [start, end] = span(log)
      const info: OpenLogInfo = {
        id: randomUUID(), path: file, name, kind: log.kind, size: source.size, skipped: log.skipped, count: log.count, bootTime: log.bootTime ?? null,
        start, end, ...vehicleOf(log), firmware: log.firmware ?? null, types: logTypes(log),
      }
      this.#open.set(info.id, { info, log, source, series: new Map(), lines: new Map() })
      return info
    } catch (e) {
      await source.close()
      throw e
    }
  }
  async close(id: string): Promise<void> {
    const open = this.#open.get(id)
    this.#open.delete(id)
    await open?.source.close()
  }
  /** Before it is deleted: Windows keeps a file that is open. */
  async closePath(path: string): Promise<void> {
    for (const [id, o] of [...this.#open]) if (o.info.path === resolve(path)) await this.close(id)
  }
  async closeAll(): Promise<void> {
    await Promise.all([...this.#open.keys()].map((id) => this.close(id)))
  }
  #get(id: string): Open {
    const o = this.#open.get(id)
    if (!o) throw new Error('The log is not open')
    return o
  }
  log(id: string): DataLog {
    return this.#get(id).log
  }
  info(id: string): OpenLogInfo {
    return this.#get(id).info
  }

  /** A whole line of a graph, kept for the next zoom. */
  async series(id: string, item: LogSeriesItem, ctx: Ctx): Promise<{ series: Series; unit: string }> {
    const o = this.#get(id)
    const key = JSON.stringify(item)
    const known = o.series.get(key)
    if (known) {
      // the last used is the last to go
      o.series.delete(key)
      o.series.set(key, known)
      return known
    }
    let made: { series: Series; unit: string }
    const run = (g: Generator<number, Series>, text: string) =>
      drive(g, { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: d * 100, text: `Reading ${text}` }) })
    if ('expression' in item) {
      made = { series: await run(expressionSeries(o.log, parseExpression(item.expression)), item.expression), unit: '' }
    } else {
      const modifier = item.modifier?.trim() ? parseModifier(item.modifier) : undefined
      if (item.modifier?.trim() && !modifier) throw new Error(`"${item.modifier}" is not something a value can be changed with: x2, /1000, +5 or "x2 +5"`)
      const type = o.log.formats.get(item.type.replace(/\[.*/, ''))
      if (type && type.indexOf(item.field) < 0) throw new Error(`${type.name} has no ${item.field}`)
      made = { series: await run(fieldSeries(o.log, item.type, item.field, modifier), `${item.type}.${item.field}`), unit: modifier ? '' : o.log.unit(item.type, item.field).unit }
    }
    o.series.set(key, made)
    this.#trim(made.series)
    return made
  }
  #trim(keep: Series): void {
    const size = (s: Series) => s.x.byteLength + s.y.byteLength + s.line.byteLength
    let total = 0
    for (const o of this.#open.values()) for (const s of o.series.values()) total += size(s.series)
    for (const o of this.#open.values()) {
      for (const [key, s] of o.series) {
        if (total <= CACHE_BYTES) return
        if (s.series === keep) continue
        o.series.delete(key)
        total -= size(s.series)
      }
    }
  }
  async drawn(p: { id: string; items: LogSeriesItem[]; from?: number | undefined; to?: number | undefined; width: number }, ctx: Ctx): Promise<LogSeries[]> {
    const { info } = this.#get(p.id)
    const from = p.from ?? info.start
    const to = Math.max(p.to ?? info.end, from)
    const out: LogSeries[] = []
    for (const [i, item] of p.items.entries()) {
      try {
        const step: Ctx = { signal: ctx.signal, progress: (g) => ctx.progress({ ...g, percent: ((i + g.percent / 100) / p.items.length) * 100 }) }
        const { series, unit } = await this.series(p.id, item, step)
        out.push({ ...decimate(series, from, to, p.width), unit, stats: stats(series, from, to) })
      } catch (e) {
        ctx.signal.throwIfAborted()
        const none = new Float64Array(0)
        out.push({ x: none, y: none, unit: '', stats: stats({ x: none, y: none }), error: e instanceof Error ? e.message : String(e) })
      }
    }
    return out
  }

  /** The lines of the types; undefined for all of the log. */
  #lines(id: string, types: readonly string[]): Uint32Array | undefined {
    const o = this.#get(id)
    const key = [...types].sort().join()
    if (key === '') return undefined
    const known = o.lines.get(key)
    if (known) return known
    const lines = linesOf(o.log, types)
    // a filter or two back is enough
    if (o.lines.size > 4) o.lines.delete(o.lines.keys().next().value!)
    o.lines.set(key, lines)
    return lines
  }
  rows(p: { id: string; types: string[]; from: number; count: number }): { total: number; rows: LogRow[]; fields: Record<string, string[]> } {
    const { log } = this.#get(p.id)
    const lines = this.#lines(p.id, p.types)
    const total = lines ? lines.length : log.count
    const rows: LogRow[] = []
    const fields: Record<string, string[]> = {}
    for (let i = p.from; i < Math.min(total, p.from + p.count); i++) {
      const r = log.record(lines ? lines[i]! : i)
      rows.push(logRow(log, r))
      fields[r.type] ??= [...r.format.fields]
    }
    return { total, rows, fields }
  }
  rowAt(p: { id: string; types: string[]; timeMs: number }): number {
    const { log } = this.#get(p.id)
    const lines = this.#lines(p.id, p.types)
    const n = lines ? lines.length : log.count
    // times go up, but for messages without one: those are stepped over
    let lo = 0
    let hi = n
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      let at = mid
      let t = NaN
      while (at < hi && Number.isNaN((t = log.record(lines ? lines[at]! : at).timeMs))) at++
      if (Number.isNaN(t) || t >= p.timeMs) hi = mid
      else lo = at + 1
    }
    return Math.min(lo, Math.max(0, n - 1))
  }
}

/** When the first and last messages with a time were. FMT and the like at the start have none, and an old GPS's is another clock. */
function span(log: DataLog): [number, number] {
  let [start, end] = [NaN, NaN]
  for (let i = 0; i < Math.min(log.count, 100_000) && Number.isNaN(start); i++) {
    const t = log.record(i).timeMs
    if (t > 0 || (t === 0 && log.kind === 'tlog')) start = t
  }
  for (let i = log.count - 1; i >= 0 && i > log.count - 100_000 && Number.isNaN(end); i--) end = log.record(i).timeMs
  start = Number.isNaN(start) ? 0 : start
  return [start, Number.isNaN(end) ? start : Math.max(start, end)]
}
