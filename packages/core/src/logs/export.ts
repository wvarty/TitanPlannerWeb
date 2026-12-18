/**
 * Logs as other files. TP ExtLibs/Utilities/LogOutput.cs, MatLab.cs, DashWare.cs, DFLogBuffer.SplitLog, Log/MavlinkLog.cs,
 * Log/MavlinkLogBase.cs and Log/LogBrowse.cs.
 */
import type { LogFormatName } from '../api/services-logs.ts'
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { writeParamFile } from '../params/files.ts'
import { anonymize } from './anonymize.ts'
import { BinLog } from './bin.ts'
import { numberText, type DataLog, type LogRecord } from './format.ts'
import { MatWriter } from './mat.ts'
import { flyer, logMissions, logModes, logTracks, paramValues, thin, validPosition, type TrackPoint } from './query.ts'
import { recordLine } from './text.ts'
import { TlogRecord } from './tlog.ts'

export interface Sink {
  write(data: string | Uint8Array): void
  readonly position: number
  patch(at: number, bytes: Uint8Array): void
}
/** Starts a file with the log's name and this after it. */
export type Files = (suffix: string) => Sink
export interface Offset { lat: number; lng: number }
export interface ExportOptions { types?: readonly string[] | undefined; pieces?: number | undefined; offset?: Offset | undefined }
type Steps = Generator<number, void>

const two = (n: number) => String(n).padStart(2, '0')
/** 2024-05-01T12:34:56.789 where the app is, as TP writes a time. */
function localTime(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`
}
const csvCell = (s: string): string => (/[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
const xml = (s: string): string => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---- text ----

function* text(log: DataLog, files: Files): Steps {
  if (log.kind === 'tlog') return yield* packets(log, files('.txt'), ' ')
  if (log.kind === 'log') throw new Error('The log is text already')
  const out = files('.log')
  for (const r of log.records()) {
    if (r.line % 20_000 === 19_999) yield r.line / log.count
    out.write(`${recordLine(log, r)}\r\n`)
  }
}
/** Each packet: its header in hexadecimal, its name, then each field's name and value. MAVLinkInterface.DebugPacket. */
function* packets(log: DataLog, out: Sink, delimiter: ' ' | ',', types?: readonly string[]): Steps {
  const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width)
  for (const r of types ? log.of(...types) : log.records()) {
    if (!(r instanceof TlogRecord)) continue
    if (r.line % 10_000 === 9999) yield r.line / log.count
    const { frame: f } = r
    const data = f.data as unknown as Record<string, unknown>
    const values = r.format.def.fields.flatMap(({ name }) => {
      const v = data[name]
      const s = typeof v === 'object' && v !== null ? Array.from(v as ArrayLike<number>).join('|') : typeof v === 'number' && !Number.isInteger(v) ? numberText(v, 'f') : String(v)
      return [name, delimiter === ',' ? csvCell(s) : s]
    })
    const head = [hex(f.bytes[0]!, 2), hex(f.payloadLength, 2), hex(f.incompatFlags, 2), hex(f.v2 ? f.bytes[3]! : 0, 2), hex(f.seq, 2), hex(f.sysid, 2), hex(f.compid, 2), hex(f.msgid, 6)]
    out.write([localTime(log.epoch(r.timeMs)), ...head, `mavlink_${r.type.toLowerCase()}_t`, ...values].join(delimiter) + '\r\n')
  }
}
/** Line, time in seconds, type and values, as the table of Log Browse shows them. One type's has its fields' names on top. */
function* csv(log: DataLog, files: Files, o: ExportOptions): Steps {
  const out = files('.csv')
  if (log.kind === 'tlog') return yield* packets(log, out, ',', o.types)
  const only = o.types?.length === 1 ? log.formats.get(o.types[0]!.replace(/\[.*/, '')) : undefined
  if (only) out.write(`${['Line', 'Time', 'Type', ...only.fields].map(csvCell).join(',')}\r\n`)
  let n = 0
  for (const r of o.types ? log.of(...o.types) : log.records()) {
    if (++n % 20_000 === 0) yield r.line / log.count
    const t = r.timeMs
    out.write(`${[String(r.line), Number.isNaN(t) ? '' : (t / 1000).toFixed(6), r.type, ...r.texts()].map(csvCell).join(',')}\r\n`)
  }
}
/** A column for each field of each message, a row for each message. */
function* dashware(log: DataLog, files: Files, o: ExportOptions): Steps {
  const types = [...log.formats.values()].filter((f) => log.counts.get(f.name) && f.name !== 'FMT' && (!o.types || o.types.includes(f.name)))
  const starts = new Map<string, number>()
  const columns = ['GLOBAL_TimeMS']
  for (const f of types) {
    starts.set(f.name, columns.length)
    columns.push(...f.fields.map((x) => `${f.name}_${x}`))
  }
  if (types.length === 0) throw new Error('The log has no such messages')
  const out = files('-dashware.csv')
  out.write(`${columns.join(',')}\r\n`)
  let n = 0
  for (const r of log.of(...types.map((f) => f.name))) {
    if (++n % 20_000 === 0) yield r.line / log.count
    const values = r.texts().map(csvCell)
    const before = starts.get(r.type)!
    out.write(`${Number.isNaN(r.timeMs) ? '' : r.timeMs}${','.repeat(before)}${values.join(',')}${','.repeat(columns.length - before - values.length)}\r\n`)
  }
}

// ---- positions ----

interface FlightPoint extends TrackPoint { roll: number; pitch: number; yaw: number; mode: string; segment: number }
/** The vehicle's positions with how it was turned and its mode. */
export function flightPoints(log: DataLog): { points: FlightPoint[]; modes: string[] } {
  const track = logTracks(log)[0]?.points.filter((p) => p.alt <= 40_000) ?? []
  if (track.length === 0) throw new Error('The log has no GPS positions')
  const modes = logModes(log)
  const tlog = log.kind === 'tlog'
  const turns = log.of(tlog ? `ATTITUDE[${flyer(log)}]` : 'ATT')
  let turn = turns.next(), now = { roll: 0, pitch: 0, yaw: 0 }, m = -1
  const points: FlightPoint[] = []
  for (const p of track) {
    while (!turn.done && turn.value.line <= p.line) {
      const r: LogRecord = turn.value, k = tlog ? 180 / Math.PI : 1
      now = { roll: k * r.number(tlog ? 'roll' : 'Roll'), pitch: k * r.number(tlog ? 'pitch' : 'Pitch'), yaw: (k * r.number(tlog ? 'yaw' : 'Yaw') + 360) % 360 }
      turn = turns.next()
    }
    while (m + 1 < modes.length && modes[m + 1]!.line <= p.line) m++
    points.push({ ...p, ...now, mode: modes[m]?.name ?? '', segment: m + 1 })
  }
  return { points, modes: ['', ...modes.map((x) => x.name)] }
}
const COLORS = ['ff0000ff', 'ff00a5ff', 'ff00ffff', 'ff008000', 'ffff0000', 'ff82004b', 'ffee82ee']
const coordinates = (points: readonly { lat: number; lng: number; alt: number }[]): string => points.map((p) => `${p.lng},${p.lat},${p.alt}`).join(' ')
const deg = (n: number): string => String(Number(n.toFixed(4)))
const KML = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">\n<Document>\n'

/** The path in a color for each mode, the missions, the vehicle at each point (hidden until asked for), and a flight along the path. */
function* kml(log: DataLog, files: Files): Steps {
  const { points, modes } = flightPoints(log)
  yield 0.3
  const line = (name: string, p: readonly { lat: number; lng: number; alt: number }[], style: string, mode = 'absolute') =>
    `<Placemark><name>${xml(name)}</name>${style}<LineString><extrude>1</extrude><altitudeMode>${mode}</altitudeMode><coordinates>${coordinates(p)}</coordinates></LineString></Placemark>\n`
  const out = files('.kml')
  out.write(`${KML}<Style id="yellowLineGreenPoly"><LineStyle><color>7f00ffff</color><width>4</width></LineStyle><PolyStyle><color>7f00ff00</color></PolyStyle></Style>\n<Folder><name>Log</name>\n`)
  for (let i = 0; i < points.length;) {
    const { segment } = points[i]!
    let to = i
    while (to < points.length && points[to]!.segment === segment) to++
    // on to the first of the next, so the path has no holes
    out.write(line(`${segment} Flight Path ${modes[segment]}`, points.slice(i, to + 1), `<Style><LineStyle><color>${COLORS[segment % COLORS.length]}</color><width>4</width></LineStyle><PolyStyle><color>7f00ff00</color></PolyStyle></Style>`))
    i = to
  }
  for (const t of logTracks(log).filter((x) => x.source === 'POS')) {
    for (let i = 0; i < t.points.length; i += 20_000) out.write(line('POS Message', t.points.slice(i, i + 20_001), '<styleUrl>#yellowLineGreenPoly</styleUrl>'))
  }
  yield 0.5
  out.write('<Folder><name>Waypoints</name>\n')
  for (const mission of missionsOf(log)) {
    const at = mission.filter((c) => c.command <= MAV_CMD.LAST && (c.lat !== 0 || c.lng !== 0) && validPosition(c.lat, c.lng)).map((c) => ({ ...c, alt: c.seq === 0 ? 0 : c.alt }))
    if (at.length > 0) out.write(line('Waypoints', at, '', 'relativeToGround'))
  }
  out.write('</Folder>\n<Folder><name>Planes</name><visibility>0</visibility>\n')
  for (const [i, p] of thin(points, 5000).entries()) {
    out.write(`<Placemark><name>Plane ${i}</name><visibility>0</visibility><description>Roll: ${deg(p.roll)}, Pitch: ${deg(p.pitch)}, Yaw: ${deg(p.yaw)}, ${xml(p.mode)}</description>`
      + `<Model><altitudeMode>absolute</altitudeMode><Location><longitude>${p.lng}</longitude><latitude>${p.lat}</latitude><altitude>${p.alt}</altitude></Location>`
      + `<Orientation><heading>${deg(p.yaw)}</heading><tilt>${deg(-p.pitch)}</tilt><roll>${deg(-p.roll)}</roll></Orientation><Scale><x>2</x><y>2</y><z>2</z></Scale>`
      + '<Link><href>block_plane_0.dae</href></Link></Model></Placemark>\n')
  }
  out.write('</Folder>\n</Folder>\n</Document>\n</kml>\n')
  yield 0.8
  const tour = files('-fp.kml')
  tour.write(`${KML}<name>Paths</name>\n<gx:Tour><name>Flight Do</name><gx:Playlist>\n`)
  let last: FlightPoint | undefined
  for (const p of points) {
    if (last && last.lat === p.lat && last.lng === p.lng) continue
    const seconds = last ? Math.max(0.001, Math.min(60, (p.timeMs - last.timeMs) / 1000)) : 0.1
    tour.write(`<gx:FlyTo><gx:duration>${deg(seconds)}</gx:duration><gx:flyToMode>smooth</gx:flyToMode><Camera><longitude>${p.lng}</longitude><latitude>${p.lat}</latitude><altitude>${p.alt}</altitude>`
      + `<heading>${deg(p.yaw)}</heading><tilt>${deg(Math.max(0, Math.min(180, 90 + p.pitch)))}</tilt><roll>${deg(-p.roll)}</roll><altitudeMode>absolute</altitudeMode></Camera></gx:FlyTo>\n`)
    last = p
  }
  tour.write('</gx:Playlist></gx:Tour>\n</Document>\n</kml>\n')
}
// eslint-disable-next-line require-yield -- as the others are
function* gpx(log: DataLog, files: Files): Steps {
  const { points } = flightPoints(log)
  const out = files('.gpx')
  out.write('<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Titan Planner" xmlns="http://www.topografix.com/GPX/1/1">\n')
  // a schema's order: points before tracks. One a second, as TP has for telemetry logs
  let second = NaN, n = 0
  for (const p of points) {
    const s = Math.floor(p.timeMs / 1000)
    if (s === second) continue
    second = s
    out.write(`<wpt lat="${p.lat}" lon="${p.lng}"><name>${n++}</name></wpt>\n`)
  }
  out.write('<trk><trkseg>\n')
  for (const p of points) {
    const time = log.epoch(p.timeMs)
    out.write(`<trkpt lat="${p.lat}" lon="${p.lng}"><ele>${p.alt}</ele>${Number.isNaN(time) ? '' : `<time>${new Date(time).toISOString()}</time>`}`
      + `<course>${deg(p.yaw)}</course><roll>${deg(p.roll)}</roll><pitch>${deg(p.pitch)}</pitch><mode>${xml(p.mode)}</mode></trkpt>\n`)
  }
  out.write('</trkseg></trk>\n</gpx>\n')
}

// ---- missions, parameters ----

interface Command { seq: number; command: number; frame: number; p1: number; p2: number; p3: number; p4: number; lat: number; lng: number; alt: number }
/** Those of a telemetry log are what was sent either way, from each MISSION_COUNT on. */
function missionsOf(log: DataLog, type = 0): Command[][] {
  if (log.kind !== 'tlog') return type === 0 ? logMissions(log) : type === 2 ? rally(log) : []
  const out: Map<number, Command>[] = []
  for (const r of log.of('MISSION_COUNT', 'MISSION_ITEM', 'MISSION_ITEM_INT')) {
    if ((r.number('mission_type') || 0) !== type) continue
    if (r.type === 'MISSION_COUNT') {
      out.push(new Map())
      continue
    }
    if (out.length === 0) out.push(new Map())
    const k = r.type === 'MISSION_ITEM_INT' ? 1e7 : 1, n = (f: string) => r.number(f)
    out.at(-1)!.set(n('seq'), { seq: n('seq'), command: n('command'), frame: n('frame'), p1: n('param1'), p2: n('param2'), p3: n('param3'), p4: n('param4'), lat: n('x') / k, lng: n('y') / k, alt: n('z') })
  }
  const lists = out.map((m) => [...m.values()].sort((a, b) => a.seq - b.seq)).filter((m) => m.length > 0)
  // asked for again, the same is one
  return lists.filter((m, i) => i === 0 || JSON.stringify(m) !== JSON.stringify(lists[i - 1]))
}
function rally(log: DataLog): Command[][] {
  const out: Command[][] = []
  let total = NaN
  for (const r of log.of('RALY')) {
    const seq = r.number('Seq')
    if (r.number('Tot') !== total || seq <= (out.at(-1)?.at(-1)?.seq ?? -1)) out.push([])
    total = r.number('Tot')
    out.at(-1)!.push({ seq, command: MAV_CMD.RALLY_POINT, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: r.number('Lat'), lng: r.number('Lng'), alt: r.number('Alt') })
  }
  return out
}
const planText = (m: readonly Command[]): string =>
  `QGC WPL 110\r\n${m.map((c) => [c.seq, 0, c.frame, c.command, c.p1, c.p2, c.p3, c.p4, c.lat, c.lng, c.alt, 1].join('\t')).join('\r\n')}\r\n`
// eslint-disable-next-line require-yield -- as the others are
function* waypoints(log: DataLog, files: Files): Steps {
  const missions = missionsOf(log), rallies = missionsOf(log, 2), fences = log.kind === 'tlog' ? missionsOf(log, 1) : []
  if (missions.length + rallies.length + fences.length === 0) throw new Error('The log has no mission')
  for (const [i, m] of missions.entries()) files(`-${i}.waypoints`).write(planText(m))
  for (const [i, m] of rallies.entries()) files(`-rally-${i}.waypoints`).write(planText(m))
  for (const [i, m] of fences.entries()) files(`-fence-${i}.waypoints`).write(planText(m))
}
// eslint-disable-next-line require-yield -- as the others are
function* param(log: DataLog, files: Files): Steps {
  const all = paramValues(log)
  if (all.size === 0) throw new Error('The log has no parameters')
  files('.param').write(writeParamFile(all))
}

// ---- raw GPS ----

const RINEX = [
  ['     3.02           OBSERVATION DATA    M: Mixed', 'RINEX VERSION / TYPE'], ['', 'MARKER NAME'], ['', 'MARKER NUMBER'], ['', 'MARKER TYPE'],
  ['', 'OBSERVER / AGENCY'], ['', 'REC # / TYPE / VERS'], ['', 'ANT # / TYPE'],
  ['        0.0000        0.0000        0.0000', 'APPROX POSITION XYZ'], ['        0.0000        0.0000        0.0000', 'ANTENNA: DELTA H/E/N'],
  ...['G', 'S', 'R', 'E', 'C', 'J'].map((s) => [`${s}    4 C1C L1C D1C S1C`, 'SYS / # / OBS TYPES']), ['G', 'SYS / PHASE SHIFT'], ['', 'END OF HEADER'],
].map(([a, b]) => `${a!.padEnd(60)}${b!.padEnd(20)}\r\n`).join('')
/** u-blox's gnssId, as GRXS has it, and RINEX's letter: IMES has none. */
const SYSTEMS = ['G', 'S', 'E', 'C', undefined, 'J', 'R']
/** RINEX 3.02 observations from GRAW, or GRXH and GRXS. https://files.igs.org/pub/data/format/rinex302.pdf */
function* rinex(log: DataLog, files: Files): Steps {
  if (!['GRAW', 'GRXS'].some((t) => (log.counts.get(t) ?? 0) > 0)) throw new Error('The log has no raw GPS data')
  const out = files('.obs')
  out.write(RINEX)
  let week = 0, sats = 0, epoch: string | undefined, rows: string[] = []
  const end = () => {
    if (epoch && rows.length > 0) out.write(`${epoch}${String(rows.length).padStart(3)}\r\n${rows.join('')}`)
    rows = []
  }
  for (const r of log.of('GRAW', 'GRXH', 'GRXS')) {
    const n = (f: string) => r.number(f)
    if (sats++ % 20_000 === 19_999) yield r.line / log.count
    if (r.type !== 'GRXS') {
      week = n(r.type === 'GRAW' ? 'Week' : 'week')
      const weekMs = r.type === 'GRAW' ? n('WkMS') : n('rcvTime') * 1000
      // GPS time, without leap seconds, as RINEX has it
      const d = new Date(Date.UTC(1980, 0, 6) + week * 604_800_000 + weekMs)
      const seconds = (d.getUTCSeconds() + (((weekMs % 1000) + 1000) % 1000) / 1000).toFixed(7)
      const at = `> ${d.getUTCFullYear()} ${two(d.getUTCMonth() + 1)} ${two(d.getUTCDate())} ${two(d.getUTCHours())} ${two(d.getUTCMinutes())}${seconds.padStart(11)}  0`
      if (at !== epoch) {
        end()
        epoch = at
      }
      if (r.type === 'GRXH') continue
    }
    if (week === 0) continue
    const gnss = r.type === 'GRXS' ? n('gnss') : n('sv') > 32 ? 1 : 0
    const system = SYSTEMS[gnss], sv = n('sv') - (gnss === 1 ? 100 : gnss === 5 ? 192 : 0)
    if (!system || sv <= 0) continue
    const lli = r.type === 'GRAW' ? n('lli') : 0, strength = Math.min(Math.max(Math.trunc(n('cno') / 6), 1), 9)
    const field = (s: string) => s.padStart(14)
    const doppler = r.text('doMes') ?? ''
    rows.push(`${system}${two(sv)}${field(n('prMes').toFixed(3))}${lli}${strength}${field(n('cpMes').toFixed(3))}  ${field(doppler.length > 14 ? n('doMes').toFixed(3) : doppler)}  ${field(n('cno').toFixed(3))}  \r\n`)
  }
  end()
}

// ---- MATLAB ----

/** Days since the year 0, where the app is, as MATLAB counts them. */
const matlabTime = (ms: number): number => (ms - new Date(ms).getTimezoneOffset() * 60_000) / 86_400_000 + 719_529

function* mat(log: DataLog, files: Files): Steps {
  const out = new MatWriter(files('.mat'), 'written by Titan Planner')
  if (log.kind === 'tlog') return yield* telemetryMat(log, out)
  const seen = [...log.formats.values()].filter((f) => (log.counts.get(f.name) ?? 0) > 0 && f.name !== 'FMT')
  for (const f of log.formats.values()) if (f.name !== 'PARM') out.cells(`${f.name}_label`, f.fields.length + 1, 1, () => ['LineNo', ...f.fields].forEach((x) => out.cell(x)))
  let done = 0
  for (const f of seen) {
    if (f.name === 'PARM') continue
    const plain = [...f.letters].map((c) => 'nNZa'.includes(c))
    const groups = new Map<string, number[][]>()
    let n = 0
    for (const r of log.of(f.name)) {
      if (++n % 20_000 === 0) yield done / seen.length
      const name = log.hasInstances(f.name) ? `${f.name}_${r.instance}` : f.name
      let g = groups.get(name)
      if (!g) groups.set(name, (g = Array.from({ length: f.fields.length + 1 }, () => [])))
      g[0]!.push(r.line + 1)
      for (let i = 0; i < f.fields.length; i++) g[i + 1]!.push(plain[i] ? 0 : r.numberAt(i))
    }
    for (const [name, g] of groups) out.numbers(name, g[0]!.length, g.map((c) => Float64Array.from(c)))
    if (f.name === 'MSG' || f.name === 'ISBD') {
      const cells = function* () {
        for (const r of log.of(f.name)) {
          yield () => out.cell([f.name, ...f.fields.map((_, i) => {
            const v = r.at(i)
            return v instanceof Int16Array ? v : plain[i] ? r.textAt(i).trim() : r.numberAt(i)
          })])
        }
      }
      // a number is 64 bytes as a cell, and an array has 32
      for (const part of out.row(`${f.name}1`, n, 64 + f.fields.reduce((size, _, i) => size + (f.letters[i] === 'a' ? 33 * 64 : 256), 64), cells())) yield (done + part) / seen.length
    }
    yield ++done / seen.length
  }
  const params = [...paramValues(log)]
  out.cells('PARM', params.length, 2, () => {
    for (const [name] of params) out.cell(name)
    for (const [, value] of params) out.cell(value)
  })
  out.cells('Seen', seen.length, 1, () => seen.forEach((f) => out.cell(f.name)))
}
/** `<field>_mavlink_<message>_t`: the time and the value, or values of a field that has more. */
function* telemetryMat(log: DataLog, out: MatWriter): Steps {
  let done = 0
  for (const f of log.formats.values()) {
    const rows: number[][] = [[], ...f.fields.map(() => [])]
    let n = 0
    for (const r of log.of(f.name)) {
      if (++n % 10_000 === 0) yield done / log.formats.size
      // the planner's own heartbeat isn't the vehicle's
      if (f.name === 'HEARTBEAT' && r.number('type') === 6) continue
      rows[0]!.push(matlabTime(log.epoch(r.timeMs)))
      for (let i = 0; i < f.fields.length; i++) rows[i + 1]!.push(r.numberAt(i))
    }
    const time = Float64Array.from(rows[0]!)
    for (let i = 0; i < f.fields.length;) {
      const name = f.fields[i]!.replace(/\[\d+\]$/, '')
      const columns = [time]
      const text = f.letters[i] === 'Z'
      do columns.push(Float64Array.from(rows[i + 1]!))
      while (++i < f.fields.length && f.fields[i]!.startsWith(`${name}[`))
      if (!text && time.length > 0) out.numbers(`${name}_mavlink_${f.name.toLowerCase()}_t`, time.length, columns)
    }
    yield ++done / log.formats.size
  }
}

// ---- parts of a log ----

/** The corrections a planner sent to the vehicle, as they came from the base. */
function* rtcm(log: DataLog, files: Files): Steps {
  if (!['GPS_RTCM_DATA', 'GPS_INJECT_DATA'].some((t) => log.counts.has(t))) throw new Error('The log has no GPS corrections')
  const out = files('.rtcm')
  let n = 0
  for (const r of log.of('GPS_RTCM_DATA', 'GPS_INJECT_DATA')) {
    if (++n % 10_000 === 0) yield r.line / log.count
    const { data, len } = (r as TlogRecord).frame.data as unknown as { data: ArrayLike<number>; len: number }
    out.write(Uint8Array.from(Array.from(data).slice(0, len)))
  }
}
const DESCRIBE = ['FMT', 'UNIT', 'MULT', 'FMTU']
function* split(log: DataLog, files: Files, o: ExportOptions): Steps {
  if (!(log instanceof BinLog)) throw new Error('Only a .bin log can be split')
  const pieces = o.pieces ?? 2
  const head: Uint8Array[] = []
  for (const r of log.of(...DESCRIBE.filter((t) => log.formats.has(t)))) head.push(new Uint8Array(log.bytes(r.line)))
  for (let i = 0; i < pieces; i++) {
    const out = files(`_split${i}.bin`)
    for (const b of head) out.write(b)
    for (let l = Math.floor((i * log.count) / pieces), end = Math.floor(((i + 1) * log.count) / pieces); l < end; l++) {
      if (l % 50_000 === 0) yield l / log.count
      if (!DESCRIBE.includes(log.record(l).type)) out.write(log.bytes(l))
    }
  }
}
/** The files in FILE messages, such as scripts and @SYS/uarts.txt. */
// eslint-disable-next-line require-yield -- as the others are
function* stored(log: DataLog, files: Files): Steps {
  const all = new Map<string, { at: number; data: Uint8Array }[]>()
  for (const r of log.of('FILE')) {
    const name = r.text('FileName') ?? '', at = r.number('Offset')
    if (name === '') continue
    let parts = all.get(name)
    // one that is logged again starts over
    if (!parts || at === 0) all.set(name, (parts = []))
    parts.push({ at, data: r.bytesAt(r.format.indexOf('Data')).slice(0, Math.max(0, r.number('Length') || 0)) })
  }
  if (all.size === 0) throw new Error('The log has no files in it')
  for (const [name, parts] of all) {
    // a name from a log never says where a file goes
    const safe = name.replace(/[^\w.-]+/g, '_').replace(/^[_.]+|\.+$/g, '') || 'file'
    const out = files(`-${safe}`)
    for (const p of parts.sort((a, b) => a.at - b.at)) out.write(p.data)
  }
}

export const randomOffset = (): Offset => {
  const one = () => (0.5 + 1.5 * Math.random()) * (Math.random() < 0.5 ? -1 : 1)
  return { lat: one(), lng: one() }
}
const EXPORTS: Record<LogFormatName, (log: DataLog, files: Files, o: ExportOptions) => Steps> = {
  kmz: kml, gpx, log: text, csv, param, waypoints, mat, rinex, dashware, rtcm, split, files: stored,
  anonymous: (log, files, o) => anonymize(log, files(log.kind === 'tlog' ? '-anon.tlog' : log.kind === 'bin' ? '_anon.bin' : '_anon.log'), o.offset ?? randomOffset()),
}
/** Writes a log's files, and yields how far it is, from 0 to 1. kmz gives .kml: whoever keeps the files zips them. */
export const exportLog = (log: DataLog, to: LogFormatName, files: Files, o: ExportOptions = {}): Steps => EXPORTS[to](log, files, o)
