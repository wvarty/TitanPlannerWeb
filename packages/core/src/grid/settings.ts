/** What the survey windows remember, under TP's keys. Grid/GridUI.cs loadsettings and savesettings, SimpleGridUI.cs, Plugins/FaceMap/FaceMapUI.cs. Altitudes and speeds are in the display's units there, the rest in meters. */
import { SURVEY_DEFAULTS, type SurveySettings, type SurveyTrigger } from '../mission/survey-mission.ts'
import { longestSide, START_FROM, type StartFrom } from '../mission/survey.ts'
import { polygonArea } from '../mission/polygons.ts'
import type { LatLng } from '../mission/geodesy.ts'
import type { DisplayUnits } from '../util/units.ts'
import { FACE_MAP_DEFAULTS, type FaceMapSettings } from './face-map.ts'

/** A setting's text; '' where there is none */
export type Read = (key: string) => string
export type Written = Record<string, string>

function reader(prefix: string, read: Read) {
  return {
    /** One that doesn't fit is left as it was. */
    number(key: string, otherwise: number, least: number, most: number, per = 1): number {
      const text = read(prefix + key).trim()
      const v = Number(text) / per
      return text !== '' && v >= least && v <= most ? v : otherwise
    },
    bool(key: string, otherwise: boolean): boolean {
      const text = read(prefix + key).toLowerCase()
      return text === 'true' ? true : text === 'false' ? false : otherwise
    },
  }
}
const text = (v: string | number | boolean) => (typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'number' ? String(Number(v.toFixed(6))) : v)
const written = (prefix: string, o: Record<string, string | number | boolean>): Written => Object.fromEntries(Object.entries(o).map(([k, v]) => [prefix + k, text(v)]))

const trigger = (s: ReturnType<typeof reader>, otherwise: SurveyTrigger): SurveyTrigger =>
  s.bool('trigdist', false) ? 'distance' : s.bool('digicam', false) ? 'digicam' : s.bool('repeatservo', false) ? 'repeat servo'
    // TP says nothing of the fourth way: none of the three is on
    : s.bool('trigdist', true) ? otherwise : 'set servo'
const servos = (s: ReturnType<typeof reader>): Pick<SurveySettings, 'repeatServo' | 'setServo'> => ({
  repeatServo: { servo: s.number('repeatservo_no', 5, 1, 32), pwm: s.number('repeatservo_pwm', 1100, 0, 5000), seconds: s.number('repeatservo_cycle', 2, 0.1, 5000) },
  setServo: { servo: s.number('setservo_no', 5, 1, 32), low: s.number('setservo_low', 1100, 0, 5000), high: s.number('setservo_high', 1900, 0, 5000) },
})
const triggerOut = (s: Pick<SurveySettings, 'trigger' | 'onlyLines' | 'repeatServo' | 'setServo'>) => ({
  trigdist: s.trigger === 'distance', digicam: s.trigger === 'digicam', repeatservo: s.trigger === 'repeat servo', breakstopstart: s.onlyLines,
  repeatservo_no: s.repeatServo.servo, repeatservo_pwm: s.repeatServo.pwm, repeatservo_cycle: s.repeatServo.seconds,
  setservo_no: s.setServo.servo, setservo_low: s.setServo.low, setservo_high: s.setServo.high,
})

/** The survey of an area as the window opens: what was set the last time, along the area's longest side. */
export function loadSurvey(read: Read, units: DisplayUnits, area: readonly LatLng[], plane: boolean): SurveySettings {
  const d: SurveySettings = { ...SURVEY_DEFAULTS, angle: Math.round(longestSide(area.map((p) => ({ ...p })))), speed: plane ? 12 : SURVEY_DEFAULTS.speed }
  if (read('grid_camera') === '' && read('grid_alt') === '') return d
  const s = reader('grid_', read)
  const pair = (key: string, was: readonly [number, number]): [number, number] => [s.number(`${key}1`, was[0], -999, 9999), s.number(`${key}2`, was[1], -999, 9999)]
  const from = read('grid_startfrom') as StartFrom
  return {
    ...d, ...servos(s), camera: read('grid_camera'),
    altitude: s.number('alt', d.altitude, 1, 99999, units.alt.multiplier), forward: s.bool('camdir', d.forward), setSpeed: s.bool('usespeed', d.setSpeed),
    speed: s.number('speed', d.speed, 0.1, 360, units.speed.multiplier), takeoffAndLand: s.bool('autotakeoff', d.takeoffAndLand), returnToLaunch: s.bool('autotakeoff_RTL', d.returnToLaunch),
    lineDistance: s.number('dist', d.lineDistance, 0.3, 9999), overshoot: pair('overshoot', d.overshoot), leadIn: pair('leadin', d.leadIn),
    // a corner's number means nothing for another area
    startFrom: START_FROM.includes(from) && from !== 'Point' ? from : d.startFrom,
    overlap: s.number('overlap', d.overlap, 0, 99.9), sidelap: s.number('sidelap', d.sidelap, 0, 99.9), photoDistance: s.number('spacing', d.photoDistance, 0, 5000),
    crossGrid: s.bool('crossgrid', d.crossGrid), pattern: s.bool('spiral', false) ? 'spiral' : s.bool('corridor', false) ? 'corridor' : 'grid', width: s.number('corridorwidth', d.width, 1, 5000),
    trigger: trigger(s, d.trigger), onlyLines: s.bool('breakstopstart', d.onlyLines),
    spline: s.bool('copter_spline', d.spline), delay: s.number('copter_delay', d.delay, 0, 9999), holdHeading: s.bool('copter_headinghold_chk', d.holdHeading),
    minLaneSeparation: s.number('min_lane_separation', d.minLaneSeparation, 0, 9999), fromOvershoot: s.bool('optimize', d.fromOvershoot),
    laps: s.number('laps', d.laps, 1, 9999), clockwiseLaps: s.number('clockwise_laps', d.clockwiseLaps, -1, 9999), closeFirstLap: s.bool('match_spiral_perimeter', d.closeFirstLap),
    showPhotos: s.bool('internals', d.showPhotos), showFootprints: s.bool('footprints', d.showFootprints),
  }
}
/** `corridor`, `corridorwidth` and `optimize` are ours: TP forgets them. */
export const saveSurvey = (s: SurveySettings, units: DisplayUnits): Written => written('grid_', {
  camera: s.camera, alt: s.altitude * units.alt.multiplier, angle: s.angle, camdir: s.forward, usespeed: s.setSpeed, speed: s.speed * units.speed.multiplier,
  autotakeoff: s.takeoffAndLand, autotakeoff_RTL: s.returnToLaunch, dist: s.lineDistance, overshoot1: s.overshoot[0], overshoot2: s.overshoot[1],
  leadin1: s.leadIn[0], leadin2: s.leadIn[1], startfrom: s.startFrom, overlap: s.overlap, sidelap: s.sidelap, spacing: s.photoDistance, crossgrid: s.crossGrid,
  spiral: s.pattern === 'spiral', corridor: s.pattern === 'corridor', corridorwidth: s.width, ...triggerOut(s), copter_spline: s.spline, copter_delay: s.delay,
  copter_headinghold_chk: s.holdHeading, min_lane_separation: s.minLaneSeparation, optimize: s.fromOvershoot, laps: s.laps, clockwise_laps: s.clockwiseLaps,
  match_spiral_perimeter: s.closeFirstLap, internals: s.showPhotos, footprints: s.showFootprints,
})

export interface SimpleSettings {
  altitude: number
  angle: number
  lineDistance: number
  startFrom: StartFrom
  startPoint?: LatLng | undefined
  overshoot: readonly [number, number]
  /** Waypoints along the lines, so far apart */
  photos: boolean
  photoDistance: number
  speed: number
}
export function loadSimple(read: Read, units: DisplayUnits, area: readonly LatLng[]): SimpleSettings {
  const s = reader('simplegrid_', read)
  const size = Math.abs(polygonArea(area.map((p) => ({ ...p }))))
  return {
    altitude: s.number('alt', 100, 5, 9999, units.alt.multiplier), angle: Math.round(longestSide(area.map((p) => ({ ...p })))), startFrom: 'Home',
    lineDistance: s.number('dist', size > 10_000 ? Math.max(0.1, Math.trunc(Math.sqrt(size)) / 10) : 50, 0.1, 99999), overshoot: [s.number('overshoot1', 0, 0, 9999), s.number('overshoot2', 0, 0, 9999)],
    photos: s.bool('internals', true), photoDistance: s.number('spacing', 50, 0.1, 5000), speed: s.number('speed', 5, 0.1, 360, units.speed.multiplier),
  }
}
/** `internals`, `spacing` and `speed` are ours: TP forgets them. */
export const saveSimple = (s: SimpleSettings, units: DisplayUnits): Written => written('simplegrid_', {
  alt: s.altitude * units.alt.multiplier, angle: s.angle, dist: s.lineDistance, overshoot1: s.overshoot[0], overshoot2: s.overshoot[1],
  internals: s.photos, spacing: s.photoDistance, speed: s.speed * units.speed.multiplier,
})

export function loadFace(read: Read, units: DisplayUnits): FaceMapSettings {
  const d = FACE_MAP_DEFAULTS
  if (read('facemap_camera') === '' && read('facemap_distance') === '') return d
  const s = reader('facemap_', read)
  const { dist } = units
  return {
    ...d, ...servos(s), camera: read('facemap_camera'), benchHeight: s.number('benchheight', d.benchHeight, 0.3, 99999, dist.multiplier), angle: s.number('benchangle', d.angle, 1, 90),
    otherSide: s.bool('facedir', d.otherSide), takeoffAndLand: s.bool('autotakeoff', d.takeoffAndLand), returnToLaunch: s.bool('autotakeoff_RTL', d.returnToLaunch),
    pathHome: s.bool('followpathhome', d.pathHome), bermDepth: s.number('bermdepth', d.bermDepth, 1, 9999), benches: s.number('numbenches', d.benches, 1, 9999),
    ownPitch: s.bool('unlockcampitch', d.ownPitch), pitch: s.number('campitch', d.pitch, 0, 89), toeHeight: s.number('toeheight', d.toeHeight, -9999, 9999),
    extraPhotos: s.bool('extraimages', d.extraPhotos), photoWait: s.number('copter_delay', d.photoWait, 0, 60), setSpeed: s.bool('usespeed', d.setSpeed),
    speed: s.number('speed', d.speed, 0.1, 360, units.speed.multiplier), distance: s.number('distance', d.distance, 1, 9999, dist.multiplier),
    overlap: s.number('overlap', d.overlap, 0, 99), sidelap: s.number('sidelap', d.sidelap, 0, 99), firstPass: s.number('height_test', d.firstPass, 1, 9999), toePasses: s.number('toepoint_runs', d.toePasses, 0, 9999),
    trigger: trigger(s, d.trigger), onlyLines: s.bool('breakstopstart', d.onlyLines),
  }
}
export const saveFace = (s: FaceMapSettings, units: DisplayUnits): Written => written('facemap_', {
  camera: s.camera, benchheight: s.benchHeight * units.dist.multiplier, benchangle: s.angle, facedir: s.otherSide, autotakeoff: s.takeoffAndLand, autotakeoff_RTL: s.returnToLaunch,
  followpathhome: s.pathHome, bermdepth: s.bermDepth, numbenches: s.benches, campitch: s.pitch, unlockcampitch: s.ownPitch, toeheight: s.toeHeight, extraimages: s.extraPhotos,
  copter_delay: s.photoWait, usespeed: s.setSpeed, speed: s.speed * units.speed.multiplier, distance: s.distance * units.dist.multiplier, overlap: s.overlap, sidelap: s.sidelap,
  height_test: s.firstPass, toepoint_runs: s.toePasses, ...triggerOut(s),
})
