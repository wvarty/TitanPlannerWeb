/** What a log says of its flight: time in the air, distance, farthest from home. TP Utilities/LogSummary.cs and FlightTotals.cs, as the UAV Log Viewer counts them. */
import { MAV_TYPE } from '../mavlink/generated/enums.ts'
import { SeriesBuilder } from './series.ts'
import type { DataLog } from './format.ts'
import { logModes, logPhotos, thin } from './query.ts'

/** in the air: armed, with more throttle (%) or ground speed (m/s) than this */
const FLYING_THROTTLE = 12
const FLYING_SPEED = 3
/** slower is standing still: noise of the GPS and no distance. ArduPilot's OSD has the same. */
const STANDING_STILL = 0.178
/** a longer gap isn't counted as flown at the speed before it, ms */
const MOST_GAP = 10_000
/** a position this far from home is a glitch, m */
const MOST_FROM_HOME = 500_000
const EARTH_RADIUS = 6_371_008.8
/** latitude and longitude are this close to 0 before there is a fix */
const NO_FIX = 0.01

export interface Values { times: number[]; values: number[] }
export interface FlightPoint { time: number; lat: number; lng: number }
export interface Flight {
  /** each change; none when the log doesn't say, which is taken for a flight */
  armed: { time: number; armed: boolean }[]
  speed?: Values | undefined
  throttle: Values[]
  track: FlightPoint[]
}
/** seconds and meters; null where the log doesn't have what it takes */
export interface FlightTotals { airTime: number | null; distance: number | null; mostAway: number | null }

export function groundDistance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}
function reader(s: Values): (time: number) => number {
  let at = -1
  return (time) => {
    while (at + 1 < s.times.length && s.times[at + 1]! <= time) at++
    return at >= 0 && time - s.times[at]! <= MOST_GAP ? s.values[at]! : 0
  }
}
/** which change holds at a time; -1 while disarmed */
function arming(changes: Flight['armed']): (time: number) => number {
  let at = -1
  return (time) => {
    if (changes.length === 0) return 0
    while (at + 1 < changes.length && changes[at + 1]!.time <= time) at++
    return at >= 0 && changes[at]!.armed ? at : -1
  }
}
export function flightTotals(f: Flight): FlightTotals {
  const out: FlightTotals = { airTime: null, distance: null, mostAway: null }
  const series = [f.speed, ...f.throttle].filter((s): s is Values => s !== undefined && s.times.length > 0)
  if (series.length > 0) {
    const times = Float64Array.from(series.flatMap((s) => s.times)).sort()
    const armed = arming(f.armed)
    const speed = f.speed ? reader(f.speed) : () => 0
    const throttle = f.throttle.map(reader)
    let [air, distance] = [0, 0]
    for (let i = 0; i + 1 < times.length; i++) {
      const t = times[i]!
      const v = speed(t)
      let percent = 0
      for (const r of throttle) percent = Math.max(percent, r(t))
      if (armed(t) < 0) continue
      const seconds = Math.min(times[i + 1]! - t, MOST_GAP) / 1000
      if (percent > FLYING_THROTTLE || v > FLYING_SPEED) air += seconds
      if (v >= STANDING_STILL) distance += v * seconds
    }
    out.airTime = air
    if (f.speed && f.speed.times.length > 0) out.distance = distance
  }
  if (f.track.length > 0) {
    // home is where it was armed, as ArduPilot sets it
    const armed = arming(f.armed)
    let last = -1
    let home = f.track[0]!
    let most = 0
    for (const p of f.track) {
      const now = armed(p.time)
      if (now < 0) continue
      if (now !== last) {
        last = now
        home = p
      }
      const away = groundDistance(home, p)
      if (away < MOST_FROM_HOME) most = Math.max(most, away)
    }
    out.mostAway = most
  }
  return out
}

export interface LogSummary extends FlightTotals {
  /** ms since 1970; null for a log without a clock */
  date: number | null
  /** seconds */
  duration: number
  sysid: number | null
  /** MAV_TYPE's name, of a telemetry log; "ArduCopter" and so on of a dataflash one */
  vehicle: string
  home: { lat: number; lng: number } | null
  photos: number
  /** for its little map: latitude, longitude and the mode, an index into `modes` */
  track: [lat: number, lng: number, mode: number][]
  modes: string[]
}

const VEHICLES = new Set([1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 28, 29, 35])
const GROUND_STATION = 6
const LONGEST_LOG = 8_640_000_000
const TRACK_POINTS = 400
/** from 2000 to 2100: a log made without a clock has any other */
const sound = (ms: number) => (ms > 946_684_800_000 && ms < 4_102_444_800_000 ? ms : null)

export function summarizeLog(log: DataLog): LogSummary {
  const s = log.kind === 'tlog' ? telemetry(log) : dataflash(log)
  const { flight } = s
  const fixes = flight.track.filter((p) => Math.abs(p.lat) > NO_FIX || Math.abs(p.lng) > NO_FIX)
  const armedAt = flight.armed.find((a) => a.armed)?.time ?? Infinity
  const home = fixes[Math.max(0, fixes.findIndex((p) => p.time >= armedAt))]
  const changes = logModes(log)
  const modes = [...new Set(changes.map((m) => m.name))]
  let at = -1
  const track = thin(fixes, TRACK_POINTS).map((p): [number, number, number] => {
    while (at + 1 < changes.length && changes[at + 1]!.timeMs <= p.time) at++
    return [p.lat, p.lng, at < 0 ? -1 : modes.indexOf(changes[at]!.name)]
  })
  return { date: s.date, duration: s.duration, sysid: s.sysid, vehicle: s.vehicle, photos: logPhotos(log).length, ...flightTotals(flight), home: home ? { lat: home.lat, lng: home.lng } : null, track, modes }
}
interface Read { date: number | null; duration: number; sysid: number | null; vehicle: string; flight: Flight }

const values = (): Values => ({ times: [], values: [] })
function add(s: Values, time: number, value: number): void {
  s.times.push(time)
  s.values.push(value)
}
function addArmed(f: Flight, time: number, armed: boolean): void {
  if (f.armed.length === 0 || f.armed.at(-1)!.armed !== armed) f.armed.push({ time, armed })
}

function telemetry(log: DataLog): Read {
  const flight: Flight = { armed: [], throttle: [], track: [] }
  interface Beat { time: number; type: number; armed: boolean; sysid: number }
  const beats: Beat[] = []
  // a message that says it is later than this has a broken time
  const good = (t: number) => t < LONGEST_LOG
  let end = 0
  for (const r of log.records()) if (good(r.timeMs)) end = Math.max(end, r.timeMs)
  for (const r of log.of('HEARTBEAT')) {
    if (good(r.timeMs)) beats.push({ time: r.timeMs, type: r.number('type'), armed: (r.number('base_mode') & 128) !== 0, sysid: Number(r.instance.split('.')[0]) })
  }
  const vehicle = beats.filter((b) => VEHICLES.has(b.type))
  for (const b of vehicle.length > 0 ? vehicle : beats.slice(0, 1)) addArmed(flight, b.time, b.armed)
  const speed = values()
  if (log.counts.has('VFR_HUD')) {
    const throttle = values()
    for (const r of log.of('VFR_HUD')) {
      if (!good(r.timeMs)) continue
      add(speed, r.timeMs, r.number('groundspeed'))
      add(throttle, r.timeMs, r.number('throttle'))
    }
    flight.throttle.push(throttle)
  } else for (const r of log.of('GLOBAL_POSITION_INT')) if (good(r.timeMs)) add(speed, r.timeMs, Math.hypot(r.number('vx'), r.number('vy')) / 100)
  if (speed.times.length > 0) flight.speed = speed
  // the first of these the log has, with positions or without
  const source = ['GLOBAL_POSITION_INT', 'GPS_RAW_INT', 'AHRS2', 'AHRS3'].find((t) => log.counts.has(t))
  if (source) {
    for (const r of log.of(source)) {
      const [lat, lng] = [r.number('lat') / 1e7, (r.has('lon') ? r.number('lon') : r.number('lng')) / 1e7]
      if ((lat !== 0 || (source === 'AHRS2' && lng !== 0)) && good(r.timeMs)) flight.track.push({ time: r.timeMs, lat, lng })
    }
  }
  const named = vehicle[0] ?? beats.find((b) => b.type !== GROUND_STATION)
  return {
    date: sound(log.epoch(named?.time ?? 0)), duration: end / 1000, sysid: named?.sysid ?? null,
    vehicle: named ? (Object.entries(MAV_TYPE).find(([, v]) => v === named.type)?.[0] ?? String(named.type)) : '', flight,
  }
}

function dataflash(log: DataLog): Read {
  const flight: Flight = { armed: [], throttle: [], track: [] }
  const events = [...log.of('EV')].filter((r) => r.number('Id') === 10 || r.number('Id') === 11)
  if (events.length > 0) {
    // disarmed first: the log started armed
    if (events[0]!.number('Id') === 11) addArmed(flight, -Infinity, true)
    for (const r of events) addArmed(flight, r.timeMs, r.number('Id') === 10)
  } else if (log.formats.get('STAT') && log.formats.get('STAT')!.indexOf('Armed') >= 0 && log.counts.has('STAT')) {
    for (const r of log.of('STAT')) addArmed(flight, r.timeMs, r.number('Armed') === 1)
  } else {
    // it logs while disarmed too, and never said it was armed
    for (const r of log.of('PARM')) {
      if (r.text('Name')?.trim() !== 'LOG_DISARMED') continue
      if (r.number('Value') > 0) addArmed(flight, -Infinity, false)
      break
    }
  }
  const receivers = !log.counts.has('GPS') ? [] : log.hasInstances('GPS') ? ['0', '1'].filter((i) => log.instances.get('GPS')?.includes(i)).map((i) => `GPS[${i}]`) : ['GPS']
  let [date, duration]: [number | null, number] = [null, 0]
  for (const g of receivers) {
    const speed = values()
    let [first, last] = [NaN, NaN]
    for (const r of log.of(g)) {
      if (r.has('Status') && r.number('Status') < 3) continue
      last = r.timeMs
      if (Number.isNaN(first)) first = last
      if (r.has('Spd')) add(speed, last, r.number('Spd'))
    }
    if (Number.isNaN(first)) continue
    if (log.bootTime !== undefined) date = sound(log.epoch(first))
    duration = Math.max(0, (last - first) / 1000)
    if (speed.times.length > 0) flight.speed = speed
    break
  }
  if (duration === 0) {
    // TP says 0 for one without a fix
    const lines = [...['ATT', 'IMU', 'CTUN', 'BAT', 'vehicle_attitude'].flatMap((t) => (log.counts.has(t) ? [t] : []))]
    const b = new SeriesBuilder()
    const t = lines[0] && log.select(lines[0])
    if (t) log.numbers(t, 'TimeUS', (l, time) => b.push(l, time, 0))
    const x = b.done().x
    if (x.length > 1) duration = Math.max(0, (x.at(-1)! - x[0]!) / 1000)
  }
  // the lift motors of a quadplane are in QTUN: its CTUN has the forward one
  for (const [type, field] of [['CTUN', 'ThO'], ['QTUN', 'ThO'], ['THR', 'ThrOut']] as const) {
    if (!log.counts.has(type) || log.formats.get(type)!.indexOf(field) < 0) continue
    const s = values()
    for (const r of log.of(type)) add(s, r.timeMs, r.number(field))
    // Plane and Rover log percent, the others 0 to 1
    if (!s.values.some((v) => v > 1)) s.values = s.values.map((v) => v * 100)
    flight.throttle.push(s)
  }
  const source = [...['POS', 'AHR2', 'SIM'].filter((t) => log.formats.has(t)), ...receivers][0]
  if (source) {
    let last = -Infinity
    for (const r of log.of(source)) {
      if (r.timeMs - last < 200) continue
      last = r.timeMs
      if (r.number('Lat') !== 0) flight.track.push({ time: r.timeMs, lat: r.number('Lat'), lng: r.number('Lng') })
    }
  }
  return { date, duration, sysid: null, vehicle: log.firmware === 'ArduCopter2' ? 'ArduCopter' : (log.firmware ?? ''), flight }
}
