/** What Geotag Photos needs of a flight's log: its positions, and its CAM and TRIG messages. TP GeoRefImageBase.cs readGPSMsgInLog and its neighbors. */
import { basename } from 'node:path'
import { drive, gpsTimeToEpoch, openLog, type DataLog, type LogRecord } from '@tgcs/core/logs/index.ts'
import type { FlightLog, LogLocation } from '@tgcs/core/geotag/index.ts'
import { FileSource } from '../logs/source.ts'

const BATCH = 5000
const known = (x: number): number | undefined => (Number.isFinite(x) ? x : undefined)
const or0 = (x: number): number => (Number.isFinite(x) ? x : 0)
/** a field by the first of its names the message has */
const first = (r: LogRecord, ...names: string[]): number => r.number(names.find((n) => r.has(n)) ?? names[0]!)
const real = (p: { lat: number; lng: number }): boolean => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.lat !== 0 || p.lng !== 0)

function* dataflash(log: DataLog, secondGps: boolean): Generator<number, FlightLog> {
  const out: FlightLog = { positions: [], cam: [], trig: [] }
  const gps = `GPS[${secondGps ? 1 : 0}]`
  const isGps = secondGps ? ['GPS', 'GPS2'] : ['GPS']
  let [roll, pitch, yaw, sAlt] = [0, 0, 0, 0]
  let relHome: number | undefined
  let n = 0
  for (const r of log.of(gps, 'ATT', 'CTUN', 'RFND', 'POS', 'CAM', 'TRIG')) {
    if (++n % BATCH === 0) yield r.line / log.count
    const { type } = r
    if (type === 'ATT') [roll, pitch, yaw] = [or0(r.number('Roll')), or0(r.number('Pitch')), or0(r.number('Yaw'))]
    else if (type === 'CTUN') sAlt = known(r.number('SAlt')) ?? sAlt
    // the first rangefinder: "Dist1", or "Dist" of instance 0 since ArduPilot 4.0
    else if (type === 'RFND') sAlt = (!(r.number('Instance') > 0) ? known(first(r, 'Dist1', 'Dist')) : undefined) ?? sAlt
    else if (type === 'POS') relHome = known(r.number('RelHomeAlt'))
    else if (isGps.includes(type)) {
      if (log.bootTime === undefined || first(r, 'Status') < 3) continue
      const alt = r.number('Alt')
      const p: LogLocation = {
        time: log.bootTime + r.timeMs, clock: r.timeMs, lat: r.number('Lat'), lng: r.number('Lng'), altAmsl: or0(alt), gpsAlt: known(alt),
        // the GPS message lost it in ArduPilot 3.3; POS has it since
        relAlt: known(first(r, 'RAlt', 'RelAlt')) ?? relHome, sAlt, roll, pitch, yaw,
      }
      if (real(p) && Number.isFinite(p.time)) out.positions.push(p)
    } else {
      const time = gpsTimeToEpoch(first(r, 'GPSWeek', 'GWk'), first(r, 'GPSTime', 'GMS'))
      const p: LogLocation = {
        time, clock: Number.isFinite(r.timeMs) ? r.timeMs : time, lat: r.number('Lat'), lng: r.number('Lng'), altAmsl: or0(r.number('Alt')),
        relAlt: known(r.number('RelAlt')), gpsAlt: known(r.number('GPSAlt')), sAlt,
        roll: or0(first(r, 'R', 'Roll')), pitch: or0(first(r, 'P', 'Pitch')), yaw: or0(first(r, 'Y', 'Yaw')),
      }
      if (real(p) && Number.isFinite(time)) (type === 'CAM' ? out.cam : out.trig).push(p)
    }
  }
  return out
}

const DEG = 180 / Math.PI
function* telemetry(log: DataLog): Generator<number, FlightLog> {
  const out: FlightLog = { positions: [], cam: [], trig: [] }
  let [roll, pitch, yaw, sAlt, fix] = [0, 0, 0, 0, 3]
  // one vehicle's, where the link carried more
  let from: string | undefined
  let n = 0
  for (const r of log.of('GLOBAL_POSITION_INT', 'GPS_RAW_INT', 'RANGEFINDER', 'ATTITUDE', 'CAMERA_FEEDBACK')) {
    if (++n % BATCH === 0) yield r.line / log.count
    const { type } = r
    const system = r.instance.split('.')[0]
    if (type === 'GLOBAL_POSITION_INT') from ??= system
    if (from !== undefined && system !== from) continue
    const time = (log.bootTime ?? 0) + r.timeMs
    if (type === 'GPS_RAW_INT') fix = r.number('fix_type')
    else if (type === 'RANGEFINDER') sAlt = r.number('distance')
    else if (type === 'ATTITUDE') [roll, pitch, yaw] = [r.number('roll') * DEG, r.number('pitch') * DEG, r.number('yaw') * DEG]
    else if (type === 'GLOBAL_POSITION_INT') {
      const p: LogLocation = { time, clock: time, lat: r.number('lat') / 1e7, lng: r.number('lon') / 1e7, altAmsl: r.number('alt') / 1000, relAlt: r.number('relative_alt') / 1000, sAlt, roll, pitch, yaw }
      if (fix >= 3 && real(p)) out.positions.push(p)
    } else {
      const taken = r.number('time_usec') / 1000
      const p: LogLocation = {
        time: taken, clock: taken, lat: r.number('lat') / 1e7, lng: r.number('lng') / 1e7, altAmsl: r.number('alt_msl'), relAlt: r.number('alt_rel'), sAlt,
        roll: r.number('roll'), pitch: r.number('pitch'), yaw: r.number('yaw'),
      }
      if (real(p)) out.cam.push(p)
    }
  }
  return out
}

export async function readFlight(path: string, secondGps: boolean, signal: AbortSignal, progress: (done: number) => void): Promise<FlightLog> {
  const source = await FileSource.open(path)
  try {
    const log = await openLog(source, basename(path), { signal, onProgress: (x) => { progress(x / 2) } })
    const steps = log.kind === 'tlog' ? telemetry(log) : dataflash(log, secondGps)
    const flight = await drive(steps, { signal, onProgress: (x) => { progress(0.5 + x / 2) } })
    flight.positions.sort((a, b) => a.time - b.time)
    return flight
  } finally {
    await source.close()
  }
}
