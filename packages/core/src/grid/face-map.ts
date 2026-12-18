/**
 * Photos of a quarry's face, a bank or a wall: passes along the foot of it, one above the other, with the camera turned to
 * it. TP Plugins/FaceMap/FaceMap.cs CreateCorridor and FaceMapUI.cs BUT_Accept_Click. SI units and degrees.
 */
import { XMLParser } from 'fast-xml-parser'
import { MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import { formatDouble, formatRoundTrip, FormatError, parseDouble, roundEven } from '../mission/dotnet.ts'
import { bearingOf, DEG, distanceOf, fromUtm, listToUtm, newpos, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import { newItem, plainFrame } from '../mission/items.ts'
import { escapeXml } from '../mission/survey-file.ts'
import { SURVEY_DEFAULTS, type SurveyMission, type SurveyMissionOptions, type SurveySettings } from '../mission/survey-mission.ts'
import { beside, cameraAngles, cameraView, type Camera } from '../mission/survey.ts'
import { SI_UNITS, type DisplayUnits } from '../util/units.ts'

type Shared = 'camera' | 'overlap' | 'sidelap' | 'speed' | 'setSpeed' | 'takeoffAndLand' | 'returnToLaunch' | 'flights' | 'trigger' | 'onlyLines' | 'repeatServo' | 'setServo'
export interface FaceMapSettings extends Pick<SurveySettings, Shared> {
  benchHeight: number
  /** How steep it is: 90 is upright */
  angle: number
  benches: number
  /** How far back the next bench stands */
  bermDepth: number
  /** How high the foot of the lowest bench is */
  toeHeight: number
  /** Flies along the other side of the line drawn, facing back to it */
  otherSide: boolean
  /** From the camera to the face */
  distance: number
  /** Its own pitch, not square to the face */
  ownPitch: boolean
  /** How far down the camera looks */
  pitch: number
  /** Flies back along the last pass when that ends away from home */
  pathHome: boolean
  /** Of the first pass above the toe */
  firstPass: number
  /** More passes as low as the first, each with the camera further down to the toe */
  toePasses: number
  extraPhotos: boolean
  /** Seconds to wait for each of them */
  photoWait: number
}
export const FACE_MAP_DEFAULTS: FaceMapSettings = {
  camera: '', overlap: 50, sidelap: 60, speed: 2, setSpeed: true, takeoffAndLand: true, returnToLaunch: true, flights: 1, trigger: 'distance', onlyLines: true,
  repeatServo: SURVEY_DEFAULTS.repeatServo, setServo: SURVEY_DEFAULTS.setServo,
  benchHeight: 10, angle: 90, benches: 1, bermDepth: 5, toeHeight: 0, otherSide: false, distance: 10, ownPitch: false, pitch: 0, pathHome: true,
  firstPass: 5, toePasses: 0, extraPhotos: false, photoWait: 3,
}

export interface FacePass {
  /** Its corners, as they are flown */
  path: LatLng[]
  alt: number
  /** How far down the camera looks, at most 90 */
  pitch: number
  bench: number
  /** How far the camera is in from the toe line, towards the face */
  inward: number
  /** Whether the face is on the left as it is flown */
  faceLeft: boolean
}
export interface FacePhotos {
  /** Meters between passes, along the face */
  passDistance: number
  photoDistance: number
  /** What the camera sees of the face up and down, degrees */
  angle: number
}
export function facePhotos(s: FaceMapSettings, camera: Camera): FacePhotos {
  const { width, height } = cameraView(camera, s.distance)
  return { passDistance: Math.max(0.1, (1 - s.overlap / 100) * height), photoDistance: Math.max(0.1, (1 - s.sidelap / 100) * width), angle: cameraAngles(camera).along }
}
export const facePitch = (s: FaceMapSettings): number => (s.ownPitch ? s.pitch : 90 - s.angle)

const MAX_PASSES = 2000
/** MAV_MOUNT_MODE, the command's seventh parameter. The only one ArduPilot has for it, whatever is sent. */
const MAVLINK_TARGETING = 2
/** The passes over each bench, from the lowest up. `toe`: the line along the foot of the face. */
export function facePasses(toe: readonly LatLng[], s: FaceMapSettings, camera: Camera): FacePass[] {
  const line = listToUtm(toe).filter((p, i, all) => i === 0 || p.x !== all[i - 1]!.x || p.y !== all[i - 1]!.y)
  const zone = line[0]?.zone
  if (zone === undefined || line.length < 2) return []
  const { passDistance, angle: view } = facePhotos(s, camera)
  const pitch = facePitch(s)
  const up = passDistance * Math.sin(s.angle * DEG)
  const back = (height: number) => height / Math.tan(s.angle * DEG)
  const levels = roundEven((s.benchHeight - s.firstPass) / up) + 1
  if (levels < 1) return []
  if ((levels + s.toePasses) * s.benches > MAX_PASSES) throw new Error('That makes too many passes: check the camera and the overlap.')
  const passes: FacePass[] = []
  let out = true
  for (let bench = 0; bench < s.benches; bench++)
    for (let n = 0; n < levels + s.toePasses; n++) {
      const height = s.firstPass + Math.max(0, n - s.toePasses) * up
      const inward = back(height) + bench * (s.bermDepth + back(s.benchHeight)) - s.distance * Math.cos(pitch * DEG)
      // the line's right is where it is flown, until it is gone along the other way
      const right = -inward * (s.otherSide ? -1 : 1) * (out ? 1 : -1)
      passes.push({
        path: beside(out ? line : line.toReversed(), right).map((p) => fromUtm({ ...p, zone })),
        alt: s.distance * Math.sin(pitch * DEG) + height + bench * s.benchHeight + s.toeHeight,
        pitch: Math.min(90, pitch + Math.max(0, s.toePasses - n) * view * (1 - s.overlap / 100)),
        bench, inward, faceLeft: out !== s.otherSide,
      })
      out = !out
    }
  return passes
}

/** Seconds it holds at each waypoint, for the turn to the face to be over. TP AddWP */
const HOLD = 3
const CLEAR = 10
/** From the end of the last pass back to the side it began on. */
const wayHome = (passes: readonly FacePass[], s: FaceMapSettings): LatLng[] => (s.pathHome && passes.length % 2 === 1 ? passes.at(-1)!.path.toReversed() : [])

export function faceMission(passes: readonly FacePass[], s: FaceMapSettings, camera: Camera, { frame, home, rows = 0, speedAfter }: SurveyMissionOptions): SurveyMission {
  const items: MissionItem[] = []
  const add = (command: number, values: Partial<MissionItem> = {}) => items.push(newItem(command, { frame, ...values }))
  // the altitude of home in the frame
  const base = plainFrame(frame) === MAV_FRAME.GLOBAL ? (home?.alt ?? 0) : 0
  const { photoDistance } = facePhotos(s, camera)
  const yaw = (heading: number) => add(MAV_CMD.CONDITION_YAW, { p1: heading })
  const fly = (p: LatLng, alt: number) => add(MAV_CMD.WAYPOINT, { p1: HOLD, lat: p.lat, lng: p.lng, alt })
  const photo = () => {
    // param 5, "shoot"
    add(MAV_CMD.DO_DIGICAM_CONTROL, { lat: 1 })
    if (s.photoWait > 0) add(MAV_CMD.DELAY, { p1: s.photoWait })
  }
  const triggerEvery = (meters: number) => add(MAV_CMD.DO_SET_CAM_TRIGG_DIST, { p1: meters })
  const pulse = (count: number) => add(MAV_CMD.DO_REPEAT_SERVO, { p1: s.repeatServo.servo, p2: s.repeatServo.pwm, p3: count, p4: s.repeatServo.seconds })
  const photosOn = (on: boolean) => {
    if (s.trigger === 'distance' && s.onlyLines) triggerEvery(on ? photoDistance : 0)
    else if (s.trigger === 'repeat servo' && s.onlyLines) pulse(on ? 999 : 0)
    else if (s.trigger === 'set servo') add(MAV_CMD.DO_SET_SERVO, { p1: s.setServo.servo, p2: on ? s.setServo.low : s.setServo.high })
  }
  // where a photo is a waypoint of its own
  const shoot = s.trigger === 'digicam' ? () => add(MAV_CMD.DO_DIGICAM_CONTROL, { lat: 1 }) : s.trigger === 'repeat servo' && !s.onlyLines ? () => pulse(1) : undefined
  const always = s.trigger === 'distance' && !s.onlyLines

  const takeoffs: number[] = []
  const flights = Math.max(1, Math.min(s.flights, passes.length))
  for (let n = 0; n < flights; n++) {
    const flown = passes.slice(Math.round((passes.length * n) / flights), Math.round((passes.length * (n + 1)) / flights))
    const first = flown[0]
    if (!first) continue
    // over the first pass, or over home where that is higher
    const entry = CLEAR + Math.max(base, first.alt)
    if (s.takeoffAndLand) {
      takeoffs.push(rows + items.length)
      add(MAV_CMD.TAKEOFF, { p1: 20, alt: entry })
    }
    fly(first.path[0]!, entry)
    if (s.setSpeed) add(MAV_CMD.DO_CHANGE_SPEED, { p2: s.speed })
    let pitch: number | undefined
    let at: LatLngAlt | undefined
    flown.forEach((pass, i) => {
      const heading = (from: LatLng, to: LatLng) => (bearingOf(from, to) + (pass.faceLeft ? -90 : 90) + 360) % 360
      if (pass.pitch !== pitch) {
        // the autopilot keeps the angle and no mode: param 7 would not come back from it
        add(MAV_CMD.DO_MOUNT_CONTROL, { p1: -Math.round(pass.pitch * 10) / 10, alt: MAVLINK_TARGETING })
        pitch = pass.pitch
      }
      const start = pass.path[0]!
      if (i > 0 && s.extraPhotos) photo()
      const facing = heading(start, pass.path[1]!)
      // up past the edge of the berm before it goes in over it
      if (at && pass.bench !== flown[i - 1]!.bench) {
        yaw(facing)
        fly(at, pass.alt)
      }
      yaw(facing)
      fly(start, pass.alt)
      if (always && i === 0) triggerEvery(photoDistance)
      photosOn(true)
      pass.path.slice(1).forEach((to, leg) => {
        const from = pass.path[leg]!
        const face = heading(from, to)
        if (leg > 0 && s.extraPhotos) photo()
        yaw(face)
        if (s.extraPhotos) {
          photo()
          // the wait is a waypoint to the autopilot, which ends the yaw
          yaw(face)
        }
        if (shoot) {
          const length = distanceOf(from, to)
          const way = bearingOf(from, to)
          shoot()
          for (let d = photoDistance; d < length; d += photoDistance) {
            yaw(face)
            fly(newpos(from, way, d), pass.alt)
            shoot()
          }
          yaw(face)
        }
        fly(to, pass.alt)
      })
      if (shoot) shoot()
      photosOn(false)
      at = { ...pass.path.at(-1)!, alt: pass.alt }
    })
    if (s.extraPhotos) photo()
    if (always) triggerEvery(0)
    if (n === flights - 1) {
      const last = passes.at(-1)!
      for (const p of wayHome(passes, s).slice(1)) {
        fly(p, last.alt)
        at = { ...p, alt: last.alt }
      }
    }
    add(MAV_CMD.DO_MOUNT_CONTROL, { alt: MAVLINK_TARGETING })
    if (s.setSpeed && speedAfter !== undefined) add(MAV_CMD.DO_CHANGE_SPEED, { p2: speedAfter })
    if (!s.takeoffAndLand) continue
    if (s.returnToLaunch || !home) {
      add(MAV_CMD.RETURN_TO_LAUNCH)
      continue
    }
    const exit = Math.max(base + CLEAR, at!.alt)
    if (exit > at!.alt) fly(at!, exit)
    fly(home, exit)
    add(MAV_CMD.LAND, { lat: home.lat, lng: home.lng, alt: base })
  }
  const several = takeoffs.length > 1 ? takeoffs : []
  return { items, jumps: several.map((row) => newItem(MAV_CMD.DO_JUMP, { frame, p1: row + several.length + 1, p2: 1 })) }
}

export interface FaceMapStats {
  /** Meters, along the passes and between them */
  distance: number
  photos: number
  /** Seconds, at four fifths of the speed */
  time: number
  photoInterval: number
  /** Meters, at a 35 degree bank */
  turnDiameter: number
}
export function faceStats(passes: readonly FacePass[], s: FaceMapSettings, camera: Camera): FaceMapStats {
  const lengthOf = (path: readonly LatLng[]) => path.reduce((sum, p, i) => (i === 0 ? 0 : sum + distanceOf(path[i - 1]!, p)), 0)
  const { photoDistance } = facePhotos(s, camera)
  const along = passes.reduce((sum, p) => sum + lengthOf(p.path), 0)
  const between = passes.reduce((sum, p, i) => {
    const last = passes[i - 1]
    return last ? sum + Math.hypot(distanceOf(last.path.at(-1)!, p.path[0]!), p.alt - last.alt) : 0
  }, 0)
  const distance = along + between + lengthOf(wayHome(passes, s))
  return {
    distance, photos: passes.reduce((sum, p) => sum + Math.floor(lengthOf(p.path) / photoDistance) + 1, 0),
    time: distance / (s.speed * 0.8), photoInterval: photoDistance / s.speed, turnDiameter: (2 * s.speed * s.speed) / (9.808 * Math.tan(35 * DEG)),
  }
}

/** The benches from the side: meters in from the toe line, and up from the lowest toe. */
export function faceOutline(s: FaceMapSettings): { x: number; y: number }[] {
  const deep = s.benchHeight / Math.tan(s.angle * DEG)
  const out = [{ x: 0, y: 0 }]
  for (let n = 1; n <= s.benches; n++) {
    const x = out.at(-1)!.x + deep
    out.push({ x, y: n * s.benchHeight }, { x: x + s.bermDepth, y: n * s.benchHeight })
  }
  return out
}

// ---- a .facemap file: TP's FaceMapData as XmlSerializer writes it ----

/** The bench's height, the distance and the speed are in the units shown, and the file doesn't say which. */
export function writeFaceMap(toe: readonly LatLng[], s: FaceMapSettings, units: DisplayUnits = SI_UNITS): string {
  const shown = (v: number) => Number(v.toFixed(6))
  const values: [string, string | number | boolean][] = [
    ['camera', s.camera], ['benchheight', shown(s.benchHeight * units.dist.multiplier)], ['angle', s.angle], ['facedirection', s.otherSide], ['speed', shown(s.speed * units.speed.multiplier)],
    ['usespeed', s.setSpeed], ['autotakeoff', s.takeoffAndLand], ['autotakeoff_RTL', s.returnToLaunch], ['extraimages', s.extraPhotos], ['height_test', s.firstPass], ['toepoint_runs', s.toePasses],
    ['splitmission', s.flights], ['bermdepth', s.bermDepth], ['numbenches', s.benches], ['camerapitch', facePitch(s)], ['toeheight', s.toeHeight], ['campitchunlock', s.ownPitch],
    ['dist', shown(s.distance * units.dist.multiplier)], ['overlap', s.overlap], ['sidelap', s.sidelap], ['spacing', 0], ['crossgrid', false], ['copter_delay', s.photoWait],
    ['trigdist', s.trigger === 'distance'], ['digicam', s.trigger === 'digicam'], ['repeatservo', s.trigger === 'repeat servo'], ['breaktrigdist', s.onlyLines],
    ['repeatservo_no', s.repeatServo.servo], ['repeatservo_pwm', s.repeatServo.pwm], ['repeatservo_cycle', s.repeatServo.seconds],
    ['setservo_no', s.setServo.servo], ['setservo_low', s.setServo.low], ['setservo_high', s.setServo.high],
    // which TP leaves out of its file, and passes over in one
    ['followpathhome', s.pathHome],
  ]
  const element = ([name, v]: [string, string | number | boolean]) => {
    const text = typeof v === 'number' ? formatDouble(v) : escapeXml(String(v))
    return text === '' ? `  <${name} />` : `  <${name}>${text}</${name}>`
  }
  return [
    '<?xml version="1.0" encoding="utf-8"?>', '<FaceMapData xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">', '  <poly>',
    ...toe.flatMap((p) => ['    <PointLatLngAlt>', `      <Lat>${formatRoundTrip(p.lat)}</Lat>`, `      <Lng>${formatRoundTrip(p.lng)}</Lng>`, '      <Alt>0</Alt>', '      <Tag />', '      <Tag2 />', '      <color />', '    </PointLatLngAlt>']),
    '  </poly>', ...values.map(element), '</FaceMapData>',
  ].join('\r\n')
}
/** What the file leaves out stays as it is by default. @throws FormatError */
export function readFaceMap(xml: string, units: DisplayUnits = SI_UNITS): { toe: LatLng[]; settings: FaceMapSettings } {
  const data = (new XMLParser({ parseTagValue: false, isArray: (name) => name === 'PointLatLngAlt' }).parse(xml.replace(/^\uFEFF/, '')) as Record<string, unknown>)['FaceMapData'] as Record<string, unknown> | undefined
  if (typeof data !== 'object' || data === null) throw new FormatError('This is not a face map file')
  const text = (key: string) => (typeof data[key] === 'string' && data[key] !== '' ? data[key] : undefined)
  const n = (key: string, otherwise: number, factor = 1) => {
    const t = text(key)
    return t === undefined ? otherwise : parseDouble(t) / factor
  }
  const yes = (key: string, otherwise: boolean) => {
    const t = text(key)
    return t === undefined ? otherwise : t === 'true' || t === '1'
  }
  const d = FACE_MAP_DEFAULTS
  const corners = (data['poly'] as { PointLatLngAlt?: Record<string, string>[] } | undefined)?.PointLatLngAlt ?? []
  return {
    toe: corners.map((p) => ({ lat: parseDouble(p['Lat'] ?? '0'), lng: parseDouble(p['Lng'] ?? '0') })),
    settings: {
      camera: text('camera') ?? '', benchHeight: n('benchheight', d.benchHeight, units.dist.multiplier), angle: n('angle', d.angle), otherSide: yes('facedirection', d.otherSide),
      speed: n('speed', d.speed, units.speed.multiplier), setSpeed: yes('usespeed', d.setSpeed), takeoffAndLand: yes('autotakeoff', d.takeoffAndLand), returnToLaunch: yes('autotakeoff_RTL', d.returnToLaunch),
      extraPhotos: yes('extraimages', d.extraPhotos), firstPass: n('height_test', d.firstPass), toePasses: n('toepoint_runs', d.toePasses), flights: n('splitmission', d.flights),
      bermDepth: n('bermdepth', d.bermDepth), benches: n('numbenches', d.benches), pitch: n('camerapitch', d.pitch), toeHeight: n('toeheight', d.toeHeight), ownPitch: yes('campitchunlock', d.ownPitch),
      // TP writes 0: it never puts the distance in
      distance: n('dist', 0, units.dist.multiplier) || d.distance, overlap: n('overlap', d.overlap), sidelap: n('sidelap', d.sidelap), photoWait: n('copter_delay', d.photoWait),
      trigger: yes('trigdist', false) ? 'distance' : yes('digicam', false) ? 'digicam' : yes('repeatservo', false) ? 'repeat servo' : 'set servo', onlyLines: yes('breaktrigdist', d.onlyLines),
      repeatServo: { servo: n('repeatservo_no', d.repeatServo.servo), pwm: n('repeatservo_pwm', d.repeatServo.pwm), seconds: n('repeatservo_cycle', d.repeatServo.seconds) },
      setServo: { servo: n('setservo_no', d.setServo.servo), low: n('setservo_low', d.setServo.low), high: n('setservo_high', d.setServo.high) },
      pathHome: yes('followpathhome', d.pathHome),
    },
  }
}
