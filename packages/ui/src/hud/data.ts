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
  /** the lowest safe airspeed, when the vehicle's parameters say */
  minSpeed?: number | undefined
  alt: number
  targetAlt: number
  /** home's altitude above sea level; 0 until home is set */
  homeAlt: number
  /** the vehicle's place from a fixed point on the ground, home once it is set, and its height, in meters: for the grid on the ground */
  north: number
  east: number
  height: number
  verticalSpeed: number
  /** the same in m/s, for the bar beside the tape */
  climb: number
  speedUnit: string
  altUnit: string
  distUnit: string
  mode: string
  wpno: number
  wpDist: number
  /** bearing to the waypoint */
  targetBearing: number
  windDir: number
  windSpeed: number
  xtrackError: number
  turnRate: number
  aoa: number
  ssa: number
  critAoa: number
  batteries: { voltage: number; current: number; remaining: number; cells?: number | undefined }[]
  batteryLevel: 'ok' | 'low' | 'critical'
  gps: number
  gps2: number
  ekf: number
  vibe: [number, number, number]
  load: number
  prearmOk: boolean
  safety: boolean
  failsafe: boolean
  message: string
  /** MAV_SEVERITY of the message */
  severity: number
  items: { label: string; value: string }[]
}

export interface HudOptions {
  /** what is behind the symbols: the horizon, or nothing (video or the 3D map shows through) */
  background: 'horizon' | 'none'
  /** OSD color */
  color: string
  ground: 'brown' | 'green'
  /** the grid on the ground */
  mesh: boolean
  hide: ReadonlySet<HudPart>
  /** other words in the places of EKF and VIBE: a plugin's */
  icons?: Partial<Record<'ekf' | 'vibe', { text: string; color: string }>> | undefined
}
export type HudPart = 'heading' | 'speed' | 'altitude' | 'attitude' | 'xtrack' | 'link' | 'aoa' | 'battery' | 'gps' | 'vibe' | 'ekf' | 'prearm' | 'wp' | 'wind'

export const defaultHudOptions: HudOptions = { background: 'horizon', color: '#fff', ground: 'brown', mesh: true, hide: new Set() }

/** Nothing connected. */
export const emptyHud: HudData = {
  connected: false, armed: false, roll: 0, pitch: 0, heading: 0, groundcourse: 0, targetHeading: 0, azToMav: 0, distToHome: 0,
  airspeed: 0, groundspeed: 0, targetSpeed: 0, accelAir: 0, lowAirspeed: false, lowGroundspeed: false, alt: 0, targetAlt: 0, homeAlt: 0,
  north: 0, east: 0, height: 0, verticalSpeed: 0, climb: 0, speedUnit: 'm/s', altUnit: 'm', distUnit: 'm', mode: '', wpno: 0, wpDist: 0, targetBearing: 0, windDir: 0, windSpeed: 0,
  xtrackError: 0, turnRate: 0, aoa: 0, ssa: 0, critAoa: 25, batteries: [], batteryLevel: 'ok', gps: 0, gps2: 0, ekf: 0, vibe: [0, 0, 0],
  load: 0, prearmOk: false, safety: false, failsafe: false, message: '', severity: 6, items: [],
}
