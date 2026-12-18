/**
 * Mission, fence and rally files, with the bytes TP's writers give. Text in and out, read as UTF-8 and without a byte
 * order mark written. TP MissionFile.cs, FlightPlanner.cs savewaypoints, readQGC110wpfile and the .fen and .ral menus.
 */
import { MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import { FormatError, formatDouble, formatFixed, formatRoundTrip, parseDouble, parseFloat32, parseInteger, shortFloat, splitLines, tryParseInt } from './dotnet.ts'
import type { LatLng } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { newItem } from './items.ts'
import { openCorners, type Corners } from './polygons.ts'

const CRLF = '\r\n'
const lines = (list: readonly string[]): string => list.map((l) => l + CRLF).join('')
const fields = (line: string, separators: RegExp): string[] => line.split(separators).filter(Boolean)

export interface LoadedMission {
  /** The file's first item, which is home; all zeros where the file has none. */
  home: MissionItem
  items: MissionItem[]
  /** Lines that could not be read, which TP tells of one by one and leaves out. */
  errors: string[]
}

// ---- .waypoints and .txt ----

/**
 * The mission as "QGC WPL 110". TP writes the numbers of its table's cells, altitudes in meters; here all are the item's.
 * A home that isn't one is written as an empty item, as TP does.
 */
export function writeWaypoints(home: { lat: number; lng: number; alt: number } | undefined, items: readonly MissionItem[]): string {
  return lines([
    'QGC WPL 110',
    home ? `0\t1\t0\t16\t0\t0\t0\t0\t${formatFixed(home.lat, 7)}\t${formatFixed(home.lng, 7)}\t${formatFixed(home.alt, 6)}\t1` : '0\t1\t0\t0\t0\t0\t0\t0\t0\t0\t0\t1',
    ...items.map((i, n) => [
      n + 1, 0, i.frame, i.command, ...[i.p1, i.p2, i.p3, i.p4].map((p) => formatFixed(shortFloat(p), 8)),
      formatFixed(i.lat, 8), formatFixed(i.lng, 8), formatFixed(shortFloat(i.alt), 6), 1,
    ].join('\t')),
  ])
}

/** @throws FormatError where it isn't a waypoint file */
export function readWaypoints(text: string): LoadedMission {
  const all = splitLines(text)
  if (!all[0]?.includes('QGC WPL')) throw new FormatError('Invalid Waypoint file')
  const items: MissionItem[] = []
  const errors: string[] = []
  let first = true
  for (const line of all.slice(1)) {
    if (line.startsWith('#')) continue
    const f = fields(line, /[\t ,]/)
    if (f.length <= 9) continue
    // where the first isn't home there is none
    if (first && f[0] !== '0') items.push(newItem(0, { frame: 0 }))
    try {
      if (f.length < 11) throw new FormatError(line)
      const id = tryParseInt(f[3]) ?? (MAV_CMD as Readonly<Record<string, number>>)[f[3]!]
      if (id === undefined) throw new FormatError(line)
      items.push({
        frame: parseInteger(f[2]!) & 0xff, command: id === 99 ? 0 : id & 0xffff,
        p1: parseFloat32(f[4]!), p2: parseFloat32(f[5]!), p3: parseFloat32(f[6]!), p4: parseFloat32(f[7]!),
        lat: parseDouble(f[8]!), lng: parseDouble(f[9]!), alt: parseFloat32(f[10]!),
      })
      first = false
    } catch {
      errors.push(`Line invalid\n${line}`)
      // the blank home was for a line that isn't one
      if (first && items.length > 0) items.pop()
    }
  }
  return { home: items[0] ?? newItem(0, { frame: 0 }), items: items.slice(1), errors }
}

// ---- .mission and .plan: JSON ----

/** A number as Newtonsoft.Json writes a double. */
function jsonDouble(x: number): string {
  if (!Number.isFinite(x)) return `"${formatDouble(x)}"`
  const s = formatRoundTrip(x)
  return /[.E]/.test(s) ? s : `${s}.0`
}
type Json = string | number | boolean | null | readonly Json[] | { readonly raw: string } | { readonly [key: string]: Json }
const isRaw = (v: object): v is { raw: string } => 'raw' in v
/** Formatting.Indented */
function indented(v: Json, depth = 0): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (isRaw(v)) return v.raw
  const array = Array.isArray(v)
  const parts = array ? (v as readonly Json[]).map((e) => indented(e, depth + 1))
    : Object.entries(v).map(([k, e]) => `${JSON.stringify(k)}: ${indented(e, depth + 1)}`)
  const [open, close] = array ? '[]' : '{}'
  if (parts.length === 0) return `${open}${close}`
  const pad = '  '.repeat(depth + 1)
  return `${open}${CRLF}${parts.map((p) => pad + p).join(`,${CRLF}`)}${CRLF}${'  '.repeat(depth)}${close}`
}

/** The mission as TP's .mission, with each item in its own frame; TP puts them all in the Altitude Mode box's. */
export function writeMissionJson(home: { lat: number; lng: number; alt: number } | undefined, items: readonly MissionItem[]): string {
  const double = (x: number) => ({ raw: jsonDouble(x) })
  return indented({
    fileType: null,
    geoFence: null,
    groundStation: 'MissionPlanner',
    mission: {
      cruiseSpeed: 0,
      firmwareType: 0,
      hoverSpeed: 0,
      items: items.map((i) => ({
        autoContinue: false,
        command: i.command,
        doJumpId: 0,
        frame: i.frame,
        params: [...[i.p1, i.p2, i.p3, i.p4].map((p) => double(Math.fround(p))), double(i.lat), double(i.lng), double(Math.fround(i.alt))],
        type: 'SimpleItem',
        TransectStyleComplexItem: null,
        angle: null,
        complexItemType: null,
        entryLocation: null,
        flyAlternateTransects: null,
        polygon: null,
        splitConcavePolygons: null,
        version: null,
      })),
      plannedHomePosition: [double(home?.lat ?? 0), double(home?.lng ?? 0), double(Math.fround(home?.alt ?? 0))],
      vehicleType: 0,
      version: 0,
    },
    rallyPoints: null,
    version: 1,
  })
}

interface JsonItem {
  type?: string | null
  command?: number
  frame?: number
  params?: (number | string | null)[]
  TransectStyleComplexItem?: { Items?: JsonItem[] } | null
}
const number = (v: unknown): number => (typeof v === 'number' ? v : v === 'NaN' ? NaN : 0)
function fromJsonItem(i: JsonItem): MissionItem {
  const p = (i.params ?? []).map(number)
  const f = (n: number) => Math.fround(p[n] ?? 0)
  return { command: number(i.command) & 0xffff, frame: number(i.frame) & 0xff, p1: f(0), p2: f(1), p3: f(2), p4: f(3), lat: p[4] ?? 0, lng: p[5] ?? 0, alt: f(6) }
}
/**
 * TP's .mission, or a .plan of QGroundControl's: home, the simple items and the transects of the complex ones. TP's own
 * files before this had items without a type, which it couldn't read back; they are simple ones.
 * @throws FormatError where it isn't one
 */
export function readMissionJson(text: string): LoadedMission {
  let root: { mission?: { plannedHomePosition?: unknown[] | null; items?: JsonItem[] | null } }
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, '')) as typeof root
  } catch (e) {
    throw new FormatError(`Not a mission file: ${(e as Error).message}`)
  }
  const mission = root?.mission
  if (!mission) throw new FormatError('Not a mission file')
  const at = (mission.plannedHomePosition ?? []).map(number)
  const items = (mission.items ?? []).flatMap((i) =>
    i.type === 'ComplexItem' ? (i.TransectStyleComplexItem?.Items ?? []).map(fromJsonItem) : i.type === 'SimpleItem' || i.type == null ? [fromJsonItem(i)] : [])
  return { home: newItem(MAV_CMD.WAYPOINT, { frame: 0, lat: at[0] ?? 0, lng: at[1] ?? 0, alt: Math.fround(at[2] ?? 0) }), items, errors: [] }
}

/** Either kind, told by what is in it as TP does: the Load File button. */
export const readMissionFile = (text: string): LoadedMission => (/^\uFEFF?\{/.test(text) ? readMissionJson(text) : readWaypoints(text))

// ---- .fen and .ral, of vehicles before the fence and rally lists ----

export interface LoadedFence {
  returnPoint: LatLng
  corners: LatLng[]
}
const pair = (p: LatLng): string => `${formatDouble(p.lat)} ${formatDouble(p.lng)}`
/** The return point, then the corners with the first again at the end. */
export const writeFence = (returnPoint: LatLng, corners: Corners, version: string): string =>
  lines([`#saved by APM Planner ${version}`, pair(returnPoint), ...corners.map(pair), ...corners.slice(0, 1).map(pair)])
/** @throws FormatError */
export function readFence(text: string): LoadedFence {
  const points = splitLines(text).filter((l) => !l.startsWith('#')).map((l) => {
    const f = fields(l, /[ \t]/)
    return { lat: parseDouble(f[0] ?? ''), lng: parseDouble(f[1] ?? '') }
  })
  if (!points[0]) throw new FormatError('There is no fence in the file.')
  return { returnPoint: points[0], corners: openCorners(points.slice(1)) }
}

/** Altitudes in whole meters, as the old rally message has them. */
export const writeRally = (points: readonly { lat: number; lng: number; alt: number }[], version: string): string =>
  lines([`#saved by Mission Planner ${version}`, ...points.map((p) => `RALLY\t${formatDouble(p.lat)}\t${formatDouble(p.lng)}\t${Math.trunc(p.alt)}\t0\t0\t0`)])
/** As rally items. TP reads the position as a float, which is a meter or so off; here it's a double. @throws FormatError */
export const readRally = (text: string): MissionItem[] =>
  splitLines(text).filter((l) => l.trim() !== '' && !l.startsWith('#')).map((l) => {
    const f = fields(l, /[ \t]/)
    return newItem(MAV_CMD.RALLY_POINT, { frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, lat: parseDouble(f[1] ?? ''), lng: parseDouble(f[2] ?? ''), alt: Math.trunc(parseDouble(f[3] ?? '')) })
  })
