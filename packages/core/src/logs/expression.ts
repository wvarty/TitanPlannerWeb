/**
 * The expressions of TP's graph files and of its graph box: "sqrt(MAG.MagX**2+MAG.MagY**2)", "delta(GPS.Alt,'a',GPS.TimeUS)".
 * TP runs them in IronPython with mavextra.py and rotmat.py beside it; this is the part of Python they use, and no more, so
 * an expression from a file can do nothing but sums. A value is worked out at each message of a type it names, from the last
 * of the others.
 */
import type { DataLog, LogRecord } from './format.ts'
import { DECLINATION, INCLINATION, INTENSITY } from './generated/mag-tables.ts'
import { paramValues } from './query.ts'
import { SeriesBuilder, type Series } from './series.ts'

type Value = number | string | boolean | null | Vec | LogRecord | readonly Value[]
interface Vec { x: number; y: number; z: number }
type Row = readonly [number, number, number]
type Matrix = readonly [Row, Row, Row]

interface State {
  now: LogRecord
  messages: Map<string, LogRecord>
  params: () => ReadonlyMap<string, number>
  lowpass: Map<string, number>
  diff: Map<string, number>
  delta: Map<string, [value: number, time: number, result: number]>
  firstFix: LogRecord | undefined
  earthField: Vec | undefined
}
type Eval = (s: State) => Value

/** It can't be worked out at this message: a type that hasn't come yet, or a field that isn't there. */
class NotYet extends Error {}

const num = (v: Value): number => {
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  throw new NotYet('not a number')
}
const rec = (v: Value): LogRecord => {
  if (v !== null && typeof v === 'object' && 'format' in v) return v
  throw new NotYet('not a message')
}
const f = (r: LogRecord, name: string): number => {
  const x = r.number(name)
  if (!r.has(name)) throw new NotYet(`${r.type} has no ${name}`)
  return x
}
const vec = (x: number, y: number, z: number): Vec => ({ x, y, z })
const rad = (x: number) => (x * Math.PI) / 180
const deg = (x: number) => (x * 180) / Math.PI

/** rotmat.py Matrix3.from_euler, in radians */
function fromEuler(roll: number, pitch: number, yaw: number): Matrix {
  const [cp, sp, sr, cr, sy, cy] = [Math.cos(pitch), Math.sin(pitch), Math.sin(roll), Math.cos(roll), Math.sin(yaw), Math.cos(yaw)]
  return [
    [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy],
    [cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy],
    [-sp, sr * cp, cr * cp],
  ]
}
const times = (m: Matrix, v: Vec): Vec => {
  const row = (r: Row) => r[0] * v.x + r[1] * v.y + r[2] * v.z
  return vec(row(m[0]), row(m[1]), row(m[2]))
}
const transposed = (m: Matrix): Matrix => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]]
const attitude = (a: LogRecord): [number, number, number] =>
  a.has('roll') ? [f(a, 'roll'), f(a, 'pitch'), f(a, 'yaw')] : [rad(f(a, 'Roll')), rad(f(a, 'Pitch')), rad(f(a, 'Yaw'))]

function interpolate(table: readonly (readonly number[])[], lat: number, lng: number): number {
  const [south, west] = [Math.floor(lat / 10) * 10, Math.floor(lng / 10) * 10]
  const [i, j] = [(south + 90) / 10, (west + 180) / 10]
  const at = (a: number, b: number) => table[a]?.[b] ?? NaN
  const across = (a: number) => ((lng - west) / 10) * (at(a, j + 1) - at(a, j)) + at(a, j)
  return ((lat - south) / 10) * (across(i + 1) - across(i)) + across(i)
}
/** Declination and inclination in degrees, strength in gauss; undefined off the table. mavextra.get_mag_field_ef */
export function magneticField(lat: number, lng: number): { declination: number; inclination: number; intensity: number } | undefined {
  if (!(lat >= -90 && lat < 90 && lng >= -180 && lng < 180)) return undefined
  return { declination: interpolate(DECLINATION, lat, lng), inclination: interpolate(INCLINATION, lat, lng), intensity: interpolate(INTENSITY, lat, lng) }
}
/** From the first fix, as in mavextra.py: a log's field changes less than its compass is wrong by. */
function earthField(s: State, gps: LogRecord): Vec | undefined {
  if (s.earthField) return s.earthField
  const old = gps.has('fix_type')
  if (f(gps, old ? 'fix_type' : 'Status') < 3) return undefined
  const m = old ? magneticField(f(gps, 'lat') * 1e-7, f(gps, 'lon') * 1e-7) : magneticField(f(gps, 'Lat'), f(gps, 'Lng'))
  return m && (s.earthField = times(fromEuler(0, -rad(m.inclination), rad(m.declination)), vec(m.intensity * 1000, 0, 0)))
}
/** The heading of a compass held level by the attitude, without the declination. */
function levelHeading(mag: Vec, att: LogRecord): number {
  const c = fromEuler(...attitude(att))[2]
  const y = mag.y * c[2] - mag.z * c[1]
  const x = mag.x * (1 - c[0] * c[0]) - c[0] * (mag.y * c[1] + mag.z * c[2])
  return deg(Math.atan2(-y, x))
}
const positive = (heading: number) => (heading < 0 ? heading + 360 : heading)
const ZERO = vec(0, 0, 0)

/** degrees, and meters where it has them */
function place(r: LogRecord): [lat: number, lng: number, alt: number] {
  if (r.has('Lat')) return [f(r, 'Lat'), f(r, 'Lng'), f(r, 'Alt')]
  // GPS_RAW_INT and the others in 1e-7 degrees; the old GPS_RAW was in degrees
  const k = r.has('cog') || Math.abs(f(r, 'lat')) > 180 || Math.abs(f(r, 'lon')) > 180 ? 1e-7 : 1
  return [f(r, 'lat') * k, f(r, 'lon') * k, f(r, 'alt') * 0.001]
}
function ground(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const [la, lb, oa, ob] = [rad(aLat), rad(bLat), rad(aLng), rad(bLng)]
  const a = Math.sin(0.5 * (lb - la)) ** 2 + Math.sin(0.5 * (ob - oa)) ** 2 * Math.cos(la) * Math.cos(lb)
  return 6371 * 1000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
function distanceTwo(a: LogRecord, b: LogRecord, horizontal = true): number {
  const [p, q] = [place(a), place(b)]
  const d = ground(p[0], p[1], q[0], q[1])
  return horizontal ? d : Math.hypot(d, q[2] - p[2])
}
function delta(s: State, value: number, key: string, us?: number): number {
  const now = us === undefined ? s.now.timeMs / 1000 : us * 1e-6
  const last = s.delta.get(key)
  if (last?.[1] === now) return last[2]
  const result = last ? (value - last[0]) / (now - last[1]) : 0
  s.delta.set(key, [value, now, result])
  return result
}
/** An offset given as a tuple replaces the one the log was made with. */
function magOf(r: LogRecord, offsets?: LogRecord, ofs?: readonly Value[]): Vec {
  const m = vec(f(r, 'xmag'), f(r, 'ymag'), f(r, 'zmag'))
  if (!offsets || !ofs) return m
  return vec(m.x + num(ofs[0]!) - f(offsets, 'mag_ofs_x'), m.y + num(ofs[1]!) - f(offsets, 'mag_ofs_y'), m.z + num(ofs[2]!) - f(offsets, 'mag_ofs_z'))
}
const magDf = (r: LogRecord): Vec => vec(f(r, 'MagX'), f(r, 'MagY'), f(r, 'MagZ'))
const tuple = (v: Value | undefined): readonly Value[] | undefined => (Array.isArray(v) ? (v as readonly Value[]) : undefined)
const declinationOf = (s: State, v: Value | undefined): number => (v === undefined || v === null ? deg(s.params().get('COMPASS_DEC') ?? 0) : num(v))
function expectedMag(s: State, gps: LogRecord, roll: number, pitch: number, yaw: number): Vec {
  const field = earthField(s, gps)
  return field ? times(transposed(fromEuler(roll, pitch, yaw)), field) : ZERO
}

type Fn = (s: State, a: readonly Value[], named: Readonly<Record<string, Value>>) => Value
const math = (g: (...x: number[]) => number): Fn => (_s, a) => g(...a.map(num))
const FUNCTIONS: Readonly<Record<string, Fn>> = {
  degrees: math(deg), radians: math(rad), sqrt: math(Math.sqrt), sin: math(Math.sin), cos: math(Math.cos), tan: math(Math.tan),
  asin: math(Math.asin), acos: math(Math.acos), atan: math(Math.atan), atan2: math(Math.atan2), pow: math(Math.pow), abs: math(Math.abs),
  fabs: math(Math.abs), exp: math(Math.exp), log10: math(Math.log10), floor: math(Math.floor), ceil: math(Math.ceil), int: math(Math.trunc),
  float: math((x) => x), min: math(Math.min), max: math(Math.max), log: math((x, base) => (base === undefined ? Math.log(x) : Math.log(x) / Math.log(base))),
  kmh: math((x) => x * 3.6),
  wrap_360: math((x) => (x > 360 ? x - 360 : x < 0 ? x + 360 : x)),
  wrap_180: math((x) => (x > 180 ? x - 360 : x < -180 ? x + 360 : x)),
  angle_diff: math((a, b) => {
    const d = a - b
    return d > 180 ? d - 360 : d < -180 ? d + 360 : d
  }),
  lowpass: (s, [v, key, factor]) => {
    const k = String(key)
    const was = s.lowpass.get(k)
    const now = was === undefined ? num(v!) : num(factor!) * was + (1 - num(factor!)) * num(v!)
    s.lowpass.set(k, now)
    return now
  },
  diff: (s, [v, key]) => {
    const was = s.diff.get(String(key))
    s.diff.set(String(key), num(v!))
    return was === undefined ? 0 : num(v!) - was
  },
  delta: (s, [v, key, us], named) => delta(s, num(v!), String(key), us === undefined && named['tusec'] === undefined ? undefined : num(us ?? named['tusec']!)),
  altitude: (s, [p, pressure, temperature]) => {
    const ground = pressure === undefined ? s.params().get('GND_ABS_PRESS') : num(pressure)
    if (ground === undefined) return 0
    const t = temperature === undefined ? (s.params().get('GND_TEMP') ?? 0) : num(temperature)
    return Math.log(ground / (f(rec(p!), 'press_abs') * 100)) * (t + 273.15) * 29271.267 * 0.001
  },
  mag_field: (_s, [r, offsets, ofs]) => {
    const m = magOf(rec(r!), offsets ? rec(offsets) : undefined, tuple(ofs))
    return Math.hypot(m.x, m.y, m.z)
  },
  mag_heading: (s, [r, att, declination, offsets, ofs], named) =>
    positive(levelHeading(magOf(rec(r!), offsets ? rec(offsets) : undefined, tuple(ofs)), rec(att!)) + declinationOf(s, declination ?? named['declination'])),
  mag_heading_df: (s, [m, att, declination, ofs, diagonals, offdiagonals], named) => {
    const r = rec(m!)
    let mag = magDf(r)
    const o = tuple(ofs ?? named['ofs'])?.map(num)
    if (o) {
      const [a, b, c] = (tuple(diagonals ?? named['diagonals'])?.map(num) ?? [1, 1, 1]) as [number, number, number]
      const [d, e, g] = (tuple(offdiagonals ?? named['offdiagonals'])?.map(num) ?? [0, 0, 0]) as [number, number, number]
      mag = times([[a, d, e], [d, b, g], [e, g, c]], vec(mag.x + o[0]! - f(r, 'OfsX'), mag.y + o[1]! - f(r, 'OfsY'), mag.z + o[2]! - f(r, 'OfsZ')))
    }
    return positive(levelHeading(mag, rec(att!)) + declinationOf(s, declination ?? named['declination']))
  },
  gravity: (_s, [v, offsets, ofs, mul]) => {
    const r = rec(v!)
    let a = r.has('xacc') ? ['xacc', 'yacc', 'zacc'].map((n) => (f(r, n) * 9.81) / 1000) : ['AccX', 'AccY', 'AccZ'].map((n) => f(r, n))
    const o = tuple(ofs)?.map(num)
    if (offsets && o) {
      const m = tuple(mul)?.map(num) ?? [1, 1, 1]
      a = a.map((x, i) => (x + f(rec(offsets), `accel_cal_${'xyz'[i]}`) - o[i]!) * m[i]!)
    }
    return Math.hypot(...a)
  },
  distance_two: (_s, [a, b, horizontal], named) => distanceTwo(rec(a!), rec(b!), (horizontal ?? named['horizontal']) !== false),
  distance_from: (_s, [r, lat, lng]) => {
    const [a, b] = place(rec(r!))
    return ground(a, b, num(lat!), num(lng!))
  },
  distance_home: (s, [v]) => {
    const r = rec(v!)
    if ((r.has('fix_type') && f(r, 'fix_type') < 2) || (r.has('Status') && f(r, 'Status') < 2)) return 0
    if (!s.firstFix) {
      s.firstFix = r
      return 0
    }
    return distanceTwo(r, s.firstFix)
  },
  earth_accel_df: (_s, [imu, att]) => {
    const r = rec(imu!)
    return times(fromEuler(...attitude(rec(att!))), vec(f(r, 'AccX'), f(r, 'AccY'), f(r, 'AccZ')))
  },
  gps_velocity_df: (_s, [g]) => {
    const r = rec(g!)
    return vec(f(r, 'Spd') * Math.cos(rad(f(r, 'GCrs'))), f(r, 'Spd') * Math.sin(rad(f(r, 'GCrs'))), f(r, 'VZ'))
  },
  expected_mag: (s, [gps, att, ...adjust]) => {
    const [r, p, y] = attitude(rec(att!))
    const [dr, dp, dy] = [0, 1, 2].map((i) => rad(adjust[i] === undefined ? 0 : num(adjust[i]))) as [number, number, number]
    return expectedMag(s, rec(gps!), r + dr, p + dp, y + dy)
  },
  // TP's mag_yaw reads a declination nothing sets, so this preset only throws there
  expected_mag_yaw: (s, [gps, att, mag]) => {
    const g = rec(gps!)
    const field = earthField(s, g)
    if (!field) return ZERO
    const [r, p] = attitude(rec(att!))
    return expectedMag(s, g, r, p, rad(positive(levelHeading(magDf(rec(mag!)), rec(att!)) + deg(Math.atan2(field.y, field.x)))))
  },
  earth_field_error: (s, [gps, nkf]) => {
    const field = earthField(s, rec(gps!))
    const r = rec(nkf!)
    return field ? vec(f(r, 'MN') - field.x, f(r, 'ME') - field.y, f(r, 'MD') - field.z) : ZERO
  },
  sim_body_rates: (s, [v]) => {
    const r = rec(v!)
    const rate = (n: string, key: string) => rad(delta(s, f(r, n), key, f(r, 'TimeUS')))
    const [dr, dp, dy] = [rate('Roll', 'sbr'), rate('Pitch', 'sbp'), rate('Yaw', 'sby')]
    const [phi, theta] = [rad(f(r, 'Roll')), rad(f(r, 'Pitch'))]
    return vec(dr - dy * Math.sin(theta), Math.cos(phi) * dp + Math.sin(phi) * dy * Math.cos(theta), Math.cos(phi) * dy * Math.cos(theta) - Math.sin(phi) * dp)
  },
}
export const expressionFunctions = (): string[] => Object.keys(FUNCTIONS)

type Token = { kind: 'num' | 'name' | 'str' | 'op'; text: string; at: number }
function tokenize(text: string): Token[] {
  const out: Token[] = []
  const re = /\s*(?:(0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([a-z_]\w*)|('[^']*'|"[^"]*")|(\*\*|\/\/|<<|>>|[<>=!]=|[-+*/%()[\].,<>&|^~=]))/iy
  let at = 0
  while (text.slice(at).trim() !== '') {
    re.lastIndex = at
    const m = re.exec(text)
    if (!m) throw new SyntaxError(`"${text.slice(at).trim().slice(0, 12)}" is not understood`)
    const kind = m[1] !== undefined ? 'num' : m[2] !== undefined ? 'name' : m[3] !== undefined ? 'str' : 'op'
    out.push({ kind, text: (m[1] ?? m[2] ?? m[3] ?? m[4])!, at })
    at = re.lastIndex
  }
  return out
}

const mod = (a: number, b: number) => a - Math.floor(a / b) * b
const BINARY: readonly Readonly<Record<string, (a: number, b: number) => number | boolean>>[] = [
  { '|': (a, b) => Number(BigInt.asIntN(64, BigInt(a) | BigInt(b))) },
  { '^': (a, b) => Number(BigInt(a) ^ BigInt(b)) },
  { '&': (a, b) => Number(BigInt(a) & BigInt(b)) },
  { '<<': (a, b) => a * 2 ** b, '>>': (a, b) => Math.floor(a / 2 ** b) },
  { '+': (a, b) => a + b, '-': (a, b) => a - b },
  { '*': (a, b) => a * b, '/': (a, b) => a / b, '//': (a, b) => Math.floor(a / b), '%': mod },
]
const COMPARE: Readonly<Record<string, (a: Value, b: Value) => boolean>> = {
  '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => num(a) < num(b), '>': (a, b) => num(a) > num(b),
  '<=': (a, b) => num(a) <= num(b), '>=': (a, b) => num(a) >= num(b),
}
const truthy = (v: Value): boolean => v !== 0 && v !== false && v !== null && v !== ''

class Parser {
  readonly #t: Token[]
  readonly types = new Set<string>()
  #i = 0
  #depth = 0
  constructor(text: string) {
    this.#t = tokenize(text)
  }
  #is(text: string): boolean {
    const t = this.#t[this.#i]
    return t !== undefined && t.kind !== 'str' && t.text === text
  }
  #take(text: string): boolean {
    if (!this.#is(text)) return false
    this.#i++
    return true
  }
  #need(text: string): void {
    if (!this.#take(text)) throw new SyntaxError(`"${text}" is missing${this.#t[this.#i] ? ` before "${this.#t[this.#i]!.text}"` : ' at the end'}`)
  }
  whole(): Eval {
    const e = this.#test()
    if (this.#t[this.#i]) throw new SyntaxError(`"${this.#t[this.#i]!.text}" is not expected there`)
    return e
  }
  #test(): Eval {
    if (++this.#depth > 100) throw new SyntaxError('That is nested too deep')
    const value = this.#or()
    this.#depth--
    if (!this.#take('if')) return value
    const when = this.#or()
    this.#need('else')
    const other = this.#test()
    return (s) => (truthy(when(s)) ? value(s) : other(s))
  }
  #or(): Eval {
    let a = this.#and()
    while (this.#take('or')) {
      const [l, r] = [a, this.#and()]
      a = (s) => {
        const v = l(s)
        return truthy(v) ? v : r(s)
      }
    }
    return a
  }
  #and(): Eval {
    let a = this.#not()
    while (this.#take('and')) {
      const [l, r] = [a, this.#not()]
      a = (s) => {
        const v = l(s)
        return truthy(v) ? r(s) : v
      }
    }
    return a
  }
  #not(): Eval {
    if (!this.#take('not')) return this.#compare()
    const a = this.#not()
    return (s) => !truthy(a(s))
  }
  #compare(): Eval {
    const first = this.#binary(0)
    const rest: [(a: Value, b: Value) => boolean, Eval][] = []
    for (let op = COMPARE[this.#t[this.#i]?.text ?? '']; op; op = COMPARE[this.#t[this.#i]?.text ?? '']) {
      this.#i++
      rest.push([op, this.#binary(0)])
    }
    if (rest.length === 0) return first
    return (s) => {
      let a = first(s)
      for (const [op, next] of rest) {
        const b = next(s)
        if (!op(a, b)) return false
        a = b
      }
      return true
    }
  }
  #binary(level: number): Eval {
    const ops = BINARY[level]
    if (!ops) return this.#unary()
    let a = this.#binary(level + 1)
    for (;;) {
      const t = this.#t[this.#i]
      const op = t?.kind === 'op' && Object.hasOwn(ops, t.text) ? ops[t.text] : undefined
      if (!op) return a
      this.#i++
      const [l, r] = [a, this.#binary(level + 1)]
      a = (s) => op(num(l(s)), num(r(s)))
    }
  }
  #unary(): Eval {
    if (this.#take('-')) {
      const a = this.#unary()
      return (s) => -num(a(s))
    }
    if (this.#take('+')) return this.#unary()
    if (this.#take('~')) {
      const a = this.#unary()
      return (s) => -num(a(s)) - 1
    }
    const base = this.#postfix()
    if (!this.#take('**')) return base
    // it binds to the right, and tighter than a minus before it
    const power = this.#unary()
    return (s) => num(base(s)) ** num(power(s))
  }
  #list(end: string): { args: Eval[]; named: Record<string, Eval> } {
    const args: Eval[] = []
    const named: Record<string, Eval> = {}
    while (!this.#take(end)) {
      const next = this.#t[this.#i + 1]
      if (this.#t[this.#i]?.kind === 'name' && next?.kind === 'op' && next.text === '=') {
        const name = this.#t[this.#i]!.text
        this.#i += 2
        named[name] = this.#test()
      } else args.push(this.#test())
      if (!this.#is(end)) this.#need(',')
    }
    return { args, named }
  }
  #postfix(): Eval {
    let e = this.#atom()
    for (;;) {
      if (this.#take('.')) {
        const t = this.#t[this.#i++]
        if (t?.kind !== 'name') throw new SyntaxError('A field is missing after "."')
        const of = e
        const name = t.text
        e = (s) => attribute(of(s), name)
      } else if (this.#take('[')) {
        const of = e
        const at = this.#test()
        this.#need(']')
        e = (s) => {
          const list = of(s)
          const i = num(at(s))
          const v = Array.isArray(list) ? (list as readonly Value[])[i < 0 ? list.length + i : i] : undefined
          if (v === undefined) throw new NotYet('no such element')
          return v
        }
      } else return e
    }
  }
  #atom(): Eval {
    const t = this.#t[this.#i++]
    if (!t) throw new SyntaxError('Something is missing at the end')
    if (t.kind === 'num') {
      const n = Number(t.text)
      return () => n
    }
    if (t.kind === 'str') {
      const text = t.text.slice(1, -1)
      return () => text
    }
    if (t.kind === 'op') {
      if (t.text !== '(') throw new SyntaxError(`"${t.text}" is not expected there`)
      const { args } = this.#list(')')
      if (args.length === 1 && this.#t[this.#i - 2]?.text !== ',') return args[0]!
      return (s) => args.map((a) => a(s))
    }
    if (this.#take('(')) {
      const fn = Object.hasOwn(FUNCTIONS, t.text) ? FUNCTIONS[t.text]! : undefined
      if (!fn) throw new SyntaxError(`There is no function ${t.text}`)
      const { args, named } = this.#list(')')
      const names = Object.entries(named)
      return (s) => fn(s, args.map((a) => a(s)), Object.fromEntries(names.map(([k, v]) => [k, v(s)])))
    }
    if (t.text === 'pi') return () => Math.PI
    if (t.text === 'True' || t.text === 'False' || t.text === 'None') {
      const v = t.text === 'None' ? null : t.text === 'True'
      return () => v
    }
    if (!/^[A-Z]/.test(t.text)) throw new SyntaxError(`"${t.text}" is neither a message nor a function`)
    let type = t.text
    // "IMU[1]" is an instance, "RFND.Dist[0]" an element
    const index = this.#t[this.#i + 1]
    if (this.#is('[') && index?.kind === 'num' && this.#t[this.#i + 2]?.text === ']') {
      type = `${type}[${index.text}]`
      this.#i += 3
    }
    this.types.add(type)
    return (s) => {
      const r = s.messages.get(type)
      if (!r) throw new NotYet(`no ${type} yet`)
      return r
    }
  }
}
function attribute(v: Value, name: string): Value {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new NotYet('it has no fields')
  if ('format' in v) {
    const x = (v as LogRecord).value(name)
    if (x === undefined) {
      const items = (v as LogRecord).format.fields.flatMap((n, i) => (n.startsWith(`${name}[`) ? [(v as LogRecord).numberAt(i)] : []))
      if (items.length > 0) return items
      throw new NotYet(`${(v as LogRecord).type} has no ${name}`)
    }
    return typeof x === 'bigint' ? Number(x) : x instanceof Int16Array ? Array.from(x) : (x as Value)
  }
  if (name === 'x' || name === 'y' || name === 'z') return (v as Vec)[name]
  throw new NotYet(`it has no ${name}`)
}

export interface Expression {
  text: string
  /** the types it names, "IMU" or "IMU[1]" */
  types: readonly string[]
  readonly run: (s: State) => Value
}
/** Throws a SyntaxError that says what is wrong. "{...}" at the end is the condition under which it is drawn. */
export function parseExpression(text: string): Expression {
  const m = /^(.*?)\{(.*)\}\s*$/s.exec(text)
  const p = new Parser(m?.[1] ?? text)
  const value = p.whole()
  const types = new Set(p.types)
  let run = value
  if (m) {
    const c = new Parser(m[2]!)
    const when = c.whole()
    for (const t of c.types) types.add(t)
    run = (s) => {
      if (!truthy(when(s))) throw new NotYet('not now')
      return value(s)
    }
  }
  return { text: text.trim(), types: [...types], run }
}

/**
 * The type as the log has it. Without an index, the first of several instances: TP mixes them all into one line, which jumps
 * between them.
 */
export function resolveType(log: DataLog, name: string): string | undefined {
  if (name.includes('[')) return log.select(name) && !log.of(name)[Symbol.iterator]().next().done ? name : undefined
  if (log.counts.has(name)) {
    const instances = log.hasInstances(name) ? log.instances.get(name) : undefined
    return instances?.length ? `${name}[${instances[0]}]` : name
  }
  // "IMU2" of the logs from before instances
  const m = /^(.*[^\d])([2-9])$/.exec(name)
  return m && log.hasInstances(m[1]!) && log.instances.get(m[1]!)?.includes(String(Number(m[2]) - 1)) ? `${m[1]}[${Number(m[2]) - 1}]` : undefined
}

const STEP = 5000
export function* expressionSeries(log: DataLog, e: Expression): Generator<number, Series> {
  if (e.types.length === 0) throw new Error('The expression names no message of the log')
  const names = new Map<string, string[]>()
  const selectors: string[] = []
  for (const t of e.types) {
    const real = resolveType(log, t)
    if (!real) throw new Error(`The log has no ${t} messages`)
    selectors.push(real)
    names.set(real, [...(names.get(real) ?? []), t])
  }
  let params: Map<string, number> | undefined
  const b = new SeriesBuilder()
  const s: State = {
    now: undefined as unknown as LogRecord, messages: new Map(), params: () => (params ??= paramValues(log)),
    // of this graph only: mavextra.py keeps them from one to the next
    lowpass: new Map(), diff: new Map(), delta: new Map(), firstFix: undefined, earthField: undefined,
  }
  let last = ''
  let n = 0
  let time = 0
  for (const r of log.records(log.select(...selectors))) {
    const mine = names.get(r.type) ?? names.get(`${r.type}[${r.instance}]`)
    if (mine) {
      s.now = r
      for (const t of mine) s.messages.set(t, r)
      if (!Number.isNaN(r.timeMs)) time = r.timeMs
      try {
        const v = e.run(s)
        if (typeof v === 'number' || typeof v === 'boolean') b.push(r.line, time, Number(v))
        else throw new NotYet('its value is not a number')
      } catch (x) {
        if (!(x instanceof NotYet) && !(x instanceof RangeError)) throw x
        last = x.message
      }
    }
    if (++n % STEP === 0) yield r.line / log.count
  }
  if (b.count === 0) throw new Error(`Nothing to draw: ${last || 'no such messages'}`)
  return b.done()
}
