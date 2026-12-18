/** The US temporary flight restrictions, from the FAA. TP ExtLibs/Utilities/nfz/ustfr.cs. */
import { XMLParser } from 'fast-xml-parser'
import type { LatLng } from '../mission/geodesy.ts'

/** The map server behind tfr.faa.gov's own map: every notice's outlines in one answer. */
export const AREAS_URL = 'https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsname=EPSG:4326'
/** A notice's own file, with its times */
export const noticeUrl = (id: string): string => `https://tfr.faa.gov/download/detail_${encodeURIComponent(id.replaceAll('/', '_'))}.xml`
const MINUTE = 60_000, DAY = 86_400_000
export const REFRESH_EVERY = 15 * MINUTE
export const RETRY_AFTER = 2 * MINUTE
/** Without an answer from the FAA for this long, the ones held are too old to show. */
export const KEEP_FOR = DAY

/** Between two times (ms since 1970, UTC; none is no limit), all day or for hours of each day (ms since midnight, UTC) */
export interface TfrWindow { start?: number; end?: number; dailyFrom?: number; dailyTo?: number }
export interface TfrArea { points: LatLng[]; windows: TfrWindow[] }
export interface TfrNotice {
  /** Its NOTAM number, "6/3494" */
  id: string
  /** When the FAA last changed it, as the FAA writes it */
  modified: string
  /** Its areas are from its own file, with their times, and not only the map server's outlines */
  detailed: boolean
  areas: TfrArea[]
}

function contains(w: TfrWindow, t: number): boolean {
  if ((w.start !== undefined && t < w.start) || (w.end !== undefined && t >= w.end)) return false
  const { dailyFrom: from, dailyTo: to } = w
  if (from === undefined || to === undefined || from === to) return true
  const time = t % DAY
  return from < to ? time >= from && time < to : time >= from || time < to
}
/** Where the times aren't known, an area counts as in effect. */
export const inEffect = (a: TfrArea, t: number): boolean => a.windows.length === 0 || a.windows.some((w) => contains(w, t))
export const isOver = (a: TfrArea, t: number): boolean => a.windows.length > 0 && a.windows.every((w) => w.end !== undefined && t >= w.end)

/** Whether a place is in or near the US or its territories, where there can be TFRs. */
export const covers = (lat: number, lng: number): boolean => ([
  [23.5, 50.5, -126, -65.5], // the contiguous states
  [50, 72.5, -180, -129], [50, 55, 171, 180], // Alaska, its islands past the date line
  [17.5, 23.5, -162, -153.5], // Hawaii
  [16.5, 19.5, -69, -63.5], // Puerto Rico and the Virgin Islands
  [12, 21.5, 143.5, 147], // Guam and the Northern Marianas
  [-15.5, -10, -172, -167], // American Samoa
] as const).some(([south, north, west, east]) => lat >= south && lat <= north && lng >= west && lng <= east)

export function tfrStatus(updated: number | undefined, failed: boolean): string {
  if (updated === undefined) return failed ? 'The FAA can’t be reached, so no TFRs are shown.' : 'TFRs load from the FAA while the map is over the US.'
  const time = new Date(updated).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
  return failed ? `The FAA can’t be reached: the TFRs shown are from ${time}.` : `TFRs from the FAA at ${time}, refreshed every 15 minutes.`
}

/** The notices and their outlines, without times. There are always some (Washington, DC), so an answer with none is an error. */
export function parseAreas(geojson: string): TfrNotice[] {
  interface Feature { properties?: Record<string, unknown>; geometry?: { type: string; coordinates: number[][][] | number[][][][] } | null }
  const notices = new Map<string, TfrNotice>()
  for (const { properties = {}, geometry } of (JSON.parse(geojson) as { features?: Feature[] }).features ?? []) {
    // "6/3494-1-FDC-F"
    const id = String(properties.NOTAM_KEY ?? '').split('-')[0]!.trim()
    if (!id || !geometry) continue
    const rings = geometry.type === 'Polygon' ? [geometry.coordinates[0]] : geometry.type === 'MultiPolygon' ? (geometry.coordinates as number[][][][]).map((p) => p[0]) : []
    for (const ring of rings as (number[][] | undefined)[]) {
      if (!ring || ring.length < 3) continue
      const notice = notices.get(id) ?? { id, modified: String(properties.LAST_MODIFICATION_DATETIME ?? ''), detailed: false, areas: [] }
      notices.set(id, notice)
      notice.areas.push({ points: ring.map(([lng, lat]) => ({ lat: lat!, lng: lng! })), windows: [] })
    }
  }
  if (notices.size === 0) throw new Error('no TFRs in the FAA’s answer')
  return [...notices.values()]
}

type Xml = Record<string, unknown>
const many = (v: unknown): Xml[] => (v === undefined || v === '' ? [] : Array.isArray(v) ? (v as Xml[]) : [v as Xml])
function* descendants(node: unknown, name: string): Generator<Xml> {
  if (Array.isArray(node)) for (const n of node) yield* descendants(n, name)
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === name) yield* many(v)
      yield* descendants(v, name)
    }
  }
}
/** "2026-12-20T08:22:00": UTC, whatever time zone the file names beside it */
const time = (v: unknown): number | undefined => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(v) ? Date.parse(`${v}Z`) : undefined)
/** "39.35990574N", "077.03638889W" */
const degrees = (v: unknown): number => {
  const [, n, side] = /^([\d.]+)([NSEW])$/.exec(String(v)) ?? []
  return n ? Number(n) * (side === 'S' || side === 'W' ? -1 : 1) : NaN
}
/** A notice's areas and their times from its own file; none if any of its areas has no outline. */
export function parseNotice(xml: string): TfrArea[] {
  const areas: TfrArea[] = []
  for (const group of descendants(new XMLParser({ parseTagValue: false, processEntities: false }).parse(xml), 'TFRAreaGroup')) {
    const points = many((group.abdMergedArea as Xml | undefined)?.Avx).map((a) => ({ lat: degrees(a.geoLat), lng: degrees(a.geoLong) }))
    if (points.length < 3 || points.some((p) => Number.isNaN(p.lat) || Number.isNaN(p.lng))) return []
    areas.push({
      points,
      windows: [...descendants(group, 'ScheduleGroup')].map((s) => {
        const start = time(s.dateEffective), end = time(s.dateExpire)
        // "DLY 1200-2200": the hours of each day, on dates that don't matter
        const daily = /^true$/i.test(String(s.isTimeSeparate))
        const from = daily ? time(s.startTime) : undefined, to = daily ? time(s.endTime) : undefined
        return { ...(start !== undefined && { start }), ...(end !== undefined && { end }), ...(from !== undefined && { dailyFrom: from % DAY }), ...(to !== undefined && { dailyTo: to % DAY }) }
      }),
    })
  }
  return areas
}
