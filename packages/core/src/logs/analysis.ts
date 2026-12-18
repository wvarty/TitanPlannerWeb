/** TP's Auto Analysis (Utilities/LogAnalyzer.cs): the checks of LogAnalyzer/py2exe/tests and the report of LogAnalyzer.py. */
import type { AnalysisStatus, LogAnalysis } from '../api/services-logs.ts'
import type { DataLog, LogRecord } from './format.ts'
import { logModes, paramValues, vehicleOf } from './query.ts'

/** A field's values by line. */
interface Column { lines: number[]; values: number[] }
interface Verdict { status: AnalysisStatus; message: string }
const verdict = (status: AnalysisStatus, message = ''): Verdict => ({ status, message })
const unknown = (message: string): Verdict => verdict('UNKNOWN', message)

const max = (v: readonly number[]): number => v.reduce((a, b) => (b > a ? b : a), -Infinity)
const min = (v: readonly number[]): number => v.reduce((a, b) => (b < a ? b : a), Infinity)
const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length
/** As Python prints a float. */
const py = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : String(x))

class Analyzer {
  readonly log: DataLog
  readonly copter: boolean
  readonly vehicle: string
  readonly version: string
  readonly frame: string
  readonly params: ReadonlyMap<string, number>
  readonly modes: { line: number; name: string }[]
  readonly #columns = new Map<string, Record<string, Column>>()
  constructor(log: DataLog) {
    this.log = log
    const v = vehicleOf(log)
    this.version = v.version
    this.frame = v.frame
    this.vehicle = log.firmware ?? v.vehicle
    this.copter = log.firmware === 'ArduCopter2'
    this.params = paramValues(log)
    this.modes = logModes(log).map((m) => ({ line: m.line, name: m.name.toUpperCase().replaceAll(' ', '_') }))
  }
  /** The type, or its first instance. Newer logs have IMU[1] where older have IMU2. */
  type(name: string, instance = 0): string | undefined {
    const old = instance === 0 ? name : `${name}${instance + 1}`
    const ids = this.log.hasInstances(name) ? (this.log.instances.get(name) ?? []) : []
    if (ids.length > 0) return ids[instance] === undefined ? undefined : `${name}[${ids[instance]}]`
    return (this.log.counts.get(old) ?? 0) > 0 ? old : undefined
  }
  has(type: string, field: string): boolean {
    const f = this.log.formats.get(type.replace(/\[.*/, ''))
    return f !== undefined && f.indexOf(field) >= 0
  }
  /** The first of `fields` the type has. */
  first(type: string, ...fields: string[]): string | undefined {
    return fields.find((f) => this.has(type, f))
  }
  columns(type: string, ...fields: string[]): Column[] {
    let have = this.#columns.get(type)
    if (!have) this.#columns.set(type, (have = {}))
    const missing = fields.filter((f) => !have[f])
    if (missing.length > 0) {
      const add = missing.map((f): Column => (have[f] = { lines: [], values: [] }))
      for (const r of this.log.of(type)) {
        for (const [i, f] of missing.entries()) {
          add[i]!.lines.push(r.line)
          add[i]!.values.push(r.number(f))
        }
      }
    }
    return fields.map((f) => have[f]!)
  }
  column(type: string, field: string): Column {
    return this.columns(type, field)[0]!
  }
  messages(type: string): LogRecord[] {
    return [...this.log.of(type)]
  }
  end(i: number): number {
    return (this.modes[i + 1]?.line ?? this.log.count) - 1
  }
}
const indexFrom = (c: Column, line: number): number => {
  let a = 0, b = c.lines.length
  while (a < b) {
    const m = (a + b) >> 1
    if (c.lines[m]! < line) a = m + 1
    else b = m
  }
  return a
}
/** The value at a line or the next after it, else the last. */
const near = (c: Column, line: number): number => c.values[Math.min(indexFrom(c, line), c.values.length - 1)]!
const part = (c: Column, from: number, to: number): number[] => c.values.slice(indexFrom(c, from), indexFrom(c, to + 1))

const ARMED = 10, DISARMED = 11

function brownout(a: Analyzer): Verdict {
  let armed = false
  for (const r of a.messages('EV')) {
    if (r.number('Id') === ARMED) armed = true
    else if (r.number('Id') === DISARMED) armed = false
  }
  // newer logs have ARM as well, and an older copter's EV only for copters
  for (const r of a.messages('ARM')) armed = r.number('ArmState') === 1
  if (!a.type('CTUN')) return unknown('No CTUN log data')
  const field = a.first('CTUN', 'BarAlt', 'BAlt', 'Alt')
  const alt = field ? a.column('CTUN', field).values.at(-1)! : 0
  return armed && alt > 3 ? verdict('FAIL', `Truncated Log? Ends while armed at altitude ${alt.toFixed(2)}m`) : verdict('GOOD')
}
function vibration(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  const imu = a.type('IMU')
  if (!imu) return unknown('No IMU log data')
  const { lines } = a.column(imu, 'AccX')
  const time = (line: number) => a.log.record(line).timeMs
  const loiter = a.modes.flatMap((m, i) => (m.name === 'LOITER' ? [[m.line, a.end(i)] as const] : []))
    .filter(([from, to]) => {
      const t = part({ lines, values: lines }, from, to)
      return t.length > 1 && time(t.at(-1)!) - time(t[0]!) >= 10_000
    })
    .sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0]
  if (!loiter) return unknown('No stable LOITER log data found')
  const [x, y, z] = a.columns(imu, 'AccX', 'AccY', 'AccZ').map((c) => {
    const v = part(c, ...loiter), m = mean(v)
    return 2 * Math.sqrt(mean(v.map((n) => (n - m) ** 2)))
  }) as [number, number, number]
  const values = `(X:${x.toFixed(2)}g, Y:${y.toFixed(2)}g, Z:${z.toFixed(2)}g)`
  if (x > 3 || y > 3 || z > 5) return verdict('FAIL', `Vibration too high ${values}`)
  if (x > 1.5 || y > 1.5 || z > 2) return verdict('WARN', `Vibration slightly high ${values}`)
  return verdict('GOOD', `Good vibration values ${values}`)
}
const MOTORS: Record<string, number> = { QUAD: 4, HEXA: 6, Y6: 6, OCTA: 8, OCTA_QUAD: 8, TRI: 3, SINGLE: 1, COAX: 2, TAILSITTER: 1, DODECA_HEXA: 12 }
function motorBalance(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  if (!a.type('RCOU')) return unknown('No RCOU log data')
  const named = Array.from({ length: 12 }, (_, i) => a.first('RCOU', `Chan${i + 1}`, `Ch${i + 1}`, `C${i + 1}`)).filter((f) => f !== undefined)
  const all = a.columns('RCOU', ...named).map((c) => c.values)
  const used = all.filter((v) => v.some((x) => x > 0 && x < 3000))
  const count = MOTORS[a.frame.replace(/\/.*/, '').toUpperCase()] ?? used.length
  const motors = all.slice(0, count)
  if (motors.length < 2) return unknown('Fewer than two motors have an output')
  const p = (n: string) => a.params.get(n)
  // the output below which the motors only spin: MOT_SPIN_MIN of the range now, THR_MIN in thousandths before
  const low = p('MOT_PWM_MIN') || p('RC3_MIN') || 1000, high = p('MOT_PWM_MAX') || p('RC3_MAX') || 2000
  const idle = low + (high - low) * (p('THR_MIN') !== undefined ? p('THR_MIN')! / 1000 : (p('MOT_SPIN_MIN') ?? 0.15))
  const flying = motors[0]!.flatMap((_, i) => (mean(motors.map((m) => m[i]!)) > idle ? [i] : []))
  if (flying.length === 0) return unknown('The motors never ran above idle')
  const averages = motors.map((m) => Math.round(mean(flying.map((i) => m[i]!))))
  const spread = max(averages) - min(averages)
  return verdict(spread > 150 ? 'FAIL' : spread > 75 ? 'WARN' : 'GOOD',
    `Motor channel averages = [${averages.join(', ')}]\nAverage motor output = ${mean(averages).toFixed(0)}\nDifference between min and max motor averages = ${spread.toFixed(0)}`)
}
function performance(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  if (!a.type('PM')) return unknown('No PM log data')
  // NLoop is NL since 4.0
  const slow = a.first('PM', 'NLon'), loops = a.first('PM', 'NLoop', 'NL')
  if (!slow || !loops) return unknown('The PM messages have no loop counts')
  const [nLon, n] = a.columns('PM', slow, loops) as [Column, Column]
  const percent = nLon.values.map((x, i) => (n.values[i]! > 0 ? (x / n.values[i]!) * 100 : 0))
  const lines = percent.filter((x) => x > 6).length
  const most = max([0, ...percent])
  const text = `${lines} slow loop lines found, max ${most.toFixed(2)}% on line ${nLon.lines[percent.indexOf(most)] ?? 0}`
  return most > 10 || lines > 6 ? verdict('FAIL', text) : most > 6 ? verdict('WARN', text) : verdict('GOOD')
}
function vcc(a: Analyzer): Verdict {
  const old = a.type('CURR') !== undefined && a.has('CURR', 'Vcc')
  const type = old ? 'CURR' : a.type('POWR')
  if (!type) return unknown('No CURR log data')
  const scale = old ? 1 : 1000
  const values = a.column(type, 'Vcc').values.filter((v) => v > 0).map((v) => v * scale)
  if (values.length === 0) return unknown('The board voltage is not in the log')
  const low = min(values), spread = max(values) - low
  const volts = (mv: number) => `${py(Math.round(mv) / 1000)}v`
  if (spread > 300) return verdict('WARN', `VCC min/max diff ${volts(spread)}, should be <0.3v`)
  return low < 4600 ? verdict('FAIL', `VCC below minimum of 4.6v (${volts(low)})`) : verdict('GOOD')
}
function empty(a: Analyzer): Verdict {
  if (!a.type('CTUN')) return verdict('GOOD')
  const field = a.first('CTUN', 'ThrOut', 'ThO')
  if (!field) return verdict('GOOD')
  const most = max(a.column('CTUN', field).values)
  // ThrOut is 0 to 1000 of a copter and percent of others; ThO 0 to 1 of a copter
  const least = field === 'ThrOut' ? (a.copter ? 200 : 20) : a.copter || most <= 1 ? 0.2 : 20
  return most < least ? verdict('FAIL', 'Empty log? Throttle never above 20%') : verdict('GOOD')
}
function events(a: Analyzer): Verdict {
  const found = new Set<string>()
  for (const r of a.messages('ERR')) {
    const code = r.number('ECode')
    switch (r.number('Subsys')) {
      case 2: if (code === 1) found.add('PPM'); break
      case 3: if (code === 1 || code === 2) found.add('COMPASS'); break
      case 5: if (code === 1) found.add('FS_THR'); break
      case 6: if (code === 1) found.add('FS_BATT'); break
      case 7: if (code === 1) found.add('GPS'); break
      case 8: if (code === 1) found.add('GCS'); break
      case 9: if (code === 1 || code === 2) found.add('FENCE'); break
      case 10: found.add('FLT_MODE'); break
      case 11: if (code === 2) found.add('GPS_GLITCH'); break
      case 12: if (code === 1) found.add('CRASH'); break
    }
  }
  if (found.size === 0) return verdict('GOOD')
  return verdict(found.size === 1 && found.has('FENCE') ? 'WARN' : 'FAIL', `${found.size === 1 ? 'ERR' : 'ERRs'} found: ${[...found].join(' ')}`)
}
function dupes(a: Analyzer): Verdict {
  if (!a.type('ATT')) return unknown('No ATT log data')
  const { lines, values } = a.column('ATT', 'Pitch')
  const step = Math.floor((values.length - 1) / 11)
  if (step < 20) return unknown('Too little ATT log data')
  for (let i = step, n = 0; n < 10; i += step, n++) {
    if (values.slice(i, i + 20).every((v) => v === values[i])) continue
    for (let k = i + 1; k + 20 <= values.length; k++) {
      let j = 0
      while (j < 20 && values[k + j] === values[i + j]) j++
      if (j === 20) return verdict('FAIL', `Duplicate data chunks found in log (${lines[i]} and ${lines[k]})`)
    }
  }
  return verdict('GOOD')
}
function gps(a: Analyzer): Verdict {
  const type = a.type('GPS') ?? a.type('GPS', 1)
  if (!type) return unknown('No GPS log data')
  const glitches = a.messages('ERR').filter((r) => r.number('Subsys') === 11 && r.number('ECode') === 2).length
  const sats = a.first(type, 'NSats', 'NSat', 'numSV'), hdop = a.first(type, 'HDop', 'HDp', 'EPH')
  const fewest = sats ? min(a.column(type, sats).values) : 99, worst = hdop ? max(a.column(type, hdop).values) : 0
  const text = `Min satellites: ${fewest}, Max HDop: ${Number(worst.toFixed(2))}`
  if (glitches > 0) return verdict('FAIL', `GPS glitch errors found (${glitches})\n${text}`)
  if (fewest < 5 || worst > 10) return verdict('FAIL', text)
  return fewest < 6 || worst > 3 ? verdict('WARN', text) : verdict('GOOD')
}
function thrust(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  if (!a.type('CTUN')) return unknown('No CTUN log data')
  if (!a.type('ATT')) return unknown('No ATT log data')
  const out = a.first('CTUN', 'ThO', 'ThrOut')
  if (!out) return unknown('Could not find throttle out column')
  const rate = a.first('CTUN', 'CRate', 'CRt')
  if (!rate) return unknown('Could not find climb rate column')
  const [throttle, climb] = a.columns('CTUN', out, rate) as [Column, Column]
  const [roll, pitch] = a.columns('ATT', 'Roll', 'Pitch') as [Column, Column]
  // ThrOut is 0 to 1000 and ThO 0 to 1
  const scale = out === 'ThO' && max(throttle.values) <= 1.5 ? 1000 : 1
  const high = throttle.values.map((v, i) => v * scale > 700 && Math.abs(near(roll, throttle.lines[i]!)) <= 20 && Math.abs(near(pitch, throttle.lines[i]!)) <= 20)
  let worst = verdict('GOOD')
  for (let i = 0; i < high.length; i++) {
    if (!high[i]) continue
    const start = i
    while (high[i]) i++
    if (i - start <= 50) continue
    const climbed = mean(climb.values.slice(start, i)), power = mean(throttle.values.slice(start, i)) * scale
    const text = `Avg climb rate ${climbed.toFixed(2)} cm/s for throttle avg ${Math.round(power)}`
    if (climbed < 50) return verdict('FAIL', text)
    if (climbed < 100) worst = verdict('WARN', text)
  }
  return worst
}
function compass(a: Analyzer): Verdict {
  let status: AnalysisStatus = 'GOOD', text = ''
  const raise = (s: 'WARN' | 'FAIL') => {
    if (status !== 'FAIL') status = s
  }
  const large = (o: readonly number[], where: string) => {
    const size = Math.hypot(...o)
    if (size <= 300) return
    raise(size > 500 ? 'FAIL' : 'WARN')
    text += `${size > 500 ? 'FAIL' : 'WARN'}: Large compass offset ${where} (X:${o[0]!.toFixed(2)}, Y:${o[1]!.toFixed(2)}, Z:${o[2]!.toFixed(2)})\n`
  }
  for (const axis of ['X', 'Y', 'Z']) if (!a.params.has(`COMPASS_OFS_${axis}`)) return verdict('FAIL', `'COMPASS_OFS_${axis}' not found`)
  large(['X', 'Y', 'Z'].map((x) => a.params.get(`COMPASS_OFS_${x}`)!), 'params')
  const type = a.type('MAG')
  if (!type) return verdict(status, `${text}No MAG data, unable to test mag_field interference`)
  const ofs = a.columns(type, 'OfsX', 'OfsY', 'OfsZ').map((c) => c.values)
  let most = [0, 0, 0]
  for (let i = 0; i < ofs[0]!.length; i++) {
    const o = ofs.map((c) => c[i]!)
    if (Math.hypot(...o) > Math.hypot(...most)) most = o
  }
  large(most, 'in MAG data')
  const mag = a.columns(type, 'MagX', 'MagY', 'MagZ').map((c) => c.values)
  const field = mag[0]!.map((_, i) => Math.hypot(...mag.map((c) => c[i]!)))
  const real = field.filter((f) => f > 0)
  if (real.length === 0) return verdict('FAIL', `${text}No valid mag data found`)
  const low = min(real), high = max(real), change = (high - low) / low
  const percent = `(${(change * 100).toFixed(2)}%)`
  if (change > 0.35) {
    raise('FAIL')
    text += `Large change in mag_field ${percent}\n`
  } else if (change > 0.25) {
    raise('WARN')
    text += `Moderate change in mag_field ${percent}\n`
  } else text += `mag_field interference within limits ${percent}\n`
  if (low < 120) text += `Min mag field length (${low.toFixed(2)}) < recommended (120.00)\n`
  if (high > 550) text += `Max mag field length (${high.toFixed(2)}) > recommended (550.00)\n`
  if (real.length < field.length) {
    raise('WARN')
    text += 'All zeros found in MAG X/Y/Z log data\n'
  }
  return verdict(status, text.trimEnd())
}
/** Modes in which the pilot or the vehicle may lean past the limit, or that say nothing of it. */
const FREE = new Set(['ACRO', 'SPORT', 'FLIP', 'AUTOTUNE', 'THROW', 'SYSTEMID', 'TURTLE', 'FLIPMODE', ''])
function lean(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  if (!a.type('ATT')) return unknown('No ATT log data')
  // ANGLE_MAX in centidegrees, ATC_ANGLE_MAX in degrees since 4.7
  const old = a.params.get('ANGLE_MAX')
  const limit = old !== undefined ? old / 100 : (a.params.get('ATC_ANGLE_MAX') ?? 45)
  const alt = a.type('CTUN') ? a.first('CTUN', 'BarAlt', 'BAlt', 'Alt') : undefined
  const height = alt ? a.column('CTUN', alt) : undefined
  let worst = { name: '', value: 0, line: 0 }
  const [roll, pitch] = a.columns('ATT', 'Roll', 'Pitch') as [Column, Column]
  for (const [i, m] of a.modes.entries()) {
    if (FREE.has(m.name)) continue
    for (const [name, c] of [['Roll', roll], ['Pitch', pitch]] as const) {
      for (let k = indexFrom(c, m.line), to = a.end(i); k < c.lines.length && c.lines[k]! <= to; k++) {
        const v = Math.abs(c.values[k]!)
        if (v <= limit + 10 || v <= Math.abs(worst.value)) continue
        if (height && height.lines.length > 0 && !(height.values[Math.max(0, indexFrom(height, c.lines[k]!) - 1)]! > 2)) continue
        worst = { name, value: c.values[k]!, line: c.lines[k]! }
      }
    }
  }
  return worst.name ? verdict('FAIL', `${worst.name} (${worst.value.toFixed(2)}, line ${worst.line}) > maximum lean angle (${limit.toFixed(2)})`) : verdict('GOOD')
}
const TUNE = { started: 30, success: 33, failed: 34 }
function autotune(a: Analyzer): Verdict {
  if (!a.copter) return verdict('NA')
  for (const t of ['EV', 'ATDE', 'ATUN']) if (!a.type(t)) return unknown(`No ${t} log data`)
  const seen = a.messages('EV').map((r) => ({ line: r.line, id: r.number('Id') })).filter((e) => e.id >= 30 && e.id <= 37)
  const tries: (typeof seen)[] = []
  for (const e of seen) {
    if (e.id === TUNE.started) tries.push([e])
    else tries.at(-1)?.push(e)
  }
  let status: AnalysisStatus = 'GOOD', text = ''
  for (const t of tries) {
    const ids = t.map((e) => e.id)
    status = ids.includes(TUNE.success) ? 'GOOD' : ids.includes(TUNE.failed) ? 'FAIL' : 'UNKNOWN'
    text += `${status === 'GOOD' ? '[+]' : status === 'FAIL' ? '[-]' : '[?]'} Autotune ${t[0]!.line}-${t.at(-1)!.line}\n`
  }
  return verdict(status, text.trimEnd())
}
function imuMatch(a: Analyzer): Verdict {
  const one = a.type('IMU'), two = a.type('IMU', 1)
  if (!one) return unknown('No IMU log data')
  if (!two) return verdict('NA', 'No IMU2')
  const read = (type: string) => a.messages(type).map((r) => ({ t: r.timeMs / 1000, v: [r.number('AccX'), r.number('AccY'), r.number('AccZ')] })).sort((p, q) => p.t - q.t)
  const first = read(one), second = read(two)
  const apart = [0, 0, 0]
  let k = 0, last = first[0]!.t, most = 0
  for (const { t, v } of first) {
    const dt = Math.min(t - last, 0.1)
    last = t
    while (k < second.length - 1 && second[k]!.t < t) k++
    const before = second[Math.max(0, k - 1)]!, after = second[k]!
    const other = Math.abs(after.t - t) < Math.abs(before.t - t) ? after : before
    for (let x = 0; x < 3; x++) apart[x]! += ((v[x]! - other.v[x]! - apart[x]!) * dt) / 5
    most = Math.max(most, Math.hypot(...apart))
  }
  const numbers = `(Mismatch: ${most.toFixed(2)}, WARN: 0.75, FAIL: 1.50)`
  return most > 0.75 ? verdict(most > 1.5 ? 'FAIL' : 'WARN', `Check vibration or accelerometer calibration. ${numbers}`) : verdict('GOOD', numbers)
}
/** ArduPilot itself writes NaN for a parameter without a default and, in CTUN.DSAlt, for no surface to follow (ArduCopter/Log.cpp). */
function* notANumber(a: Analyzer): Generator<number, Verdict> {
  const found = new Set<string>()
  let n = 0
  for (const r of a.log.records()) {
    if (++n % 50_000 === 0) yield n / a.log.count
    if (r.type === 'PARM') continue
    const { letters, fields, name } = r.format
    for (let i = 0; i < letters.length; i++) {
      const c = letters[i]
      if ((c === 'f' || c === 'd' || c === 'g') && Number.isNaN(r.numberAt(i)) && fields[i] !== 'DSAlt') found.add(`Found NaN in ${name}.${fields[i]}`)
    }
  }
  return found.size > 0 ? verdict('FAIL', [...found].join('\n')) : verdict('GOOD')
}
function parameters(a: Analyzer): Verdict {
  const bad = [...new Set(a.messages('PARM').filter((r) => r.has('Value') && Number.isNaN(r.number('Value'))).map((r) => `${(r.text('Name') ?? '').trim()} is NaN`))]
  if (a.copter) {
    // MAG_ENABLE is COMPASS_ENABLE and THR_MID went; what the log's firmware doesn't have isn't wrong with it
    const is = (name: string, ok: (v: number) => boolean, expecting: string) => {
      const v = a.params.get(name)
      if (v !== undefined && !ok(v)) bad.push(`${name} set to ${py(v)}, expecting ${expecting}`)
    }
    is('MAG_ENABLE', (v) => v === 1, '1')
    is('COMPASS_ENABLE', (v) => v === 1, '1')
    is('THR_MIN', (v) => v < 200, 'less than 200')
    is('THR_MID', (v) => v < 701, 'less than 701')
    is('THR_MID', (v) => v > 299, 'more than 299')
  }
  return bad.length > 0 ? verdict('FAIL', `Bad parameters found:\n${bad.join('\n')}`) : verdict('GOOD')
}
/** A straight line through points, with the deviation of its slope (numpy.polyfit with cov). */
function line(x: readonly number[], y: readonly number[]): { slope: number; deviation: number } {
  const mx = mean(x), my = mean(y)
  const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0), slope = x.reduce((s, v, i) => s + (v - mx) * (y[i]! - my), 0) / sxx
  const rest = y.reduce((s, v, i) => s + (v - my - slope * (x[i]! - mx)) ** 2, 0)
  return { slope, deviation: Math.sqrt(rest / (x.length - 2) / sxx) }
}
function opticalFlow(a: Analyzer): Verdict {
  // most vehicles have none, which isn't a fault
  if (!a.type('OF')) return verdict('NA', 'No OF log data')
  const scalers = ['X', 'Y'].map((x) => a.params.get(`FLOW_F${x}SCALER`))
  for (const [i, s] of scalers.entries()) if (s === undefined) return verdict('FAIL', `'FLOW_F${'XY'[i]}SCALER' not found`)
  if (!a.type('ATT')) return verdict('FAIL', 'FAIL: no attitude data')
  const flow = a.messages('OF').map((r) => ({ t: r.timeMs, q: r.number('Qual'), flow: [r.number('flowX'), r.number('flowY')], body: [r.number('bodyX'), r.number('bodyY')] }))
  const att = a.messages('ATT').map((r) => ({ t: r.timeMs, lean: [r.number('Roll'), r.number('Pitch')] }))
  const fits = []
  for (const [i, name] of ['roll', 'pitch'].entries()) {
    const leaning = att.filter((r) => Math.abs(r.lean[i]!) > 15)
    const during = leaning.length > 0 ? flow.filter((f) => f.t > leaning[0]!.t && f.t < leaning.at(-1)!.t) : []
    if (during.length <= 100) return verdict('FAIL', `FAIL: insufficient ${name} data points`)
    const good = during.filter((f) => Math.abs(f.body[i]!) > 0 && Math.abs(f.body[i]!) < 2 && f.q > 124)
    if (good.length < 3) return verdict('FAIL', `FAIL: insufficient ${name} data points`)
    fits.push(line(good.map((f) => f.body[i]!), good.map((f) => f.flow[i]!)))
  }
  const scale = fits.map((f, i) => Math.round(1000 * ((1 + 0.001 * scalers[i]!) / f.slope - 1)))
  const spread = fits.map((f) => Math.round(1000 * f.deviation))
  const deviations = `FLOW_FXSCALER 1STD = ${spread[0]}\nFLOW_FYSCALER 1STD = ${spread[1]}`
  if (fits.some((f) => f.deviation * 1000 > 5)) return verdict('FAIL', `FAIL: inaccurate fit - poor quality or insufficient data\n${deviations}`)
  if (scale.some((s) => Math.abs(s) > 200)) return verdict('FAIL', `FAIL: required scale factors are excessive\nFLOW_FXSCALER=${scale[0]}\nFLOW_FYSCALER=${scale[1]}`)
  return verdict('GOOD', `Set FLOW_FXSCALER to ${scale[0]}\nSet FLOW_FYSCALER to ${scale[1]}\n\n${deviations}`)
}

const TESTS: readonly (readonly [string, (a: Analyzer) => Verdict | Generator<number, Verdict>])[] = [
  ['Autotune', autotune], ['Brownout', brownout], ['Compass', compass], ['Dupe Log Data', dupes], ['Empty', empty], ['Event/Failsafe', events],
  ['GPS', gps], ['IMU Mismatch', imuMatch], ['Motor Balance', motorBalance], ['NaNs', notANumber], ['OpticalFlow', opticalFlow],
  ['Parameters', parameters], ['PM', performance], ['Pitch/Roll', lean], ['Thrust', thrust], ['VCC', vcc], ['Vibration', vibration],
]

export function* analyzeLog(log: DataLog, name: string, size: number): Generator<number, LogAnalysis> {
  if (log.kind === 'tlog') throw new Error('The analysis is of dataflash logs, not telemetry logs')
  const a = new Analyzer(log)
  const tests: LogAnalysis['tests'] = []
  for (const [i, [title, run]] of TESTS.entries()) {
    yield i / TESTS.length
    let v: Verdict
    try {
      const r = run(a)
      v = 'next' in r ? yield* r : r
    } catch (e) {
      v = unknown((e as Error).message)
    }
    tests.push({ name: title, ...v })
  }
  const ms = log.count > 0 ? lastTime(log) : 0
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0')
  const texts = [...log.of('MSG')].slice(0, 50).map((r) => r.text('Message') ?? r.text('Msg') ?? '')
  const hardware = texts.find((t) => /^(PX4|ChibiOS)[: ]/.test(t)) ?? texts.find((t) => / [0-9A-F]{8} [0-9A-F]{8}/.test(t))
  const ram = [...log.of('PM')].at(-1)?.number('Mem')
  const facts = [
    { name: 'Log size', value: `${(size / 1024 / 1024).toFixed(2)}mb (${log.count} lines)` },
    { name: 'Log duration', value: `${Math.trunc(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}` },
    { name: 'Vehicle Type', value: a.vehicle + (a.frame ? ` (${a.frame})` : '') },
    { name: 'Firmware Version', value: a.version },
    { name: 'Hardware', value: hardware ?? '' },
    { name: 'Free RAM', value: ram !== undefined && ram > 0 ? String(ram) : '' },
  ]
  const text = ['', `Dataflash log analysis report for file: ${name}`, '', ...facts.map((f) => `${f.name}: ${f.value}`), '', '', 'Test Results:']
  for (const t of tests) {
    if (t.status === 'NA') continue
    const [first = '', ...rest] = t.message.split('\n')
    text.push(`  ${t.name.padStart(20)}:  ${t.status.padEnd(11)}${first}`.trimEnd(), ...rest.map((l) => `  ${''.padStart(29)}     ${l}`.trimEnd()))
  }
  return { facts, tests, text: text.join('\n') + '\n' }
}
function lastTime(log: DataLog): number {
  let first = NaN, last = 0
  const types = log.select('ATT', 'IMU', 'CTUN', 'GPS')
  if (!types) return 0
  for (const r of log.records(types)) {
    const t = r.timeMs
    if (Number.isNaN(first)) first = t
    if (t > last) last = t
  }
  return last - first
}
