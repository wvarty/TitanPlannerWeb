import { hudColors, type HudColors } from './look.ts'

/** What the HUD shows, already in the units the user chose. */
export interface HudData {
  connected: boolean
  /** its link was lost: the last of what came, drawn light gray as TP's HUD with connected false (HUD.cs 2293) */
  lost?: boolean
  armed: boolean
  /** when it last armed, ms: ARMED shows for 8 s */
  armedAt?: number | undefined
  roll: number
  pitch: number
  heading: number
  groundcourse: number
  /** nav_bearing: where the autopilot is steering */
  targetHeading: number
  /** bearing from home to the vehicle */
  azToMav: number
  distToHome: number
  airspeed: number
  groundspeed: number
  targetSpeed: number
  accelAir: number
  lowAirspeed: boolean
  lowGroundspeed: boolean
  /** the lowest safe airspeed, when the vehicle's parameters say: Snipes marks it on its tape */
  minSpeed?: number | undefined
  alt: number
  targetAlt: number
  /** home's altitude above sea level; 0 until home is set */
  homeAlt: number
  /** the vehicle's place from home, NaN until that is set, and its height, in meters: for the grid on the ground */
  north: number
  east: number
  /** the same, and from the nearest whole degrees until home is set: Snipes' grid, which is always there */
  around?: { north: number; east: number } | undefined
  height: number
  /** m/s */
  climb: number
  /** the same as a pilot reads it, feet a minute with feet: Snipes' VS */
  verticalSpeed: number
  /** the speed's unit in 1 m/s: TP shows the climb in it too */
  speedPerMeter: number
  speedUnit: string
  altUnit: string
  distUnit: string
  mode: string
  wpno: number
  wpDist: number
  /** bearing to the waypoint */
  targetBearing: number
  /** how near its target the vehicle counts as there, in meters */
  wpRadius: number
  /** it is about there: Titan leaves the target and its ETA out (titan/rules.ts targetShown) */
  atTarget: boolean
  windDir: number
  windSpeed: number
  xtrackError: number
  turnRate: number
  aoa: number
  ssa: number
  critAoa: number
  /** degrees the way down as it is felt leans to the right of the vehicle's own: where the ball of a turn indicator rolls to. Snipes' */
  slip: number
  batteries: { voltage: number; current: number; remaining: number; cells?: number | undefined }[]
  batteryLevel: 'ok' | 'low' | 'critical'
  gps: number
  gps2: number
  /** how many satellites the first one uses */
  satellites: number
  ekf: number
  vibe: [number, number, number]
  load: number
  /** %, 0 once packets stop coming */
  linkQuality: number
  prearmOk: boolean
  safety: boolean
  failsafe: boolean
  message: string
  /** MAV_SEVERITY of the message */
  severity: number
  /** the user's own readouts; `name` is the field's */
  items: { label: string; value: string; name?: string }[]
}

/** The user's readouts in TP's order, by their fields' names. */
export const byName = (items: HudData['items']): HudData['items'] => items.toSorted((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'en'))

/**
 * TP HudStyle: Titan is the fighter-style one (titan/), Legacy the one before it (legacy/). Snipes (snipes/) is ours, by the
 * maintainer: the HUD of the mocks, which this had before TP's two. Recon (recon/) is the Recon theme's.
 */
export type HudStyle = 'titan' | 'snipes' | 'recon' | 'legacy'
/** TP HudTextSize: how large Titan's text is */
export type HudTextSize = 'large' | 'medium' | 'small'

export interface HudOptions {
  style: HudStyle
  textSize: HudTextSize
  /** what is behind the symbols: the horizon, or nothing (video or the 3D map shows through) */
  background: 'horizon' | 'none'
  /** it is the map that shows through: its picture is left as it is, with no shade of the HUD's over it */
  overMap?: boolean
  /** Recon's: a shade round the picture */
  vignette?: boolean
  /** of the marks and texts, and of where the autopilot is going */
  color: string
  target: string
  /** each from its top to its bottom */
  sky: HudColors['sky']
  ground: HudColors['ground']
  hide: ReadonlySet<HudPart>
  /** other words in the places of the EKF and the vibration: a plugin's */
  icons?: Partial<Record<'ekf' | 'vibe', { text: string; color: string }>> | undefined
}
export type HudPart = 'heading' | 'speed' | 'altitude' | 'attitude' | 'xtrack' | 'link' | 'aoa' | 'battery' | 'gps' | 'vibe' | 'ekf' | 'prearm' | 'wp' | 'wind'

const { text, ...rest } = hudColors()
export const defaultHudOptions: HudOptions = { style: 'titan', textSize: 'medium', background: 'horizon', color: text, ...rest, hide: new Set() }

/** Nothing connected. */
export const emptyHud: HudData = {
  connected: false, armed: false, roll: 0, pitch: 0, heading: 0, groundcourse: 0, targetHeading: 0, azToMav: 0, distToHome: 0,
  airspeed: 0, groundspeed: 0, targetSpeed: 0, accelAir: 0, lowAirspeed: false, lowGroundspeed: false, alt: 0, targetAlt: 0, homeAlt: 0,
  north: NaN, east: NaN, around: { north: 0, east: 0 }, height: 0, climb: 0, verticalSpeed: 0, speedPerMeter: 1, speedUnit: 'm/s', altUnit: 'm', distUnit: 'm', mode: '', wpno: 0, wpDist: 0, targetBearing: 0, wpRadius: 0, atTarget: false, windDir: 0, windSpeed: 0,
  xtrackError: 0, turnRate: 0, aoa: 0, ssa: 0, critAoa: 25, slip: 0, batteries: [], batteryLevel: 'ok', gps: 0, gps2: 0, satellites: 0, ekf: 0, vibe: [0, 0, 0],
  load: 0, linkQuality: 0, prearmOk: false, safety: false, failsafe: false, message: '', severity: 6, items: [],
}
