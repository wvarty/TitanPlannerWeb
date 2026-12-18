/**
 * A log with every position moved by the same distance. TP Plugins/AnonymizeBinlogPlugin.cs, ExtLibs/Utilities/Privacy.cs.
 * What would give the place away and can't be moved is left out: raw satellite ranges, corrections of a base, files.
 */
import { encodeV1, encodeV2, STX1 } from '../mavlink/frame.ts'
import type { MavMessageName } from '../mavlink/payload.ts'
import { BinLog } from './bin.ts'
import type { Offset, Sink } from './export.ts'
import { LETTERS, type DataLog, type LogFormat, type LogRecord } from './format.ts'
import { recordLine, TextLog } from './text.ts'
import { TlogLog, type TlogRecord } from './tlog.ts'

type Axis = 'lat' | 'lng'
const LAT_NAMES = new Set(['lat', 'hlat', 'dlat', 'oalat', 'dlt', 'olt', 'elat', 'olat', 'clat', 'trlat', 'wplat', 'rlat', 'tp_lat'])
const LNG_NAMES = new Set(['lng', 'lon', 'hlon', 'hlng', 'dlng', 'oalng', 'dlg', 'olg', 'elng', 'olng', 'clng', 'trlng', 'wplng', 'rlng', 'tp_lng'])
const RAW_RANGES = new Set(['GRAW', 'GRXH', 'GRXS'])
/** Parameters that hold a place: AHRS_ORIGIN_LAT, SIM_OPOS_LNG. */
const paramAxis = (name: string): Axis | undefined => (/(^|_)LAT$/.test(name) ? 'lat' : /(^|_)(LNG|LON)$/.test(name) ? 'lng' : undefined)

const move = (v: number, by: number, axis: Axis): number => {
  const x = v + by
  return axis === 'lng' ? (x > 180 ? x - 360 : x < -180 ? x + 360 : x) : Math.max(-90, Math.min(90, x))
}
/** Zero is no position, and 1e7 of them make an integer of a degree. */
const moved = (v: number, by: number, axis: Axis, integer: boolean): number =>
  v === 0 || Number.isNaN(v) ? v : integer ? Math.round(move(v / 1e7, by, axis) * 1e7) : move(v, by, axis)

function fieldsOf(log: DataLog, f: LogFormat): { index: number; axis: Axis }[] {
  if (['FMT', 'FMTU', 'UNIT', 'MULT', 'PARM'].includes(f.name)) return []
  return f.fields.flatMap((name, index) => {
    const letter = f.letters[index] ?? 'Z'
    if ('nNZaM'.includes(letter)) return []
    const { unit } = log.unit(f.name, name)
    const axis = unit === 'deglatitude' ? 'lat' : unit === 'deglongitude' ? 'lng'
      : unit !== '' ? undefined
        : LAT_NAMES.has(name.toLowerCase()) || (f.name === 'MAVC' && name === 'X') ? 'lat'
          : LNG_NAMES.has(name.toLowerCase()) || (f.name === 'MAVC' && name === 'Y') ? 'lng' : undefined
    return axis ? [{ index, axis }] : []
  })
}

export function* anonymize(log: DataLog, out: Sink, offset: Offset): Generator<number, void> {
  if (log instanceof TlogLog) yield* telemetry(log, out, offset)
  else if (log instanceof BinLog) yield* binary(log, out, offset)
  else if (log instanceof TextLog) yield* text(log, out, offset)
  else throw new Error('A .ulg file cannot be anonymized')
}
const keeps = (r: LogRecord): boolean => !RAW_RANGES.has(r.type) && !(r.type === 'FILE' && /mission|fence|rally|\.(waypoints|bin|dat)/i.test(r.text('FileName') ?? ''))

function* binary(log: BinLog, out: Sink, offset: Offset): Generator<number, void> {
  const fields = new Map([...log.formats.values()].map((f) => [f.id, fieldsOf(log, f)]))
  for (let i = 0; i < log.count; i++) {
    if (i % 50_000 === 49_999) yield i / log.count
    const r = log.record(i)
    if (!keeps(r)) continue
    // a Buffer's slice is no copy
    const b = new Uint8Array(log.bytes(i))
    const v = new DataView(b.buffer)
    const put = (index: number, axis: Axis) => {
      const letter = r.format.letters[index]!, at = r.format.offsets[index]!
      const by = offset[axis]
      switch (letter) {
        case 'f': {
          const x = v.getFloat32(at, true)
          v.setFloat32(at, moved(x, by, axis, Math.abs(x) > 1000), true)
          break
        }
        case 'd': {
          const x = v.getFloat64(at, true)
          v.setFloat64(at, moved(x, by, axis, Math.abs(x) > 1000), true)
          break
        }
        default: if (LETTERS[letter]?.size === 4) v.setInt32(at, moved(v.getInt32(at, true), by, axis, true), true)
      }
    }
    for (const { index, axis } of fields.get(r.format.id) ?? []) put(index, axis)
    if (r.type === 'PARM') {
      const axis = paramAxis(r.text('Name') ?? '')
      if (axis) for (const f of ['Value', 'Default']) if (r.has(f)) put(r.format.indexOf(f), axis)
    }
    out.write(b)
  }
}
function* text(log: TextLog, out: Sink, offset: Offset): Generator<number, void> {
  const fields = new Map<LogFormat, { index: number; axis: Axis }[]>()
  for (const r of log.records()) {
    if (r.line % 50_000 === 49_999) yield r.line / log.count
    if (!keeps(r)) continue
    let at = fields.get(r.format)
    if (!at) fields.set(r.format, (at = fieldsOf(log, r.format)))
    const param = r.type === 'PARM' ? paramAxis(r.text('Name') ?? '') : undefined
    if (param) at = [{ index: r.format.indexOf('Value'), axis: param }]
    if (at.length === 0) {
      out.write(`${recordLine(log, r)}\r\n`)
      continue
    }
    const values = r.texts()
    for (const { index, axis } of at) {
      const x = r.numberAt(index)
      const big = Math.abs(x) > 1000
      values[index] = big ? String(moved(x, offset[axis], axis, true)) : x === 0 ? values[index]! : moved(x, offset[axis], axis, false).toFixed(7)
    }
    out.write(`${r.type}, ${values.join(', ')}\r\n`)
  }
}

const LAT = /(^|_)(lat|latitude|gpsLat)(_int|_camera|_image)?$/, LNG = /(^|_)(lon|lng|longitude|gpsLon)(_int|_camera|_image)?$/
/** x and y of these are a place in a frame that is the earth's (MAV_FRAME). */
const PLACED = new Set(['MISSION_ITEM', 'MISSION_ITEM_INT', 'COMMAND_INT'])
const GLOBAL_FRAMES = new Set([0, 3, 5, 6, 10, 11])
/** Corrections hold where the base is; files, logs and raw bytes may hold anything. */
const LEFT_OUT = new Set(['GPS_RTCM_DATA', 'GPS_INJECT_DATA', 'FILE_TRANSFER_PROTOCOL', 'LOG_DATA', 'SERIAL_CONTROL', 'TUNNEL', 'LOGGING_DATA', 'LOGGING_DATA_ACKED', 'REMOTE_LOG_DATA_BLOCK', 'DATA96', 'DATA64', 'DATA32', 'DATA16'])

function* telemetry(log: TlogLog, out: Sink, offset: Offset): Generator<number, void> {
  const named = new Map<string, { name: string; axis: Axis; integer: boolean }[]>()
  for (const r of log.records() as IterableIterator<TlogRecord>) {
    if (r.line % 20_000 === 19_999) yield r.line / log.count
    if (LEFT_OUT.has(r.type)) continue
    const { def } = r.format
    let fields = named.get(r.type)
    if (!fields) {
      named.set(r.type, (fields = def.fields.flatMap((f) => {
        if (f.array || f.type === 'char') return []
        const axis = LAT.test(f.name) || (PLACED.has(r.type) && f.name === 'x') ? 'lat' : LNG.test(f.name) || (PLACED.has(r.type) && f.name === 'y') ? 'lng' : undefined
        return axis ? [{ name: f.name, axis, integer: f.type !== 'float' && f.type !== 'double' }] : []
      })))
    }
    const { frame } = r
    let bytes = frame.bytes
    const param = r.type === 'PARAM_VALUE' || r.type === 'PARAM_SET' ? paramAxis(r.text('param_id') ?? '') : undefined
    const command = r.type === 'COMMAND_LONG' && r.number('param5') % 1 !== 0 && r.number('param6') % 1 !== 0
    if ((fields.length > 0 && (!PLACED.has(r.type) || GLOBAL_FRAMES.has(r.number('frame')))) || param || command) {
      const values = { ...(frame.data as unknown as Record<string, number>) }
      const all = param ? [{ name: 'param_value', axis: param, integer: false }]
        : command ? [{ name: 'param5', axis: 'lat' as const, integer: false }, { name: 'param6', axis: 'lng' as const, integer: false }] : fields
      // a place that isn't known is the largest integer
      for (const f of all) if (!f.integer || Math.abs(values[f.name]!) <= 1.8e9) values[f.name] = moved(values[f.name]!, offset[f.axis], f.axis, f.integer)
      const o = { sysid: frame.sysid, compid: frame.compid, seq: frame.seq }
      bytes = (frame.bytes[0] === STX1 ? encodeV1 : encodeV2)(r.type as MavMessageName, values as never, o)
    }
    const time = new Uint8Array(8)
    new DataView(time.buffer).setBigUint64(0, BigInt(Math.round((log.bootTime! + r.timeMs) * 1000)))
    out.write(time)
    out.write(bytes)
  }
}
