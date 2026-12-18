/** Cursor on Target events. TP Controls/CotOutput.cs and ExtLibs/Utilities/CoT. */
import { MAV_AUTOPILOT } from '../mavlink/generated/enums.ts'

/** One vehicle as it is now, in SI units. `connection` and the ids make it one track. */
export interface CotVehicle {
  connection: string
  sysid: number
  compid: number
  autopilot: number
  lat: number
  lng: number
  altMsl: number
  groundspeed: number
  course: number
  /** meters; 0 when it doesn't say */
  horizontalAccuracy: number
  verticalAccuracy: number
  /** ms since 1970 */
  lastPacket: number
  playback: boolean
}
/** What the user calls a vehicle. TP's grid row. */
export interface CotRow {
  sysid: string
  uid: string
  takv?: boolean | undefined
  callsign?: string | undefined
  endpoint?: string | undefined
  vmf?: string | undefined
}
export interface CotSettings {
  type: string
  details: boolean
  indent: boolean
  /** seconds, 1 at least */
  interval: number
  rows: CotRow[]
}
export const defaultCotSettings: CotSettings = { type: 'a-f-A-M-F-Q', details: true, indent: true, interval: 10, rows: [] }
export type CotSkip = 'none' | 'not a vehicle' | 'playback' | 'no position' | 'silent'

export const SILENT_SECONDS = 10
/** CoT's value for an error nobody knows */
export const UNKNOWN_ERROR = '9999999.0'
/** Two minutes, or three rounds when they are further apart, so that a track never goes stale between rounds. */
export const staleSeconds = (interval: number): number => Math.max(120, 3 * interval)

export function checkVehicle(v: CotVehicle, now: number): CotSkip {
  // components that are not flight controllers send MAV_AUTOPILOT_INVALID
  if (v.autopilot === MAV_AUTOPILOT.INVALID) return 'not a vehicle'
  if (v.playback) return 'playback'
  if (v.lat === 0 && v.lng === 0) return 'no position'
  return now - v.lastPacket > SILENT_SECONDS * 1000 ? 'silent' : 'none'
}

export interface CotEvent {
  uid: string
  type: string
  time: string
  start: string
  stale: string
  detail: { takv?: boolean; contact?: { callsign?: string | undefined; endpoint?: string | undefined }; vmf?: string; course: string; speed: string }
  point: { lat: string; lon: string; hae: string; ce: string; le: string }
}

/** "2026-12-17T09:05:03.12Z": TP's format cuts the hundredths, it doesn't round them */
export const cotTime = (ms: number): string => `${new Date(ms).toISOString().slice(0, 22)}Z`
const number = (v: number, places: number): string => v.toFixed(places).replace(/^-(0(?:\.0*)?)$/, '$1')
const error = (meters: number): string => (meters > 0 ? number(meters, 1) : UNKNOWN_ERROR)

function eventOf(v: CotVehicle, s: CotSettings, now: number, geoid: number): CotEvent {
  const row = s.rows.find((r) => r.sysid === String(v.sysid))
  const detail: CotEvent['detail'] = { course: number(v.course, 2), speed: number(v.groundspeed, 2) }
  if (s.details && row) {
    if (row.takv) detail.takv = true
    if (row.callsign || row.endpoint) detail.contact = { callsign: row.callsign || undefined, endpoint: row.endpoint || undefined }
    if (row.vmf) detail.vmf = row.vmf
  }
  return {
    uid: row?.uid || `NOsysid${v.sysid}`, type: s.type, time: cotTime(now), start: cotTime(now - 5000), stale: cotTime(now + staleSeconds(s.interval) * 1000), detail,
    // CoT's heights are above the ellipsoid. TAK takes the EGM96 geoid off again, and so shows the vehicle's own altitude.
    point: { lat: number(v.lat, 7), lon: number(v.lng, 7), hae: number(v.altMsl + geoid, 2), ce: error(v.horizontalAccuracy), le: error(v.verticalAccuracy) },
  }
}
const expired = (e: CotEvent, now: number): CotEvent => ({ ...e, time: cotTime(now), start: cotTime(now), stale: cotTime(now) })

/**
 * The events of each round, and which tracks were reported. One that no longer is (its link went quiet, its UID changed) is sent
 * already stale, in that round and the next, so that TAK grays it out at once and one lost message doesn't leave it looking live.
 */
export class CotRound {
  readonly #reported = new Map<string, CotEvent>()
  #endedLast: CotEvent[] = []

  build(vehicles: readonly CotVehicle[], s: CotSettings, now: number, geoid: (lat: number, lng: number) => number): CotEvent[] {
    const live: CotEvent[] = [], ended: CotEvent[] = []
    const current = new Set<string>()
    for (const v of vehicles) {
      if (checkVehicle(v, now) !== 'none') continue
      const key = `${v.connection}/${v.sysid}/${v.compid}`
      const e = eventOf(v, s, now, geoid(v.lat, v.lng))
      const before = this.#reported.get(key)
      if (before && before.uid !== e.uid) ended.push(before)
      this.#reported.set(key, e)
      current.add(key)
      live.push(e)
    }
    for (const [key, e] of this.#reported) {
      if (current.has(key)) continue
      ended.push(e)
      this.#reported.delete(key)
    }
    const uids = new Set(live.map((e) => e.uid))
    const gone = (e: CotEvent) => !uids.has(e.uid)
    const endings = [...this.#endedLast, ...ended].filter(gone)
    this.#endedLast = ended.filter(gone)
    return [...endings.map((e) => expired(e, now)), ...live]
  }
  /** Every track once more, already stale: for when the output stops. */
  expireAll(now: number): CotEvent[] {
    const all = [...this.#endedLast, ...this.#reported.values()].map((e) => expired(e, now))
    this.#reported.clear()
    this.#endedLast = []
    return all
  }
}

const escape = (s: string): string =>
  // eslint-disable-next-line no-control-regex -- what XML 1.0 can't hold at all
  s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"\r\n\t]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#xD;', '\n': '&#xA;', '\t': '&#x9;' })[c]!)

type Element = [name: string, attributes: Record<string, string | undefined>, children?: Element[]]
/** As .NET's XmlWriter: on one line, or indented with a line for each attribute. */
function write([name, attributes, children = []]: Element, indent: boolean, depth: number): string {
  const line = (n: number) => (indent ? `\n${'  '.repeat(n)}` : '')
  const inside = Object.entries(attributes).flatMap(([k, v]) => (v === undefined ? [] : [`${indent ? line(depth + 1) : ' '}${k}="${escape(v)}"`])).join('')
  if (!children.length) return `<${name}${inside} />`
  return `<${name}${inside}>${children.map((c) => line(depth + 1) + write(c, indent, depth + 1)).join('')}${line(depth)}</${name}>`
}
export function cotXml(e: CotEvent, indent: boolean): string {
  const { takv, contact, vmf, course, speed } = e.detail
  const detail: Element[] = [
    ...(takv ? [['takv', {}] as Element] : []), ...(contact ? [['contact', contact] as Element] : []), ...(vmf !== undefined ? [['uid', { vmf }] as Element] : []),
    ['track', { course, speed }],
  ]
  // m-g: made by a machine, from GPS
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n${write(['event', { version: '2.0', uid: e.uid, type: e.type, time: e.time, start: e.start, stale: e.stale, how: 'm-g' },
    [['detail', {}, detail], ['point', e.point]]], indent, 0)}`
}
