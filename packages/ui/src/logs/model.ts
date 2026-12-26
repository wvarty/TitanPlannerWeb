/** What the log browser shows, without the showing: the tree, the lines on the graph and what is kept of them. TP Log/LogBrowse.cs. */
import type { OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import type { MessageDoc } from '@tgcs/core/logs/docs.ts'
import type { LogEvent, LogMode, TrackPoint } from '@tgcs/core/logs/query.ts'
import { plotColors, type PlotBand, type PlotMark } from '../plots/index.ts'

export interface Line {
  /** "IMU[0]", with `field`; else it is an expression */
  type?: string
  field?: string
  /** a bit of the field by its name, with the mask to draw it by */
  bit?: string
  mask?: number
  /** "x2", "/1000 +5" */
  modifier?: string
  expression?: string
  right: boolean
  hidden?: boolean
  /** which of the graph's colors */
  color: number
}
export const baseType = (type: string): string => type.replace(/\[.*/, '')
/** What tells lines apart, and what TP calls them: "IMU[0].GyrX", "ERR.Subsys.GPS". */
export const lineId = (l: Pick<Line, 'type' | 'field' | 'bit' | 'expression'>): string => l.expression ?? `${l.type}.${l.field}${l.bit === undefined ? '' : `.${l.bit}`}`
export const lineLabel = (l: Line): string => lineId(l) + (l.modifier ? ` ${l.modifier}` : '')
export const lineItem = (l: Line): { type: string; field: string; modifier?: string } | { expression: string } => {
  if (l.expression !== undefined) return { expression: l.expression }
  const modifier = l.mask === undefined ? l.modifier : `&${l.mask}`
  return { type: l.type!, field: l.field!, ...(modifier ? { modifier } : {}) }
}

/** With another line, in the first color that is free; one that is there already only changes its axis. */
export function addLine(lines: readonly Line[], line: Omit<Line, 'color'>): Line[] {
  const id = lineId(line)
  if (lines.some((l) => lineId(l) === id)) return lines.map((l) => (lineId(l) === id ? { ...l, ...line } : l))
  const used = new Set(lines.map((l) => l.color))
  let color = 0
  while (used.has(color)) color++
  return [...lines, { ...line, color }]
}

/** The lines as they are kept for the next log, by kind: a telemetry log's fields have other names. */
export const keptLines = (lines: readonly Line[]): string => JSON.stringify(lines.map(({ color: _, ...l }) => l))
/** Those of the kept lines this log has. */
export function restoreLines(kept: string, info: Pick<OpenLogInfo, 'types'>): Line[] {
  let list: unknown
  try {
    list = JSON.parse(kept)
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  let out: Line[] = []
  for (const x of list as Partial<Line>[]) {
    if (typeof x !== 'object' || x === null) continue
    if (typeof x.expression !== 'string') {
      if (typeof x.type !== 'string' || typeof x.field !== 'string') continue
      const t = info.types.find((i) => i.name === baseType(x.type!))
      const instance = /\[(.*)\]/.exec(x.type)?.[1]
      if (!t?.fields.some((f) => f.name === x.field) || (instance !== undefined && !t.instances.includes(instance))) continue
    }
    const { color: _, ...l } = x
    out = addLine(out, { ...l, right: x.right === true })
  }
  return out
}

export interface TreeLine {
  key: string
  level: 0 | 1 | 2 | 3
  kind: 'type' | 'instance' | 'field' | 'bit'
  label: string
  /** quieter, at the right: how many messages, the unit */
  end: string
  type: string
  field?: string
  bit?: string
  mask?: number
  /** text and the like can't be drawn */
  numeric: boolean
  open?: boolean
  about: string
}
/**
 * The messages with their fields, those that are open only. Every word of a search is in the message's name, the field's or
 * its description; what is found is open.
 */
export function treeLines(info: Pick<OpenLogInfo, 'types'>, docs: ReadonlyMap<string, MessageDoc>, open: ReadonlySet<string>, search: string, notes: (type: string, instance: string) => string = () => ''): TreeLine[] {
  const words = search.toLowerCase().split(/[\s.]+/).filter(Boolean)
  const out: TreeLine[] = []
  for (const t of info.types) {
    const doc = docs.get(t.name)
    const about = new Map(doc?.fields.map((f) => [f.name, f]))
    const named = words.length > 0 && words.every((w) => t.name.toLowerCase().includes(w))
    const fields = words.length === 0 || named ? t.fields : t.fields.filter((f) => {
      const text = `${t.name} ${f.name} ${about.get(f.name)?.description ?? ''}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
    const described = words.length > 0 && words.every((w) => `${t.name} ${doc?.description ?? ''}`.toLowerCase().includes(w))
    if (words.length > 0 && fields.length === 0 && !described) continue
    const found = words.length > 0 && !named && fields.length > 0
    const isOpen = (key: string) => open.has(key) !== found
    const top = isOpen(t.name)
    out.push({ key: t.name, level: 0, kind: 'type', label: t.name, end: t.count.toLocaleString(), type: t.name, numeric: false, open: top, about: doc?.description ?? '' })
    if (!top) continue
    const shown = fields.length > 0 ? fields : t.fields
    const list = (type: string, level: 1 | 2) => {
      for (const f of shown) {
        const key = `${type}.${f.name}`
        const d = about.get(f.name)
        const bits = open.has(key)
        out.push({ key, level, kind: 'field', label: f.name, end: f.unit, type, field: f.name, numeric: f.numeric, about: d?.description ?? '', ...(d?.bits ? { open: bits } : {}) })
        if (d?.bits && bits) for (const b of d.bits) {
          out.push({ key: `${key}.${b.name}`, level: (level + 1) as 2 | 3, kind: 'bit', label: b.name, end: '', type, field: f.name, bit: b.name, mask: b.mask, numeric: true, about: b.description })
        }
      }
    }
    if (t.instances.length === 0) list(t.name, 1)
    else for (const i of t.instances) {
      const type = `${t.name}[${i}]`
      const on = isOpen(type)
      out.push({ key: type, level: 1, kind: 'instance', label: i, end: '', type, numeric: false, open: on, about: notes(t.name, i) || doc?.description || '' })
      if (on) list(type, 2)
    }
  }
  return out
}

const REPEAT_MS = 2000
export interface Shown { modes: boolean; events: boolean; errors: boolean; messages: boolean }
/** What happened, on the graph: the modes tinted and named, and a line at each event. `x` makes a time a place on the axis. */
export function overlays(modes: readonly LogMode[], events: readonly LogEvent[], end: number, shown: Shown, x: (ms: number) => number, color: (mode: string) => string): { marks: PlotMark[]; bands: PlotBand[] } {
  const marks: PlotMark[] = []
  const bands: PlotBand[] = []
  if (shown.modes) {
    const flown = modes.filter((m) => Number.isFinite(m.timeMs)).filter((m, i, all) => m.name !== all[i - 1]?.name)
    flown.forEach((m, i) => {
      const c = color(m.name)
      bands.push({ from: x(m.timeMs), to: x(flown[i + 1]?.timeMs ?? end), color: c, label: m.name })
      marks.push({ x: x(m.timeMs), label: m.name, color: c })
    })
  }
  const kinds = { event: [shown.events, '--cy', 1], error: [shown.errors, '--rd', 2], message: [shown.messages, '--t3', 3] } as const
  // ArduPilot says some things ten times a second (AUTO_ARMED): they are marked where they start
  const last = new Map<string, number>()
  for (const e of events) {
    const [on, c, row] = kinds[e.kind]
    const before = last.get(e.label)
    last.set(e.label, e.timeMs)
    if (before !== undefined && e.timeMs - before < REPEAT_MS) continue
    if (on && Number.isFinite(e.timeMs)) marks.push({ x: x(e.timeMs), label: e.label, color: c, row })
  }
  return { marks, bands }
}

/** The point at or nearest to a time; -1 of none. The times go up. */
export function nearestPoint(points: readonly Pick<TrackPoint, 'timeMs'>[], ms: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid]!.timeMs < ms) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && (lo === points.length || ms - points[lo - 1]!.timeMs <= points[lo]!.timeMs - ms)) lo--
  return points.length === 0 ? -1 : lo
}
/** The point nearest to a place. TP compares degrees, which are shorter along a parallel. */
export function nearestPlace(points: readonly TrackPoint[], at: { lat: number; lng: number }): TrackPoint | undefined {
  const narrow = Math.cos((at.lat * Math.PI) / 180)
  let best: TrackPoint | undefined
  let least = Infinity
  for (const p of points) {
    const d = (p.lat - at.lat) ** 2 + ((p.lng - at.lng) * narrow) ** 2
    if (d < least) [best, least] = [p, d]
  }
  return best
}

const two = (n: number) => String(n).padStart(2, '0')
const three = (n: number) => String(Math.floor(n)).padStart(3, '0')
/** "2026-12-17 15:58:01.250", or from the start of the vehicle "0:12:01.250" */
export function rowTime(ms: number, bootTime: number | null): string {
  if (!Number.isFinite(ms)) return ''
  if (bootTime === null) return sinceText(ms / 1000, true)
  const d = new Date(bootTime + ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${three(d.getMilliseconds())}`
}
export function sinceText(seconds: number, exact: boolean): string {
  const ms = Math.round(Math.abs(seconds) * 1000)
  const s = Math.floor(ms / 1000)
  return `${seconds < 0 && ms > 0 ? '-' : ''}${s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}${exact || ms % 1000 ? `.${three(ms % 1000)}` : ''}`
}
export const paramText = (v: number): string => String(Number(Math.fround(v).toPrecision(7)))
export const isDashed = (color: number): boolean => color >= plotColors.length

/** A table's rows when there are more than a page can be tall: the place of the scroll bar is a share of them all. */
export function firstRow(scroll: number, most: number, total: number, seen: number): number {
  const last = Math.max(0, total - seen)
  return most <= 0 ? 0 : Math.max(0, Math.min(last, (scroll / most) * last))
}
