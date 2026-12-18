/**
 * The lines a survey flies over an area, or along a corridor, or in a spiral, and what its camera sees from them. TP
 * ExtLibs/Utilities/Grid.cs and Grid/GridUI.cs. The lines' angle is from the UTM grid's north, as TP has it.
 */
import { formatFixed } from './dotnet.ts'
import { bearingOf, DEG, distanceOf, fromUtm, listToUtm, newpos, toUtm, type LatLng, type LatLngAlt } from './geodesy.ts'
import { toAsl } from './items.ts'
import { offsetPolygon, type XY } from './offset.ts'
import { polygonArea, type Corners } from './polygons.ts'

/** S and E: the ends of a line with its lead in and overshoot. SM and ME: where it enters and leaves the area. M: a photo. */
export type SurveyTag = 'S' | 'SM' | 'M' | 'ME' | 'E'
export interface SurveyPoint extends LatLngAlt {
  tag: SurveyTag
}
export const START_FROM = ['Home', 'BottomLeft', 'TopLeft', 'BottomRight', 'TopRight', 'Point'] as const
export type StartFrom = (typeof START_FROM)[number]

/** Meters, degrees. Pairs are for the lines flown out and those flown back. */
export interface SurveyLines {
  altitude: number
  lineDistance: number
  /** Between photos, 0 for none */
  photoDistance: number
  angle: number
  startFrom: StartFrom
  /** For 'Home' */
  home?: LatLng | undefined
  /** For 'Point' */
  startPoint?: LatLng | undefined
  overshoot: readonly [number, number]
  leadIn: readonly [number, number]
  /** Lines left out between one and the next, for a plane that turns wider than they are apart */
  minLaneSeparation: number
  /** The next line is the nearest to the end of the overshoot, not to the end of the line */
  fromOvershoot: boolean
}
export const SURVEY_LINES: SurveyLines = {
  altitude: 100, lineDistance: 50, photoDistance: 0, angle: 0, startFrom: 'Home', overshoot: [0, 0], leadIn: [0, 0], minLaneSeparation: 0, fromOvershoot: false,
}

/** More than these is a distance mistyped, and would take minutes to lay out and draw. */
export const MOST_LINES = 5000
export const MOST_POINTS = 50000
/** What its message says is for the user. */
export class SurveyTooLargeError extends Error {
  override name = 'SurveyTooLargeError'
}
function checkSize(lines: number, points: number): void {
  if (lines > MOST_LINES) throw new SurveyTooLargeError(`The survey has more than ${MOST_LINES} lines: set the lines further apart, or make the area smaller.`)
  if (points > MOST_POINTS) throw new SurveyTooLargeError(`The survey has more than ${MOST_POINTS} points: set the photos or the lines further apart, or make the area smaller.`)
}
/** Adds to a survey's points what is in meters on its UTM grid. */
function collect(zone: number, alt: number): { points: SurveyPoint[]; add: (p: XY, tag: SurveyTag) => void } {
  const points: SurveyPoint[] = []
  return {
    points,
    add: (p, tag) => {
      checkSize(0, points.push({ ...fromUtm({ x: p.x, y: p.y, zone }), alt, tag }))
    },
  }
}

const length = (a: XY, b: XY): number => Math.hypot(b.x - a.x, b.y - a.y)
const same = (a: XY, b: XY): boolean => a.x === b.x && a.y === b.y
function move(p: XY, bearing: number, meters: number): XY {
  const a = (90 - bearing) * DEG
  return { x: p.x + meters * Math.cos(a), y: p.y + meters * Math.sin(a) }
}
const heading = (a: XY, b: XY): number => Math.atan2(b.x - a.x, b.y - a.y) / DEG
const nearest = <T>(list: readonly T[], of: (t: T) => number): T => list.reduce((best, t) => (of(t) < of(best) ? t : best))

/** The corner of the area nearest to where the survey starts from. */
function startCorner(corners: readonly XY[], zone: number, { startFrom, home, startPoint }: Pick<SurveyLines, 'startFrom' | 'home' | 'startPoint'>): XY {
  const x = corners.map((c) => c.x)
  const y = corners.map((c) => c.y)
  const at = startFrom === 'Point' ? startPoint : home
  const from = startFrom === 'Home' || startFrom === 'Point' ? (at ? toUtm(at, zone) : corners[0]!)
    : { x: startFrom.endsWith('Left') ? Math.min(...x) : Math.max(...x), y: startFrom.startsWith('Bottom') ? Math.min(...y) : Math.max(...y) }
  return nearest(corners, (c) => length(from, c))
}

/** How far inside the area a negative lead in or overshoot has a line start or end. */
const inset = (distance: number): number => Math.max(0, -distance)
interface Lane {
  p1: XY
  p2: XY
  /** Where the whole line starts, which the photos are counted from: side by side from line to line */
  base: XY
}
/** Parallel lines over an area, flown to and fro. TP Grid.CreateGrid. */
export function gridSurvey(area: Corners, options: Partial<SurveyLines>): SurveyPoint[] {
  const o = { ...SURVEY_LINES, ...options }
  const utm = listToUtm(area)
  const zone = utm[0]?.zone
  if (zone === undefined) return []
  const distance = Math.max(0.1, o.lineDistance)
  const spacing = o.photoDistance === 0 ? 0 : Math.max(0.1, o.photoDistance)
  const { angle } = o

  const x = utm.map((c) => c.x)
  const y = utm.map((c) => c.y)
  const [left, right, bottom, top] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]
  const across = Math.hypot(right - left, top - bottom)
  const out = across / 2 + distance
  let base = move(move({ x: (left + right) / 2, y: (bottom + top) / 2 }, angle - 90, out), angle + 180, out)
  const simple: Lane[] = []
  // a line that leaves the area and comes back is several
  const split: Lane[] = []
  for (let n = 0; n < (across + distance * 2) / distance; n++, base = move(base, angle + 90, distance)) {
    const end = move(base, angle, across + distance * 2)
    const side = (p: XY) => (end.x - base.x) * (p.y - base.y) - (end.y - base.y) * (p.x - base.x)
    const crossings: XY[] = []
    utm.forEach((a, i) => {
      const b = utm[(i + 1) % utm.length]!
      const [sa, sb] = [side(a), side(b)]
      // a corner belongs to one side of the line, so that a line through it crosses once or not at all
      if (sa < 0 === sb < 0) return
      const r = sa / (sa - sb)
      crossings.push({ x: a.x + r * (b.x - a.x), y: a.y + r * (b.y - a.y) })
    })
    const from = base
    crossings.sort((a, b) => length(from, a) - length(from, b))
    const lanes = crossings.length > 2 ? split : simple
    for (let i = 0; i + 1 < crossings.length; i += 2) lanes.push({ p1: crossings[i]!, p2: crossings[i + 1]!, base })
    checkSize(simple.length + split.length, 0)
  }
  const lanes = [...simple, ...split]
  if (lanes.length === 0) return []

  const { points, add } = collect(zone, o.altitude)
  const start = startCorner(utm, zone, o)
  // a bit more than whole lanes, to be clear of the one that far away
  const apart = o.minLaneSeparation === 0 ? 0 : (o.minLaneSeparation + 0.5) * distance
  let lane = nearestLane(start, lanes, 0, angle)
  let last = length(lane.p1, start) < length(lane.p2, start) ? lane.p1 : lane.p2
  for (;;) {
    const outward = length(lane.p1, last) < length(lane.p2, last)
    const way = outward ? 0 : 1
    const [a, b] = outward ? [lane.p1, lane.p2] : [lane.p2, lane.p1]
    const along = outward ? angle : angle + 180
    let end = last
    const [enter, leave] = [inset(o.leadIn[way]), length(a, b) - inset(o.overshoot[way])]
    // one shorter than what a lead in and an overshoot inside the area take off it isn't flown
    if (enter < leave) {
      const first = move(a, along, -o.leadIn[way])
      add(first, 'S')
      add(enter > 0 ? first : a, 'SM')
      if (spacing > 0) {
        const into = length(lane.base, a) % spacing
        for (let d = outward ? spacing - into : into; d < leave; d += spacing) if (d >= enter) add(move(a, along, d), 'M')
      }
      end = move(b, along, o.overshoot[way])
      add(o.overshoot[way] < 0 ? end : b, 'ME')
      add(end, 'E')
      last = b
    }
    lanes.splice(lanes.indexOf(lane), 1)
    if (lanes.length === 0) return points
    lane = nearestLane(o.fromOvershoot ? end : last, lanes, apart, angle)
  }
}
/** TP Grid.findClosestLine: the nearest at least so far across the lines, or of those the furthest across. */
function nearestLane(from: XY, lanes: readonly Lane[], apart: number, angle: number): Lane {
  const toEnd = (l: Lane) => Math.min(length(from, l.p1), length(from, l.p2))
  if (apart === 0) return nearest(lanes, toEnd)
  const a = (90 - angle) * DEG
  const across = lanes.map((l) => Math.abs((l.p1.x - from.x) * Math.sin(a) - (l.p1.y - from.y) * Math.cos(a)))
  const far = across.filter((d) => d >= apart)
  const least = far.length > 0 ? Math.min(...far) : Math.max(...across)
  // two as far on either side are so but for rounding
  return nearest(lanes.filter((_, i) => across[i]! >= least - 1e-6), toEnd)
}

/** Lanes side by side along a path, flown to and fro. TP Grid.CreateCorridor. */
export function corridorSurvey(path: Corners, width: number, options: Partial<SurveyLines>): SurveyPoint[] {
  const o = { ...SURVEY_LINES, ...options }
  let utm: XY[] = listToUtm(path).filter((p, i, all) => i === 0 || !same(p, all[i - 1]!))
  const zone = path[0] && toUtm(path[0]).zone
  if (zone === undefined || utm.length < 2) return []
  const distance = Math.max(0.1, o.lineDistance)
  const spacing = o.photoDistance === 0 ? 0 : Math.max(0.1, o.photoDistance)
  if (o.startFrom !== 'Home') utm = utm.reverse()
  const { points, add } = collect(zone, o.altitude)
  const side = Math.trunc(width / distance / 2)
  checkSize(side * 2 + 1, 0)
  for (let lane = -side, way = 1; lane <= side; lane++, way = -way) {
    const corners = beside(utm, distance * lane * way)
    corners.forEach((p, i) => {
      const before = corners[i - 1]
      if (!before) {
        add(p, 'S')
        add(p, 'SM')
        return
      }
      const meters = length(before, p)
      if (spacing > 0) for (let d = meters % spacing; d < meters; d += spacing) add(move(before, heading(before, p), d), 'M')
      if (i < corners.length - 1) add(p, 'S')
      else {
        add(p, 'ME')
        add(p, 'E')
      }
    })
    utm = [...utm].reverse()
  }
  return points
}
/** The most that a corner goes out, as so many times the distance to the side: Clipper's own limit, for a turn of 120 degrees. */
const MITER_LIMIT = 2
/**
 * A path so far to the right of another, its corners where its sides meet. A sharper one is cut off, from abeam of the
 * corner on one side to abeam of it on the other. TP Grid.GenerateOffsetPath.
 */
export function beside(path: readonly XY[], meters: number): XY[] {
  return path.flatMap((p, i) => {
    const before = path[i - 1]
    const after = path[i + 1]
    if (!before || !after) return before || after ? [move(p, heading(before ?? p, before ? p : after!) + 90, meters)] : []
    const [into, out] = [heading(before, p), heading(p, after)]
    const half = ((out - into) / 2) * DEG
    const miter = 1 / Math.abs(Math.cos(half))
    if (miter > MITER_LIMIT) return meters === 0 ? [p] : [move(p, into + 90, meters), move(p, out + 90, meters)]
    // the headings may be a turn apart, which has their middle point the other way
    return [move(p, (into + out) / 2 + 90, meters / Math.cos(half))]
  })
}

export interface Spiral {
  /** The most rounds flown. The first is the area's outline. */
  laps: number
  /** The first so many are clockwise, the rest counterclockwise; -1 for all of them */
  clockwiseLaps: number
  /** The first round starts at its last corner, so that it goes all the way round */
  closeFirstLap: boolean
}
/**
 * Round an area and into it: one line, with corners, as far as each round is in one piece. TP Grid.CreateRotary, which
 * makes no photos.
 */
export function spiralSurvey(area: Corners, spiral: Spiral, options: Partial<SurveyLines>): SurveyPoint[] {
  const o = { ...SURVEY_LINES, ...options }
  const utm = listToUtm(area)
  const zone = utm[0]?.zone
  if (zone === undefined) return []
  const distance = Math.max(0.1, o.lineDistance)
  const outline = utm.map((p) => ({ x: p.x * 1000, y: p.y * 1000 }))
  const spacing = o.photoDistance === 0 ? 0 : Math.max(0.1, o.photoDistance)
  const lines: XY[][] = []
  let whole = false
  let at = startCorner(utm, zone, o)
  for (let lap = 0; lap < spiral.laps; lap++) {
    const parts = offsetPolygon(outline, -distance * 1000 * lap)
    if (parts.length === 0) break
    checkSize(lap + 1, 0)
    // between the pieces of a round it flies over what isn't the area
    const goesOn = whole && parts.length === 1
    whole = parts.length === 1
    for (const part of parts) {
      const round = part.map((p) => ({ x: p.x / 1000, y: p.y / 1000 }))
      if (lap < spiral.clockwiseLaps || spiral.clockwiseLaps < 0) round.reverse()
      const from = at
      at = nearest(round, (p) => length(from, p))
      const i = round.indexOf(at)
      const turned = [...round.slice(i), ...round.slice(0, i)]
      if (lap === 0 && spiral.clockwiseLaps !== 1 && spiral.closeFirstLap) turned.unshift(turned.at(-1)!)
      // back to its first corner, to leave the clockwise rounds cleanly
      if (lap === spiral.clockwiseLaps - 1) turned.push(turned[0]!)
      if (goesOn) lines.at(-1)!.push(...turned)
      else lines.push(turned)
    }
  }
  const { points, add } = collect(zone, o.altitude)
  for (const line of lines) {
    add(line[0]!, 'S')
    add(line[0]!, 'SM')
    // the first photo is where it starts; from there on they are as far apart round the corners
    let next = 0
    line.slice(1).forEach((p, i, rest) => {
      const before = line[i]!
      const meters = length(before, p)
      if (spacing > 0) for (; next < meters; next += spacing) add(move(before, heading(before, p), next), 'M')
      next -= meters
      if (i < rest.length - 1) add(p, 'S')
    })
    add(line.at(-1)!, 'ME')
    add(line.at(-1)!, 'E')
  }
  return points
}

export interface SurveyPattern extends SurveyLines, Spiral {
  pattern: 'grid' | 'corridor' | 'spiral'
  /** Of a corridor */
  width: number
  /** More lines across the others, from where those end */
  crossGrid: boolean
}
export const surveyPoints = (area: Corners, o: SurveyPattern): SurveyPoint[] => {
  const points = o.pattern === 'corridor' ? corridorSurvey(area, o.width, o) : o.pattern === 'spiral' ? spiralSurvey(area, o, o) : gridSurvey(area, o)
  return o.crossGrid && points.length > 0 ? [...points, ...gridSurvey(area, { ...o, angle: o.angle + 90, startFrom: 'Point', startPoint: points.at(-1) })] : points
}

/** The way the lines start out: along the area's longest side. TP GridUI.getAngleOfLongestSide. */
export function longestSide(area: Corners): number {
  let best = 0
  let angle = 0
  area.forEach((p, i) => {
    const last = area.at(i - 1)!
    if (distanceOf(p, last) <= best) return
    best = distanceOf(p, last)
    angle = bearingOf(p, last)
  })
  return (angle + 360) % 360
}

// ---- the camera ----

/** Millimeters and pixels, the sensor's width across the way the camera's top faces. */
export interface Camera {
  name: string
  focalLength: number
  sensorWidth: number
  sensorHeight: number
  imageWidth: number
  imageHeight: number
}
export interface CameraView {
  /** Meters on the ground */
  width: number
  height: number
  /** Meters a pixel covers */
  resolution: number
}
export const cameraView = (c: Camera, altitude: number): CameraView => {
  const height = (c.sensorHeight * altitude) / c.focalLength
  return { width: (c.sensorWidth * altitude) / c.focalLength, height, resolution: height / c.imageHeight }
}
/** Degrees. `forward`: the photos' shorter side is along the lines; otherwise the camera is mounted sideways. */
export function cameraAngles(c: Camera, forward = true): { across: number; along: number } {
  const angle = (size: number) => (Math.atan(size / (2 * c.focalLength)) / DEG) * 2
  return forward ? { across: angle(c.sensorWidth), along: angle(c.sensorHeight) } : { across: angle(c.sensorHeight), along: angle(c.sensorWidth) }
}
/** How far apart the photos and the lines are for photos that share so many percent. TP GridUI.doCalc. */
export function cameraSpacing(c: Camera, altitude: number, overlap: number, sidelap: number, forward = true): { photoDistance: number; lineDistance: number } {
  const { width, height } = cameraView(c, altitude)
  const [across, along] = forward ? [width, height] : [height, width]
  // the least a line distance can be set to
  return { photoDistance: (1 - overlap / 100) * along, lineDistance: Math.max(0.3, (1 - sidelap / 100) * across) }
}

export type GroundAt = (p: LatLng) => number | undefined
/**
 * Where a camera that points straight down sees the ground: the corners ahead on the right, ahead on the left, behind on the
 * left and behind on the right. TP ImageProjection.calc without roll and pitch. `asl`: the camera's height; `flat`: the
 * ground's where `ground` doesn't know it.
 */
export function photoFootprint(at: LatLng, asl: number, bearing: number, angles: { across: number; along: number }, ground: GroundAt, flat = 0): LatLng[] {
  const across = Math.tan((angles.across / 2) * DEG)
  const along = Math.tan((angles.along / 2) * DEG)
  const corner = Math.atan2(across, along) / DEG
  const slope = Math.hypot(across, along)
  return [corner, -corner, corner - 180, -corner - 180].map((turn) => {
    // out along the ground until the camera's line of sight goes under it
    const STEP = 100
    const MOST = 20000
    const over = (d: number) => asl - d / slope - (ground(newpos(at, bearing + turn, d)) ?? flat)
    let near = over(0)
    for (let d = 0; d < MOST && near > 0; d += STEP) {
      const far = over(d + STEP)
      if (far <= 0) return newpos(at, bearing + turn, d + (STEP * near) / (near - far))
      near = far
    }
    return { lat: at.lat, lng: at.lng }
  })
}
/**
 * The ground each photo covers, along the way the vehicle flies there or the heading it holds. None where the camera would
 * be at or under the ground.
 */
export function surveyFootprints(points: readonly SurveyPoint[], camera: Camera, { forward = true, heading: held, frame, homeAsl, ground }:
  { forward?: boolean; heading?: number | undefined; frame: number; homeAsl: number; ground: GroundAt }): { photo: number; corners: LatLng[] }[] {
  const out: { photo: number; corners: LatLng[] }[] = []
  let bearing = 0
  points.forEach((p, i) => {
    const last = points[i - 1]
    if (last && (last.lat !== p.lat || last.lng !== p.lng)) bearing = bearingOf(last, p)
    if (p.tag !== 'M') return
    const under = ground(p)
    const asl = toAsl(p.alt, frame, homeAsl, under)
    if (asl - (under ?? homeAsl) > 0) out.push({ photo: i, corners: photoFootprint(p, asl, held ?? bearing, cameraAngles(camera, forward), ground, homeAsl) })
  })
  return out
}

// ---- the numbers under the map ----

export interface SurveyStats {
  /** Square meters */
  area: number
  /** Meters, with the way from home and back */
  distance: number
  photos: number
  lines: number
  /** Seconds, at four fifths of the speed */
  time: number
  /** Seconds */
  photoInterval: number
  /** Meters, at a 45 degree bank */
  turnDiameter: number
  /** The lowest and the highest ground under the points, above sea level */
  ground: [number, number] | undefined
  /** A shutter speed of 1 over this: any slower, and a photo is blurred by more than half a pixel */
  shutter: number | undefined
}
/** `speed` in m/s, `resolution` in meters a pixel covers. TP GridUI.domainUpDown1_ValueChanged. */
export function surveyStats(points: readonly SurveyPoint[], area: Corners, { speed, photoDistance, home, ground, resolution }:
  { speed: number; photoDistance: number; home?: LatLng | undefined; ground?: GroundAt; resolution?: number | undefined }): SurveyStats {
  const ends = home && points.length > 0 ? distanceOf(home, points[0]!) + distanceOf(points.at(-1)!, home) : 0
  const distance = points.reduce((sum, p, i) => (i === 0 ? sum : sum + distanceOf(points[i - 1]!, p)), ends)
  const heights = ground ? points.map(ground).filter((h) => h !== undefined) : []
  return {
    area: polygonArea(area), distance, photos: points.filter((p) => p.tag === 'M').length, lines: Math.trunc(points.filter((p) => p.tag === 'S' || p.tag === 'E').length / 2),
    time: distance / (speed * 0.8), photoInterval: photoDistance / speed, turnDiameter: (2 * speed * speed) / 9.808,
    ground: heights.length > 0 ? [heights.reduce((a, b) => Math.min(a, b)), heights.reduce((a, b) => Math.max(a, b))] : undefined,
    shutter: resolution ? Math.trunc(speed / (resolution / 2)) : undefined,
  }
}
/** TP GridUI.secondsToNice */
export function durationText(seconds: number): string {
  if (!(seconds >= 0) || seconds === Infinity) return '–'
  if (seconds < 60) return `${formatFixed(seconds, 2)} s`
  const whole = Math.round(seconds)
  const two = (n: number) => String(n).padStart(2, '0')
  const [h, m, s] = [Math.trunc(whole / 3600), Math.trunc(whole / 60) % 60, whole % 60]
  return h > 0 ? `${h}:${two(m)}:${two(s)} h` : `${m}:${two(s)} min`
}
