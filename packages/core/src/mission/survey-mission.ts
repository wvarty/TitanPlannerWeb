/** A survey's points as mission rows. TP Grid/GridUI.cs BUT_Accept_Click, ExtLibs/SimpleGrid/SimpleGridUI.cs. */
import { MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import { roundAway } from './dotnet.ts'
import type { LatLng, LatLngAlt } from './geodesy.ts'
import type { MissionItem } from './item.ts'
import { newItem, plainFrame } from './items.ts'
import { SURVEY_LINES, type SurveyPattern, type SurveyPoint } from './survey.ts'

/** How the photos are taken: by the autopilot as it flies, at a waypoint each, or by a servo's pulses or its position. */
export type SurveyTrigger = 'distance' | 'digicam' | 'repeat servo' | 'set servo'
/** SI units. What the Survey window sets. */
export interface SurveySettings extends SurveyPattern {
  /** The camera's name, '' for none */
  camera: string
  /** The photos' shorter side along the lines */
  forward: boolean
  /** Percent */
  overlap: number
  sidelap: number
  speed: number
  /** Puts the speed into the mission */
  setSpeed: boolean
  takeoffAndLand: boolean
  /** Ends with RTL, not with a landing at home */
  returnToLaunch: boolean
  /** Flights the survey is split into */
  flights: number
  /** Seconds at each waypoint */
  delay: number
  /** Holds the heading while it flies the lines */
  holdHeading: boolean
  heading: number
  spline: boolean
  trigger: SurveyTrigger
  /** No photos in the turns. For 'distance' and 'repeat servo' */
  onlyLines: boolean
  repeatServo: { servo: number; pwm: number; seconds: number }
  setServo: { servo: number; low: number; high: number }
  /** What the map shows */
  showPhotos: boolean
  showFootprints: boolean
}
export const SURVEY_DEFAULTS: SurveySettings = {
  ...SURVEY_LINES, pattern: 'grid', width: 100, crossGrid: false, laps: 200, clockwiseLaps: 0, closeFirstLap: false,
  camera: '', forward: true, overlap: 50, sidelap: 60, speed: 5, setSpeed: false, takeoffAndLand: true, returnToLaunch: true, flights: 1,
  delay: 0, holdHeading: false, heading: 0, spline: false, trigger: 'distance', onlyLines: true,
  repeatServo: { servo: 5, pwm: 1100, seconds: 2 }, setServo: { servo: 5, low: 1100, high: 1900 }, showPhotos: false, showFootprints: false,
}

export interface SurveyMissionOptions {
  /** The altitude mode the PLAN screen is in */
  frame: number
  /** Above sea level */
  home: LatLngAlt | undefined
  /** The mission's rows, which the survey goes after */
  rows?: number
  /** Meters per second, set again after the survey: `missionSpeed` */
  speedAfter?: number | undefined
}
export interface SurveyMission {
  /** To add at the end of the mission */
  items: MissionItem[]
  /** To insert at its top, for a survey of several flights: each flight starts the mission again, at its own takeoff */
  jumps: MissionItem[]
}
const TAKEOFF_ALT = 30

/** The speed a copter flies a mission at, when it is known. */
export function missionSpeed(param: (name: string) => number | undefined): number | undefined {
  const cm = param('WPNAV_SPEED')
  const speed = cm === undefined ? param('WP_SPD') : cm / 100
  return speed !== undefined && speed > 0 ? speed : undefined
}

/**
 * The points of each flight. A flight ends with a whole line, and the next starts at that line's end, to fly the way to its
 * own first one. Where a line has corners, as a corridor's and a spiral's do, it can end at one and the next go on from there.
 */
export function splitSurvey(points: readonly SurveyPoint[], flights: number): SurveyPoint[][] {
  const each = roundAway(points.length / flights)
  const parts: SurveyPoint[][] = []
  let flight: SurveyPoint[] = []
  let from = 0
  for (let n = 1; n < flights; n++) {
    let cut = Math.min(points.length - 1, each * n)
    while (cut > from && points[cut]!.tag !== 'S') cut--
    // too few lines for so many flights
    if (cut <= from) continue
    flight.push(...points.slice(from, cut))
    const corner = points[cut]!
    from = cut
    if (points[cut + 1]?.tag === 'SM') {
      parts.push(flight)
      flight = [points[cut - 1]!]
    } else {
      parts.push([...flight, { ...corner, tag: 'ME' }, { ...corner, tag: 'E' }])
      flight = [corner, { ...corner, tag: 'SM' }]
      from++
    }
  }
  return points.length === 0 ? [] : [...parts, [...flight, ...points.slice(from)]]
}

export function surveyMission(points: readonly SurveyPoint[], s: SurveySettings, { frame, home, rows = 0, speedAfter }: SurveyMissionOptions): SurveyMission {
  const items: MissionItem[] = []
  const add = (command: number, values: Partial<MissionItem> = {}) => items.push(newItem(command, { frame, ...values }))
  // above home in any frame
  const above = (alt: number) => alt + (plainFrame(frame) === MAV_FRAME.GLOBAL ? (home?.alt ?? 0) : 0)
  let flown: SurveyPoint | undefined
  const fly = (p: SurveyPoint) => {
    flown = p
    if (s.holdHeading) add(MAV_CMD.CONDITION_YAW, { p1: s.heading })
    const spline = s.spline && s.delay <= 0 && (p.tag === 'S' || p.tag === 'SM')
    add(spline ? MAV_CMD.SPLINE_WAYPOINT : MAV_CMD.WAYPOINT, { p1: Math.max(0, s.delay), lat: p.lat, lng: p.lng, alt: p.alt })
  }
  const triggerEvery = (meters: number) => add(MAV_CMD.DO_SET_CAM_TRIGG_DIST, { p1: meters, p3: 1 })
  const pulse = (count: number) => add(MAV_CMD.DO_REPEAT_SERVO, { p1: s.repeatServo.servo, p2: s.repeatServo.pwm, p3: count, p4: s.repeatServo.seconds })
  const setServo = (pwm: number) => add(MAV_CMD.DO_SET_SERVO, { p1: s.setServo.servo, p2: pwm })
  /** What a line starts and ends with */
  const photos: ((on: boolean) => void) | undefined =
    s.trigger === 'distance' && s.onlyLines ? (on) => triggerEvery(on ? s.photoDistance : 0)
      : s.trigger === 'repeat servo' && s.onlyLines ? (on) => pulse(on ? 999 : 0)
        : s.trigger === 'set servo' ? (on) => setServo(on ? s.setServo.low : s.setServo.high) : undefined

  const takeoffs: number[] = []
  for (const flight of splitSurvey(points, s.flights)) {
    if (s.takeoffAndLand) {
      takeoffs.push(rows + items.length)
      add(MAV_CMD.TAKEOFF, { p1: 20, alt: above(TAKEOFF_ALT) })
    }
    if (s.setSpeed) add(MAV_CMD.DO_CHANGE_SPEED, { p2: s.speed })
    let last: SurveyPoint | undefined
    let triggered = false
    for (const p of flight) {
      // a point can be a line's end, a photo's and the area's edge at once
      const moved = !flown || p.lat !== flown.lat || p.lng !== flown.lng || p.alt !== flown.alt
      if (!last) fly(p)
      else if (p.tag === 'M') {
        if (s.trigger === 'digicam') {
          if (moved) fly(p)
          // param 5, "shoot"
          add(MAV_CMD.DO_DIGICAM_CONTROL, { p1: 1, lat: 1 })
        } else if (s.trigger === 'repeat servo' && !s.onlyLines) {
          if (moved) fly(p)
          pulse(1)
        }
      } else if (p.tag === 'S' || p.tag === 'E') {
        if (moved) fly(p)
      } else if (photos) {
        if (moved) fly(p)
        photos(p.tag === 'SM')
      } else if (s.trigger === 'distance') {
        if (p.tag === 'ME' && triggered && moved) fly(p)
      }
      if (last && s.trigger === 'distance' && !s.onlyLines && !triggered) {
        triggerEvery(s.photoDistance)
        triggered = true
      }
      last = p
    }
    if (s.trigger === 'distance') triggerEvery(0)
    if (s.setSpeed && speedAfter !== undefined) add(MAV_CMD.DO_CHANGE_SPEED, { p2: speedAfter })
    if (s.takeoffAndLand) {
      if (s.returnToLaunch || !home) add(MAV_CMD.RETURN_TO_LAUNCH)
      else add(MAV_CMD.LAND, { lat: home.lat, lng: home.lng, alt: above(0) })
    }
  }
  const several = takeoffs.length > 1 ? takeoffs : []
  // a row's number on the vehicle is one more than its place in the list, as home is the first
  return { items, jumps: several.map((row) => newItem(MAV_CMD.DO_JUMP, { frame, p1: row + several.length + 1, p2: 1 })) }
}

/** The Simple Grid window's: the speed and the lines. `photos`: a waypoint at each photo too. */
export function simpleSurveyMission(points: readonly SurveyPoint[], speed: number, photos: boolean, frame: number): MissionItem[] {
  let last: LatLng | undefined
  return [
    newItem(MAV_CMD.DO_CHANGE_SPEED, { frame, p1: 1, p2: speed }),
    ...points.flatMap((p) => {
      if (p.tag === 'M' ? !photos : last?.lat === p.lat && last.lng === p.lng) return []
      if (p.tag !== 'M') last = p
      return [newItem(MAV_CMD.WAYPOINT, { frame, lat: p.lat, lng: p.lng, alt: p.alt })]
    }),
  ]
}
