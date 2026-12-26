/**
 * A mission as the map shows it: its markers, its lines, where a waypoint can be added on them, and how they look; and the
 * table's columns that go by where its points are. TP ExtLibs/Maps/WPOverlay2.cs, ExtLibs/Utilities/Mission/MissionStyle.cs
 * and FlightPlanner.cs setgradanddistandaz.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import type { DisplayUnits } from '../util/units.ts'
import { formatFixed } from './dotnet.ts'
import { hasLocation, isBookmark, isLand, isLocated, isLoiter, isNode, isRegionOfInterest, knownHome, loiterRadius, missionGraph } from './flight.ts'
import { bearing, DEG, distance, type LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { plainFrame, toAsl } from './items.ts'
import { missionSegments, SEGMENT, type Segment, type SegmentKind } from './segments.ts'

export interface MissionMarker {
  lat: number
  lng: number
  /** The waypoint's number, which is 0 for home. For a bookmark without a position of its own, the one it marks. */
  number: number
  /** "H", a number, or a bookmark's "T5", "LS", "RP" */
  label: string
  tooltip: string | undefined
  /** MAV_CMD, 0 for home: for markerStyle */
  command: number
  /** Meters: a loiter's, or within what a waypoint counts as reached; 0 for none */
  radius: number
  draggable: boolean
  /** The item's altitude, in its frame (MAV_FRAME); home's is above sea level */
  alt: number
  frame: number
}
/** A + on a line: PlanEditor.insertOnLeg adds a waypoint before the numbered one. */
export interface InsertMarker {
  at: LatLngAlt
  after: number
  before: number
}
export interface MissionOverlay {
  markers: MissionMarker[]
  segments: Segment[]
  inserts: InsertMarker[]
  /** Meters along what is flown in its own order, once */
  length: number
}
export interface OverlayOptions {
  vehicle: VehicleClass
  wpRadius: number
  /** A plane's: the others' loiters without a radius are drawn as waypoints. */
  loiterRadius: number
  units: DisplayUnits
}

export function missionOverlay(home: LatLngAlt | undefined, items: readonly MissionItem[], { vehicle, wpRadius, loiterRadius: planes, units }: OverlayOptions): MissionOverlay {
  const loiter = vehicle === 'Plane' ? planes : wpRadius
  const graph = missionGraph(home, items)
  const segments = missionSegments(graph, vehicle, loiter)
  const radiusOf = (item: MissionItem): number => Math.abs(isLoiter(item.command) ? loiterRadius(item, loiter) : wpRadius)
  const altitude = (alt: number, frame?: string): string => `Alt: ${formatFixed(alt * units.alt.multiplier, 0)}${frame ? ` (${frame})` : ''}`

  const markers: MissionMarker[] = []
  const add = (p: { lat: number; lng: number; alt: number; frame?: number }, marker: Partial<MissionMarker> & Pick<MissionMarker, 'number' | 'command'>) =>
    markers.push({ lat: p.lat, lng: p.lng, alt: p.alt, frame: p.frame ?? 0, label: marker.number === 0 ? 'H' : String(marker.number), tooltip: undefined, radius: 0, draggable: true, ...marker })
  if (graph.home) add(graph.home, { number: 0, command: 0, tooltip: altitude(graph.home.alt, 'MSL') })
  for (const { item, index } of graph.nodes)
    if (hasLocation(item))
      add(item, { number: index + 1, command: item.command, radius: radiusOf(item), tooltip: altitude(item.alt, { 0: 'MSL', 3: 'Rel', 10: 'AGL' }[plainFrame(item.frame)] ?? 'UNKNOWN') })
  for (const { item, index, target } of graph.bookmarks) {
    const own = hasLocation(item)
    const on = own ? item : target && hasLocation(target.item) ? target.item : undefined
    if (on) add(on, { number: (own ? index : target!.index) + 1, command: item.command, draggable: own, label: bookmarkLabel(item) })
  }
  items.forEach((item, i) => {
    if (isNode(item) || isBookmark(item.command) || !hasLocation(item)) return
    add(item, { number: i + 1, command: item.command, tooltip: isRegionOfInterest(item.command) ? `ROI: ${i + 1}` : `UNKNOWN: ${item.command}` })
  })

  let length = 0
  const inserts: InsertMarker[] = []
  for (const { flags, path, start, end, midpoint } of segments) {
    if (flags & SEGMENT.ALTERNATE) continue
    const meters = pathLength(path)
    length += meters
    // not on one too short for it to be beside its ends
    if (start && end && midpoint && meters >= Math.max(radiusOf(start.item), radiusOf(end.item)))
      inserts.push({ at: midpoint, after: start.index + 1, before: end.index + 1 })
  }
  return { markers, segments, inserts, length }
}
export const pathLength = (path: readonly LatLngAlt[]): number => path.reduce((sum, p, i) => (i > 0 ? sum + distance(path[i - 1]!, p) : 0), 0)
const bookmarkLabel = ({ command, p1 }: MissionItem): string =>
  command === MAV_CMD.JUMP_TAG ? `T${Math.trunc(p1)}` : command === MAV_CMD.DO_LAND_START ? 'LS' : command === MAV_CMD.DO_RETURN_PATH_START ? 'RP' : ''

// ---- the table's Grad %, Angle, Dist and AZ ----

export interface LegColumns {
  /** A share: 0.1 is 10 % */
  gradient: number
  /** Degrees */
  angle: number
  /** Meters, along the slope */
  distance: number
  /** Degrees */
  azimuth: number
}
/**
 * The leg into each item from the point before it, which an ROI isn't; undefined for what isn't a point, and for the first
 * where home isn't known. `ground`: the altitude of the ground, for items in the terrain's frame; undefined or NaN where it
 * isn't known, and the leg has no slope then.
 */
export function legColumns(home: LatLngAlt | undefined, items: readonly MissionItem[], ground: (lat: number, lng: number) => number | undefined): (LegColumns | undefined)[] {
  let last = knownHome(home)
  return items.map((item) => {
    if (!isPoint(item)) return undefined
    const fence = item.command >= MAV_CMD.FENCE_RETURN_POINT
    const under = plainFrame(item.frame) === 10 ? (ground(item.lat, item.lng) ?? NaN) : NaN
    const point = { lat: item.lat, lng: item.lng, alt: fence ? 0 : plainFrame(item.frame) === 10 ? under + item.alt : toAsl(item.alt, item.frame, home?.alt ?? 0) }
    const from = last
    last = point
    if (!from) return undefined
    const meters = distance(point, from)
    const height = point.alt - from.alt
    // none to one at the same place, as two loiters in a row
    const gradient = height === 0 ? 0 : height / meters
    return { gradient, angle: Math.atan(gradient) / DEG, distance: Math.hypot(meters, height), azimuth: (bearing(point, from) + 180) % 360 }
  })
}
/** As the cells have them. */
export function legTexts(leg: LegColumns | undefined, units: DisplayUnits): { grad: string; angle: string; dist: string; az: string } {
  const text = (v: number, decimals: number) => (Number.isNaN(v) ? '' : formatFixed(v, decimals))
  if (!leg) return { grad: '', angle: '', dist: '', az: '' }
  return { grad: text(leg.gradient * 100, 1), angle: text(leg.angle, 1), dist: text(leg.distance * units.dist.multiplier, 1), az: text(leg.azimuth, 0) }
}
// TP WPOverlay2 BuildPointList, but for the ROI, which the next leg isn't from
function isPoint(item: MissionItem): boolean {
  const { command } = item
  if (!isLocated(item) || command === 0) return false
  switch (command) {
    case MAV_CMD.RETURN_TO_LAUNCH:
    case MAV_CMD.CONTINUE_AND_CHANGE_ALT:
    case MAV_CMD.DELAY:
    case MAV_CMD.GUIDED_ENABLE: return false
    case MAV_CMD.DO_LAND_START:
    case MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION:
    case MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION:
    case MAV_CMD.FENCE_CIRCLE_INCLUSION:
    case MAV_CMD.FENCE_CIRCLE_EXCLUSION:
    case MAV_CMD.FENCE_RETURN_POINT:
    case MAV_CMD.RALLY_POINT: return true
    default: return command < MAV_CMD.LAST
  }
}

// ---- how it looks ----

export interface SegmentStyle {
  color: string
  width: number
  dash: 'Solid' | 'Dash' | 'Dot' | 'DashDot' | 'DashDotDot'
  arrow: boolean
}
export interface MarkerStyle {
  /** TP's GMarkerGoogleType: green, orange, purple and so on */
  marker: string
  circle: string
}
/** Each rule that applies changes what it names, the later ones over the earlier. Colors are CSS's. */
export interface SegmentRule extends Partial<SegmentStyle> {
  description?: string
  kind?: SegmentKind
  /** SEGMENT's, all of them */
  required?: number
  /** None of them */
  excluded?: number
}
const MARKER_FILTERS = {
  All: () => true,
  SpecificIds: (command: number, ids: readonly number[]) => ids.includes(command),
  Home: (command: number) => command === 0,
  Loiters: isLoiter, Landings: isLand, Bookmarks: isBookmark, RegionsOfInterest: isRegionOfInterest,
} as const
export interface MarkerRule extends Partial<MarkerStyle> {
  description?: string
  filter: keyof typeof MARKER_FILTERS
  commands?: readonly number[]
}
export interface MissionStyle {
  segments: readonly SegmentRule[]
  markers: readonly MarkerRule[]
}
/** TP MissionStyleConfig.CreateDefault */
export const DEFAULT_STYLE: MissionStyle = {
  segments: [
    { description: 'Base defaults', color: 'yellow', width: 3, dash: 'Solid', arrow: true },
    { description: 'Jumps/Alternates', required: SEGMENT.ALTERNATE, width: 2, dash: 'Dash' },
    { description: 'Unknown commands', required: SEGMENT.UNKNOWN, color: 'red' },
    { description: 'Takeoff segments', required: SEGMENT.FROM_TAKEOFF, width: 2, dash: 'Dash' },
    { description: 'Bookmark lines', required: SEGMENT.FROM_BOOKMARK, color: 'orange' },
    { description: 'Return path', required: SEGMENT.RETURN_PATH, color: 'lightskyblue' },
    { description: 'Landing sequence', required: SEGMENT.LAND_SEQUENCE, color: '#b4ff00' },
  ],
  markers: [
    { description: 'Base defaults', filter: 'All', marker: 'green', circle: '#ffffff40' },
    { description: 'Loiters', filter: 'Loiters', circle: 'transparent' },
    { description: 'Landings', filter: 'Landings', circle: 'transparent' },
    { description: 'Bookmarks', filter: 'Bookmarks', marker: 'orange', circle: 'transparent' },
    { description: 'ROI', filter: 'RegionsOfInterest', marker: 'purple', circle: 'transparent' },
  ],
}
/** The older look's own, TP's setting UseWPOverlay2 off: ExtLibs/Maps/WPOverlay.cs. */
export const LEGACY_STYLE: MissionStyle = {
  segments: [{ color: 'yellow', width: 4, dash: 'Solid', arrow: false }, { required: SEGMENT.ALTERNATE, width: 2, dash: 'Dash' }],
  markers: [
    { filter: 'All', marker: 'green', circle: 'white' }, { filter: 'Loiters', circle: 'lightblue' }, { filter: 'SpecificIds', commands: [MAV_CMD.SPLINE_WAYPOINT], circle: 'green' },
    { filter: 'RegionsOfInterest', marker: 'red', circle: 'transparent' },
  ],
}
/** What a marker of TP's is filled with, from its pictures: ExtLibs/GMap.NET.Drawing/Resources. */
const MARKER_COLORS: Readonly<Record<string, string>> = {
  green: '#00E13C', blue: '#5781FC', lightblue: '#55D7D7', orange: '#FF9900', pink: '#E14F9E', purple: '#7E55FC', red: '#FC6355', yellow: '#FCF357',
  black_small: '#000000', blue_small: '#5959FF', brown_small: '#CCA166', gray_small: '#BFBFBF', green_small: '#62D962', orange_small: '#F2C40C', purple_small: '#E550E5', red_small: '#FF4050',
  white_small: '#FFFFFF', yellow_small: '#F2F261', blue_pushpin: '#4160BA', green_pushpin: '#00D83A', lightblue_pushpin: '#4BBCBC', pink_pushpin: '#BB4283', purple_pushpin: '#6041BA',
  red_pushpin: '#BC4B4B', yellow_pushpin: '#D8D800', green_big_go: '#54FB78', yellow_big_pause: '#FBF253', red_big_stop: '#FB6153',
}
/** Undefined for one that isn't drawn. */
export const markerColor = (marker: string): string | undefined => {
  const name = marker.toLowerCase()
  return name === 'none' ? undefined : MARKER_COLORS[name] ?? MARKER_COLORS[name.replace(/_(dot|small)$/, '')] ?? (isColor(name) ? name : MARKER_COLORS['green'])
}
const given = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
export function segmentStyle({ kind, flags }: Pick<Segment, 'kind' | 'flags'>, style: MissionStyle = DEFAULT_STYLE): SegmentStyle {
  let out: SegmentStyle = { color: 'yellow', width: 3, dash: 'Solid', arrow: true }
  for (const r of style.segments) {
    if ((r.kind && r.kind !== kind) || (flags & (r.required ?? 0)) !== (r.required ?? 0) || (flags & (r.excluded ?? 0)) !== 0) continue
    // a line can't be thinner than nothing
    const width = r.width !== undefined && r.width >= 0 ? Math.min(100, r.width) : undefined
    out = { ...out, ...given({ color: r.color, width, dash: r.dash, arrow: r.arrow }) } as SegmentStyle
  }
  return out
}
export function markerStyle(command: number, style: MissionStyle = DEFAULT_STYLE): MarkerStyle {
  let out: MarkerStyle = { marker: 'green', circle: 'white' }
  for (const r of style.markers)
    if (MARKER_FILTERS[r.filter](command, r.commands ?? [])) out = { ...out, ...given({ marker: r.marker, circle: r.circle }) } as MarkerStyle
  return out
}

// ---- the style's file, TP's setting missionstyle ----

const KINDS: Readonly<Record<string, SegmentKind>> = { Straight: 'straight', Spline: 'spline', LoiterArc: 'loiter', ArcTurn: 'arc' }
const FLAGS: Readonly<Record<string, number>> = {
  None: 0, Alternate: SEGMENT.ALTERNATE, UnknownCommand: SEGMENT.UNKNOWN, FromTakeoff: SEGMENT.FROM_TAKEOFF, FromBookmark: SEGMENT.FROM_BOOKMARK,
  ReturnPath: SEGMENT.RETURN_PATH, LandSequence: SEGMENT.LAND_SEQUENCE,
}
const DASHES = ['Solid', 'Dash', 'Dot', 'DashDot', 'DashDotDot'] as const
/** .NET has the alpha first: #80FF0000 is CSS's #FF000080. Its names are CSS's. */
const cssColor = (c: string): string => (/^#[0-9a-f]{8}$/i.test(c) ? `#${c.slice(3)}${c.slice(1, 3).replace(/ff/i, '')}` : c).toLowerCase()
const netColor = (c: string): string => {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c)
  return hex ? `#${(hex[2] ?? 'ff') + hex[1]}`.toUpperCase() : c
}
const isColor = (c: string): boolean => /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || COLORS.has(c.toLowerCase())
// TP takes any of .NET's names; one it doesn't know leaves the color to the rules before
const COLORS: ReadonlySet<string> = new Set(('transparent aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue '
  + 'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod '
  + 'darkgray darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue '
  + 'darkslategray darkturquoise darkviolet deeppink deepskyblue dimgray dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro '
  + 'ghostwhite gold goldenrod gray green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen '
  + 'lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightpink lightsalmon lightseagreen '
  + 'lightskyblue lightslategray lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid '
  + 'mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose '
  + 'moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred '
  + 'papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen '
  + 'seashell sienna silver skyblue slateblue slategray snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white '
  + 'whitesmoke yellow yellowgreen').split(' '))

type Json = Record<string, unknown>
/** Undefined for a file that isn't one: the default is used then. */
export function readMissionStyle(json: string): MissionStyle | undefined {
  let root: Json
  try {
    root = JSON.parse(json) as Json
  } catch {
    return undefined
  }
  if (typeof root !== 'object' || root === null) return undefined
  const rules = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((r): r is Json => typeof r === 'object' && r !== null) : [])
  const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
  const color = (v: unknown): string | undefined => (typeof v === 'string' && isColor(v) ? cssColor(v) : undefined)
  const flags = (v: unknown): number | undefined =>
    typeof v === 'number' ? v : typeof v === 'string' ? v.split(',').reduce((sum, name) => sum | (FLAGS[name.trim()] ?? 0), 0) : undefined
  return {
    segments: rules(root['SegmentRules']).map((r) => given({
      description: text(r['Description']), kind: KINDS[text(r['KindFilter']) ?? ''], required: flags(r['RequiredFlags']), excluded: flags(r['ExcludedFlags']),
      color: color(r['StrokeColor']), width: typeof r['StrokeWidth'] === 'number' ? r['StrokeWidth'] : undefined,
      dash: DASHES.find((d) => d === r['DashStyle']), arrow: typeof r['ShowArrow'] === 'boolean' ? r['ShowArrow'] : undefined,
    }) as SegmentRule),
    markers: rules(root['MarkerRules']).map((r) => given({
      description: text(r['Description']), filter: (Object.keys(MARKER_FILTERS) as MarkerRule['filter'][]).find((f) => f === r['Filter']) ?? 'All',
      commands: Array.isArray(r['RawCommandIds']) ? r['RawCommandIds'].filter((c) => typeof c === 'number') : undefined,
      marker: text(r['MarkerType']), circle: color(r['CircleColor']),
    }) as MarkerRule),
  }
}
export function writeMissionStyle(style: MissionStyle): string {
  const nameOf = (table: Readonly<Record<string, unknown>>, v: unknown) => Object.keys(table).find((k) => table[k] === v)
  const names = (v: number | undefined) => v === undefined ? undefined : Object.keys(FLAGS).filter((k) => FLAGS[k] && v & FLAGS[k]).join(', ') || 'None'
  const color = (c: string | undefined) => c && netColor(c)
  // JSON leaves out what is undefined, as TP's does what is null
  return JSON.stringify({
    SegmentRules: style.segments.map((r) => ({
      Description: r.description, KindFilter: r.kind && nameOf(KINDS, r.kind), RequiredFlags: names(r.required), ExcludedFlags: names(r.excluded),
      StrokeColor: color(r.color), StrokeWidth: r.width, DashStyle: r.dash, ShowArrow: r.arrow,
    })),
    MarkerRules: style.markers.map((r) => ({
      Description: r.description, Filter: r.filter === 'All' ? undefined : r.filter, RawCommandIds: r.commands, MarkerType: r.marker, CircleColor: color(r.circle),
    })),
  }, null, 2)
}
