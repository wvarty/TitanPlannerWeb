/** What a log says, as a screen asks for it. The same for dataflash and telemetry logs. TP Log/LogBrowse.cs. */
import { addressOf, busOf, typeOf } from '../setup/device-id.ts'
import type { DataLog, LogRecord, Selected } from './format.ts'
import { errorName, eventName, modeOf, modeName, subsystemName } from './names.ts'

export interface LogFieldInfo { name: string; unit: string; multiplier: number; numeric: boolean }
export interface LogTypeInfo { name: string; count: number; instances: string[]; fields: LogFieldInfo[] }
const PLAIN_TEXT = new Set(['n', 'N', 'Z', 'a'])

/** Every type the log has messages of, by name. */
export const logTypes = (log: DataLog): LogTypeInfo[] =>
  [...log.formats.values()].flatMap((f) => {
    const count = log.counts.get(f.name) ?? 0
    if (count === 0) return []
    return [{
      name: f.name, count, instances: log.instances.get(f.name) ?? [],
      fields: f.fields.map((name, i) => ({ name, ...log.unit(f.name, name), numeric: !PLAIN_TEXT.has(f.letters[i] ?? 'Z') })),
    }]
  }).sort((a, b) => (a.name < b.name ? -1 : 1))

/** "ArduCopter V4.6.0 (1234abcd)" and what else the log says about what wrote it. TP looks for five vehicles and shows none when a log names two. */
export function vehicleOf(log: DataLog): { version: string; vehicle: string; frame: string } {
  const out = { version: '', vehicle: '', frame: '' }
  let n = 0
  for (const r of log.kind === 'tlog' ? log.of('STATUSTEXT') : log.of('MSG')) {
    const m = (r.text('Message') ?? r.text('text') ?? '').trim()
    if (!out.version && /\b(AntennaTracker|ArduCopter|ArduPlane|ArduRover|ArduSub|Blimp|Rover|APM:Copter) V\d/.test(m)) {
      out.version = m
      out.vehicle = m.split(' ')[0]!
    } else if (!out.frame && /^frame: */i.test(m)) out.frame = m.replace(/^frame: */i, '')
    if (++n > 2000 || (out.version && out.frame)) break
  }
  return out
}

export interface LogMode { line: number; timeMs: number; mode: number; name: string }
/** Every change of mode. */
export function logModes(log: DataLog): LogMode[] {
  const out: LogMode[] = []
  if (log.kind === 'tlog') {
    let last: number | undefined
    const id = flyer(log)
    for (const r of log.of(`HEARTBEAT[${id}]`)) {
      const mode = r.number('custom_mode')
      if (mode === last) continue
      last = mode
      out.push({ line: r.line, timeMs: r.timeMs, mode, name: modeName(log.firmware, mode) ?? String(mode) })
    }
    return out
  }
  for (const r of log.of('MODE')) {
    const { mode, name } = modeOf(log, r)
    out.push({ line: r.line, timeMs: r.timeMs, mode: mode ?? -1, name })
  }
  return out
}
/** The vehicle of a telemetry log: the first heartbeat of an autopilot. */
export function flyer(log: DataLog): string {
  for (const r of log.of('HEARTBEAT')) if (r.number('autopilot') !== 8 && r.number('type') !== 6) return r.instance
  return log.instances.get('HEARTBEAT')?.[0] ?? '1.1'
}

/** `name`: what TP puts on the graph, "EV: ARMED" or "Err: GPS-2". `text`: the same in words. */
export interface LogEvent { line: number; timeMs: number; kind: 'event' | 'error' | 'message'; label: string; text: string; armed?: boolean }
export function logEvents(log: DataLog): LogEvent[] {
  const out: LogEvent[] = []
  if (log.kind === 'tlog') {
    const id = flyer(log)
    let armed: boolean | undefined
    for (const r of log.of(`HEARTBEAT[${id}]`, 'STATUSTEXT')) {
      if (r.type === 'STATUSTEXT') {
        const text = r.text('text') ?? ''
        out.push({ line: r.line, timeMs: r.timeMs, kind: r.number('severity') <= 3 ? 'error' : 'message', label: text, text })
        continue
      }
      const now = (r.number('base_mode') & 128) !== 0
      if (now !== armed && (armed !== undefined || now)) {
        const name = now ? 'ARMED' : 'DISARMED'
        out.push({ line: r.line, timeMs: r.timeMs, kind: 'event', label: `EV: ${name}`, text: name, armed: now })
      }
      armed = now
    }
    return out
  }
  for (const r of log.of('EV', 'ERR', 'MSG')) {
    const at = { line: r.line, timeMs: r.timeMs }
    if (r.type === 'EV') {
      const id = r.number('Id')
      const name = eventName(id)
      out.push({ ...at, kind: 'event', label: `EV: ${name}`, text: name, ...(id === 10 || id === 11 ? { armed: id === 10 } : {}) })
    } else if (r.type === 'ERR') {
      const [subsystem, code] = [r.number('Subsys'), r.number('ECode')]
      out.push({ ...at, kind: 'error', label: `Err: ${subsystemName(subsystem)}-${code}`, text: `${subsystemName(subsystem)}: ${errorName(log, subsystem, code)}` })
    } else {
      const text = r.text('Message')?.trim() ?? ''
      out.push({ ...at, kind: 'message', label: text, text })
    }
  }
  return out
}

/** `value` is the last the log has; `changes` every one that differed from the one before. */
export interface LogParam { name: string; value: number; default?: number; changes: { line: number; timeMs: number; value: number }[] }
export function logParams(log: DataLog): LogParam[] {
  const out = new Map<string, LogParam>()
  const id = log.kind === 'tlog' ? flyer(log) : ''
  const from = log.kind === 'tlog' ? log.of(`PARAM_VALUE[${id}]`) : log.of('PARM')
  for (const r of from) {
    const name = (r.text('Name') ?? r.text('param_id') ?? '').trim()
    const value = r.has('Value') ? r.number('Value') : r.number('param_value')
    if (name === '' || Number.isNaN(value)) continue
    const p = out.get(name)
    const usual = r.number('Default')
    if (!p) out.set(name, { name, value, ...(Number.isNaN(usual) ? {} : { default: usual }), changes: [{ line: r.line, timeMs: r.timeMs, value }] })
    else {
      if (!Number.isNaN(usual)) p.default = usual
      if (p.value !== value) p.changes.push({ line: r.line, timeMs: r.timeMs, value })
      p.value = value
    }
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
}
export const paramValues = (log: DataLog): Map<string, number> => new Map(logParams(log).map((p) => [p.name, p.value]))

export interface TrackPoint { line: number; timeMs: number; lat: number; lng: number; alt: number }
/** Positions from one kind of message, for the map. */
export interface LogTrack { source: string; points: TrackPoint[] }
export const validPosition = (lat: number, lng: number): boolean => Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (Math.abs(lat) > 1e-7 || Math.abs(lng) > 1e-7)

/** The positions of one message, for any type that has them; undefined without a fix. */
export function positionOf(r: LogRecord): TrackPoint | undefined {
  const at = { line: r.line, timeMs: r.timeMs }
  const scaled = (lat: number, lng: number, alt: number) => (validPosition(lat, lng) ? { ...at, lat, lng, alt } : undefined)
  switch (r.type) {
    case 'GLOBAL_POSITION_INT': return scaled(r.number('lat') / 1e7, r.number('lon') / 1e7, r.number('alt') / 1000)
    case 'GPS_RAW_INT':
    case 'GPS2_RAW': return r.number('fix_type') < 3 ? undefined : scaled(r.number('lat') / 1e7, r.number('lon') / 1e7, r.number('alt') / 1000)
    case 'AHRS2':
    case 'AHRS3': return scaled(r.number('lat') / 1e7, r.number('lng') / 1e7, r.number('altitude'))
    default:
      if (r.type.startsWith('GPS') && r.number('Status') < 3) return undefined
      return scaled(r.number('Lat'), r.number('Lng'), r.number('Alt'))
  }
}
/** The tracks TP draws: each GPS, then POS. Those of a telemetry log are its position, then its GPS. */
export function logTracks(log: DataLog): LogTrack[] {
  if (log.kind === 'tlog') {
    const id = flyer(log)
    return ['GLOBAL_POSITION_INT', 'GPS_RAW_INT', 'GPS2_RAW'].flatMap((t) => track(log, `${t}[${id}]`, t))
  }
  const gps = log.formats.has('GPS')
    ? log.hasInstances('GPS') ? (log.instances.get('GPS') ?? []).map((i) => `GPS[${i}]`) : ['GPS']
    : []
  return [...gps, 'GPS2', 'GPSB', 'POS'].filter((t) => /\[/.test(t) || log.formats.has(t)).flatMap((t) => track(log, t, t))
}
function track(log: DataLog, type: string, source: string): LogTrack[] {
  const points: TrackPoint[] = []
  for (const r of log.of(type)) {
    const p = positionOf(r)
    if (p) points.push(p)
  }
  return points.length > 0 ? [{ source, points }] : []
}
/** Every nth, so a map has no more than it can draw; the last is kept. */
export const thin = <T>(points: readonly T[], most: number): T[] => {
  const every = Math.ceil(points.length / most)
  return every <= 1 ? [...points] : points.filter((_, i) => i % every === 0 || i === points.length - 1)
}

/** Where photos were taken: CAM, or TRIG where there is none; CAMERA_FEEDBACK of a telemetry log. */
export function logPhotos(log: DataLog): TrackPoint[] {
  if (log.kind === 'tlog') {
    return [...log.of('CAMERA_FEEDBACK')].flatMap((r) => {
      const p = { line: r.line, timeMs: r.timeMs, lat: r.number('lat') / 1e7, lng: r.number('lng') / 1e7, alt: r.number('alt_msl') }
      return validPosition(p.lat, p.lng) ? [p] : []
    })
  }
  return [...log.of((log.counts.get('CAM') ?? 0) > 0 ? 'CAM' : 'TRIG')].flatMap((r) => positionOf(r) ?? [])
}

export interface LogCommand { line: number; seq: number; command: number; lat: number; lng: number; alt: number; frame: number; p1: number; p2: number; p3: number; p4: number }
/** The missions in CMD messages: a new one starts where a number comes again that the one before has. */
export function logMissions(log: DataLog): LogCommand[][] {
  const out: LogCommand[][] = []
  let now: LogCommand[] = []
  const same = (a: LogCommand, b: LogCommand) => Object.entries(a).every(([k, v]) => k === 'line' || Object.is(v, b[k as keyof LogCommand]))
  for (const r of log.of('CMD')) {
    const n = (f: string) => {
      const x = r.number(f)
      return Number.isNaN(x) ? 0 : x
    }
    const c: LogCommand = {
      line: r.line, seq: n('CNum'), command: n('CId'), lat: n('Lat'), lng: n('Lng'), alt: n('Alt'),
      // before the field was there, the first was home and the rest were over it
      frame: r.has('Frame') ? n('Frame') : n('CNum') === 0 ? 0 : 3,
      p1: n('Prm1'), p2: n('Prm2'), p3: n('Prm3'), p4: n('Prm4'),
    }
    const had = now.find((x) => x.seq === c.seq)
    // the one being flown is logged again as it starts
    if (had && same(had, c)) continue
    if (had) {
      out.push(now)
      now = []
    }
    now.push(c)
  }
  if (now.length > 0) out.push(now)
  return out.map((m) => m.sort((a, b) => a.seq - b.seq))
}

/** The lines of some types, for paging through them. */
export function linesOf(log: DataLog, types: readonly string[]): Uint32Array {
  const selected = types.length > 0 ? log.select(...types) : undefined
  if (types.length > 0 && !selected) return new Uint32Array(0)
  let out = new Uint32Array(1024)
  let n = 0
  for (const r of log.records(selected)) {
    if (n === out.length) {
      const more = new Uint32Array(n * 2)
      more.set(out)
      out = more
    }
    out[n++] = r.line
  }
  return out.slice(0, n)
}

export interface LogRow { line: number; timeMs: number; type: string; values: string[] }
/** A line of the table: each value after its field's name, and what the numbers of EV and ERR mean. */
export function logRow(log: DataLog, r: LogRecord): LogRow {
  const values = r.texts()
  if (r.type === 'EV') values.push(eventName(r.number('Id')))
  if (r.type === 'ERR') values.push(subsystemName(r.number('Subsys')), errorName(log, r.number('Subsys'), r.number('ECode')))
  if (r.type === 'MODE') values.push(modeOf(log, r).name)
  return { line: r.line, timeMs: r.timeMs, type: r.type, values }
}

/** The first position message at or after a time. TP DFLog.GetLineNoFromTime; undefined past the end. */
export function lineAtTime(log: DataLog, timeMs: number, types: Selected | undefined = log.kind === 'tlog' ? undefined : log.select('GPS', 'GPS2', 'POS')): number | undefined {
  for (const r of log.records(types)) if (r.timeMs >= timeMs) return r.line
  return undefined
}

/**
 * What a parameter of the log says about a field or an instance: "RCOU.C1" is SERVO1_FUNCTION, "MAG[1]" a compass. `option`
 * gives a parameter value's name. TP LogBrowse get_extra_info and get_instance_info, which ask the vehicle that happens to be
 * connected instead of the log.
 */
export function fieldNote(params: ReadonlyMap<string, number>, option: (param: string, value: number) => string | undefined, type: string, field: string): string {
  const named = (param: string) => {
    const v = params.get(param)
    return v === undefined ? undefined : option(param, v)
  }
  const n = /\d+/.exec(field)?.[0]
  if (type === 'RCOU' && n) return named(`SERVO${n}_FUNCTION`) ?? ''
  if (type !== 'RCIN' || !n) return ''
  const notes = ['ROLL', 'PITCH', 'THROTTLE', 'YAW', 'FORWARD', 'LATERAL'].filter((m) => params.get(`RCMAP_${m}`) === Number(n))
  if ((params.get('FLTMODE_CH') ?? params.get('MODE_CH')) === Number(n)) notes.push('FlightMode')
  const opt = named(`RC${n}_OPTION`)
  return [...notes, ...(opt ? [opt] : [])].join(' + ')
}
export function instanceNote(params: ReadonlyMap<string, number>, option: (param: string, value: number) => string | undefined, type: string, instance: string): string {
  const i = Number(instance)
  const device = (param: string) => {
    const id = params.get(param)
    return id ? `${typeOf(param, id)} ${busOf(id)} ${addressOf(id)}`.trim() : ''
  }
  switch (type) {
    case 'BARO': return device(`BARO${i + 1}_DEVID`)
    case 'MAG': return device(`COMPASS_PRIO${i + 1}_ID`)
    case 'GPS':
    case 'GPA':
      // GPS1_TYPE since ArduPilot 4.6; before that GPS_TYPE and GPS_TYPE2
      for (const p of [`GPS${i + 1}_TYPE`, i === 0 ? 'GPS_TYPE' : `GPS_TYPE${i + 1}`]) {
        const v = params.get(p)
        if (v !== undefined) return option(p, v) ?? ''
      }
      return ''
    default: return ''
  }
}
