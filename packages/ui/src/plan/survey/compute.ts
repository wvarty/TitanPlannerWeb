/** What a survey's settings come to: its points, photos and numbers, and the rows it puts into the mission. */
import { faceMission, facePasses, facePhotos, faceStats, type FacePass } from '@tgcs/core/grid/face-map.ts'
import type { Home } from '@tgcs/core/mission/editor.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { polygonArea, distanceText } from '@tgcs/core/mission/polygons.ts'
import { simpleSurveyMission, surveyMission, type SurveyMission } from '@tgcs/core/mission/survey-mission.ts'
import { cameraView, durationText, surveyFootprints, surveyPoints, surveyStats, type GroundAt, type SurveyPoint } from '@tgcs/core/mission/survey.ts'
import { spaced } from './cards.tsx'
import type { OpenSurvey } from './state.ts'

export interface Stat { name: string; value: string; small?: boolean; hint?: string }
export interface Result {
  paths: LatLng[][]
  waypoints: LatLng[]
  photos: LatLng[]
  footprints: LatLng[][]
  stats: Stat[]
  /** What is wrong with it; then there is nothing to add */
  problem: string | undefined
  points: SurveyPoint[]
  passes: FacePass[]
}
export interface Context {
  home: Home | undefined
  frame: number
  ground: GroundAt
  feet: boolean
}
const dash = '–'
const short = (meters: number, feet: boolean) => (feet ? `${(meters * 3.2808399).toFixed(meters < 10 ? 1 : 0)} ft` : `${meters.toFixed(meters < 10 ? 1 : 0)} m`)
/** TP GridUI.cs 830 */
function areaOf(m2: number, feet: boolean): string {
  const t = (v: number) => String(Number(v.toFixed(2)))
  if (feet) return m2 * 10.7639104 < 21_780 ? `${(m2 * 10.7639104).toFixed(0)} ft²` : m2 / 4046.8564224 < 640 ? `${t(m2 / 4046.8564224)} acres` : `${t(m2 / 2_589_988.11)} mi²`
  return m2 < 1e4 ? `${m2.toFixed(0)} m²` : m2 < 1e6 ? `${t(m2 / 1e4)} ha` : `${t(m2 / 1e6)} km²`
}
const pixel = (meters: number, feet: boolean) => (feet ? `${(meters * 39.3700787).toFixed(2)} in/px` : `${(meters * 100).toFixed(2)} cm/px`)
const none: Omit<Result, 'stats' | 'problem'> = { paths: [], waypoints: [], photos: [], footprints: [], points: [], passes: [] }

export function compute(open: OpenSurvey, c: Context): Result {
  try {
    return open.kind === 'face' ? face(open, c) : open.kind === 'simple' ? simple(open, c) : survey(open, c)
  } catch (e) {
    return { ...none, stats: [], problem: e instanceof Error ? e.message : String(e) }
  }
}
const runs = (points: readonly SurveyPoint[]) => points.filter((p) => p.tag !== 'M')
export const homeOf = (h: Home | undefined): LatLng | undefined => h && { lat: h.lat, lng: h.lng }

function survey({ survey: set, area, lens }: OpenSurvey, { home, frame, ground, feet }: Context): Result {
  const s = { ...spaced(set, lens), home: homeOf(home) }
  const points = surveyPoints(area, s)
  const camera = s.camera !== ''
  const view = cameraView(lens, s.altitude)
  const t = surveyStats(points, area, { speed: s.speed, photoDistance: s.photoDistance, home: homeOf(home), ground, resolution: camera ? view.resolution : undefined })
  const homeAsl = home?.alt ?? ground(area[0]!) ?? 0
  const has = points.length > 0
  const of = (text: string) => (has ? text : dash)
  const lensed = (text: string) => (has && camera ? text : dash)
  const isPhoto = (p: SurveyPoint) => p.tag === 'M' || (s.photoDistance > 0 && (p.tag === 'SM' || p.tag === 'ME'))
  return {
    paths: has ? [runs(points)] : [], waypoints: runs(points), photos: s.showPhotos ? points.filter(isPhoto) : [], points, passes: [],
    footprints: s.showFootprints && camera ? surveyFootprints(points, lens, { forward: s.forward, heading: s.holdHeading ? s.heading : undefined, frame, homeAsl, ground }).map((f) => f.corners) : [],
    problem: has ? undefined : 'No line crosses the area: bring the lines closer together, or make the area larger.',
    stats: [
      { name: 'Flight time', value: of(durationText(t.time)), hint: 'With the way there and back, at four fifths of the flying speed' },
      { name: 'Distance', value: of(distanceText(t.distance, feet)), hint: 'With the way there and back' },
      { name: 'Photos', value: of(String(t.photos)) }, { name: 'Area', value: areaOf(t.area, feet) }, { name: 'Resolution', value: lensed(pixel(view.resolution, feet)), hint: 'What a pixel covers on the ground' },
      { name: 'Lines', value: of(String(t.lines)), small: true }, { name: 'Line spacing', value: of(short(s.lineDistance, feet)), small: true }, { name: 'Photo spacing', value: of(s.photoDistance > 0 ? short(s.photoDistance, feet) : dash), small: true },
      { name: 'Photo every', value: of(s.photoDistance > 0 ? durationText(t.photoInterval) : dash), small: true },
      { name: 'Footprint', value: lensed(`${short(view.width, feet)} x ${short(view.height, feet)}`), small: true, hint: 'What a photo covers on the ground' },
      { name: 'Turn diameter', value: of(short(t.turnDiameter, feet)), small: true, hint: 'At a 45° bank. A plane needs lines this far apart to turn from one into the next.' },
      { name: 'Slowest shutter', value: lensed(t.shutter === undefined ? dash : `1/${Math.trunc(t.shutter)}`), small: true, hint: 'Any slower, and a photo is blurred by more than half a pixel' },
      { name: 'Ground height', value: of(t.ground ? `${short(t.ground[0], feet)} to ${short(t.ground[1], feet)}` : dash), small: true, hint: 'The lowest and the highest ground under the lines, above sea level' },
    ],
  }
}
function simple({ simple: s, area }: OpenSurvey, { home, feet }: Context): Result {
  const at = homeOf(home)
  const points = surveyPoints(area, {
    altitude: s.altitude, lineDistance: s.lineDistance, photoDistance: s.photos ? s.photoDistance : 0, angle: s.angle, startFrom: s.startFrom, startPoint: s.startPoint, home: at, overshoot: s.overshoot,
    leadIn: [0, 0], minLaneSeparation: 0, fromOvershoot: false, pattern: 'grid', width: 0, crossGrid: false, laps: 1, clockwiseLaps: 0, closeFirstLap: false,
  })
  const t = surveyStats(points, area, { speed: s.speed, photoDistance: s.photoDistance, home: at })
  const has = points.length > 0
  return {
    ...none, paths: has ? [runs(points)] : [], waypoints: s.photos ? points : runs(points), points, problem: has ? undefined : 'No line crosses the area: bring the lines closer together, or make the area larger.',
    stats: [
      { name: 'Area', value: areaOf(Math.abs(polygonArea(area)), feet) }, { name: 'Distance', value: has ? distanceText(t.distance, feet) : dash, hint: 'With the way there and back' },
      { name: 'Lines', value: has ? String(t.lines) : dash }, { name: 'Line spacing', value: short(s.lineDistance, feet) },
    ],
  }
}
function face({ face: s, faceLens: lens, area }: OpenSurvey, { ground, feet }: Context): Result {
  const passes = facePasses(area, s, lens)
  const view = cameraView(lens, s.distance)
  const t = faceStats(passes, s, lens)
  const { passDistance, photoDistance } = facePhotos(s, lens)
  const has = passes.length > 0
  const heights = area.map(ground).filter((h) => h !== undefined)
  const of = (text: string) => (has ? text : dash)
  const shutter = s.speed / (view.resolution / 2)
  return {
    ...none, passes, paths: has ? [passes.flatMap((p) => p.path)] : [], waypoints: passes.flatMap((p) => p.path), problem: has ? undefined : 'There is nothing to fly: no pass fits the face.',
    stats: [
      { name: 'Flight time', value: of(durationText(t.time)), hint: 'At four fifths of the flying speed' }, { name: 'Distance', value: of(distanceText(t.distance, feet)) }, { name: 'Photos', value: of(String(t.photos)) },
      { name: 'Passes', value: of(String(passes.length)) }, { name: 'Resolution', value: pixel(view.resolution, feet) },
      { name: 'Pass spacing', value: short(passDistance, feet), small: true }, { name: 'Photo spacing', value: short(photoDistance, feet), small: true }, { name: 'Photo every', value: of(durationText(t.photoInterval)), small: true },
      { name: 'Footprint', value: `${short(view.width, feet)} x ${short(view.height, feet)}`, small: true }, { name: 'Slowest shutter', value: `1/${Math.max(1, Math.trunc(shutter))}`, small: true, hint: 'Any slower, and a photo is blurred by more than half a pixel' },
      { name: 'Turn diameter', value: of(short(t.turnDiameter, feet)), small: true, hint: 'At a 35° bank' }, { name: 'First pass at', value: of(short(passes[0]?.alt ?? 0, feet)), small: true },
      { name: 'Ground height', value: heights.length ? `${short(Math.min(...heights), feet)} to ${short(Math.max(...heights), feet)}` : dash, small: true, hint: 'The lowest and the highest ground along the toe, above sea level' },
    ],
  }
}

/** The rows for the mission. Throws what the person has to put right. */
export function missionOf(open: OpenSurvey, r: Result, o: { frame: number; home: Home | undefined; rows: number; speedAfter: number | undefined }): SurveyMission {
  if (r.problem) throw new Error(r.problem)
  if (open.kind === 'simple') return { items: simpleSurveyMission(r.points, open.simple.speed, open.simple.photos, o.frame), jumps: [] }
  const s = open.kind === 'survey' ? open.survey : open.face
  if (s.flights > 1 && !s.takeoffAndLand) throw new Error('Each flight of a split survey needs a takeoff and landing: add them, or don’t split it.')
  return open.kind === 'survey' ? surveyMission(r.points, spaced(open.survey, open.lens), o) : faceMission(r.passes, open.face, open.faceLens, o)
}
