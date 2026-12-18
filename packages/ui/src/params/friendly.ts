/** What the Standard and Advanced Params pages list, and under which groups. TP ConfigFriendlyParams.cs. */
import type { ParamMeta } from '@tpn/core/params/metadata.ts'

export type Mode = 'Standard' | 'Advanced'
export const ALL = 'All groups', FAVORITES = 'Favorites', OTHER = 'Other settings'

/** What the first part of a parameter's name stands for, without the number in one there are several of. */
export const groupNames: Readonly<Record<string, string>> = {
  ACRO: 'Acro mode', ADSB: 'ADS-B', AFS: 'Advanced failsafe', AHRS: 'Attitude and heading', AIRSPEED: 'Airspeed', ALT: 'Altitude', ARMING: 'Arming',
  AROT: 'Autorotation', ARSPD: 'Airspeed sensors', ATC: 'Attitude control', AUTOLAND: 'Autoland mode', AUTOTUNE: 'Autotune', AVD: 'Avoiding aircraft',
  AVOID: 'Avoiding obstacles', BAL: 'Balance bot', BARO: 'Barometers', BATT: 'Batteries', BCN: 'Beacons', BRD: 'Flight controller', BTN: 'Buttons', CAM: 'Cameras',
  CAN: 'CAN bus', CHUTE: 'Parachute', CIRCLE: 'Circle mode', COMPASS: 'Compasses', CRASH: 'Crash detection', CRUISE: 'Cruise', DID: 'Remote ID', DOCK: 'Dock mode',
  DSPOILER: 'Differential spoilers', EAHRS: 'External AHRS', EFI: 'Engine sensors', EK2: 'EKF2, the position estimate', EK3: 'EKF3, the position estimate',
  ESC: 'ESC telemetry', FBWB: 'Fly by wire B mode', FENCE: 'Geofence', FFT: 'Vibration analysis in flight', FHLD: 'Flow hold mode', FILT: 'Filters', FLAP: 'Flaps',
  FLOW: 'Optical flow', FLTMODE: 'Flight modes', FOLL: 'Follow mode', FRAME: 'Frame', FRSKY: 'FrSky telemetry', FS: 'Failsafe', FSTRATE: 'Fast rate loop',
  FWD: "Forward motor's battery", GEN: 'Generator', GNDEFF: 'Ground effect', GPS: 'GPS', GRIP: 'Gripper', GROUND: 'Ground steering', GUID: 'Guided mode',
  GUIDED: 'Guided mode', H: 'Helicopter', ICE: 'Combustion engine', IM: 'Collective stick', INS: 'Accelerometers and gyros', JS: 'Joystick', KFF: 'Feedforward mixes',
  LAND: 'Landing', LGR: 'Landing gear', LOG: 'Logs', LOIT: 'Loiter mode', MAN: 'Manual mode', MAV: 'MAVLink', MIS: 'Missions', MIXING: 'Elevon and V-tail mixing',
  MNT: 'Camera gimbals', MODE: 'Flight modes', MOT: 'Motors', MSP: 'MSP', NAVL: 'Navigation', NET: 'Network', NMEA: 'NMEA output', NTF: 'Lights and buzzer',
  OA: 'Path planning', OSD: 'OSD', PHLD: 'Position hold mode', PILOT: "Pilot's sticks", PLDP: 'Payload place', PLND: 'Precision landing', PRX: 'Proximity sensors',
  PSC: 'Position control', PTCH: 'Pitch control', PTCH2SRV: 'Pitch control', Q: 'VTOL', RALLY: 'Rally points', RC: 'Radio channels', RCMAP: 'Radio channel order',
  RELAY: 'Relays', RLL: 'Roll control', RLL2SRV: 'Roll control', RNGFND: 'Rangefinders', RPM: 'RPM sensors', RSSI: 'Radio signal strength', RTL: 'Return to launch',
  SAIL: 'Sailing', SCHED: 'Main loop', SCR: 'Scripting', SERIAL: 'Serial ports', SERVO: 'Servo outputs', SID: 'System identification', SIM: 'Simulator', SOAR: 'Soaring',
  SPRAY: 'Sprayer', SRTL: 'Smart RTL', STAT: 'Statistics', STEER2SRV: 'Ground steering', SURFTRAK: 'Surface tracking', TCAL: 'Temperature calibration',
  TECS: 'Speed and height control', TEMP: 'Temperature sensors', TERRAIN: 'Terrain', THR: 'Throttle', THROW: 'Throw mode', TKOFF: 'Takeoff', TUNE: 'Tuning with a knob',
  TURN: 'Turning', VISO: 'Visual odometry', VTX: 'Video transmitter', WENC: 'Wheel encoders', WINCH: 'Winch', WP: 'Waypoints', WPNAV: 'Waypoints',
  WVANE: 'Weathervaning', YAW2SRV: 'Yaw control', ZIGZ: 'ZigZag mode',
}
const known = (prefix: string): boolean => Object.hasOwn(groupNames, prefix)

export function prefixOf(name: string): string {
  const prefix = name.split('_')[0]!
  if (known(prefix)) return prefix
  const bare = prefix.replace(/\d+$/, '')
  // after the ninth of them they have letters, as RNGFNDA
  const lettered = bare.length > 1 ? bare.slice(0, -1) : bare
  return !known(bare) && known(lettered) ? lettered : bare
}

export interface Friendly { name: string; title: string; about: string; group: string; text: string; meta: ParamMeta }
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** The parameters of one page: those documented for it, favorites first and the ones alone in their group last. */
export function friendlyList(names: Iterable<string>, metaOf: (name: string) => ParamMeta | undefined, favorites: ReadonlySet<string>, mode: Mode): Friendly[] {
  const list: Friendly[] = []
  for (const name of names) {
    const meta = metaOf(name)
    if (!meta?.humanName || (meta.user !== mode && !(mode === 'Advanced' && meta.user === ''))) continue
    let about = meta.description.replace(/\s+/g, ' ').trim()
    if (meta.rebootRequired) about += `${about === '' ? '' : about.endsWith('.') ? ' ' : '. '}Takes effect after a restart.`
    const prefix = prefixOf(name)
    const group = favorites.has(name) ? FAVORITES : known(prefix) ? groupNames[prefix]! : prefix
    list.push({ name, title: meta.humanName, about, group, text: `${meta.humanName} ${name} ${about} ${group}`.toLowerCase(), meta })
  }
  const sizes = new Map<string, number>()
  for (const f of list) sizes.set(f.group, (sizes.get(f.group) ?? 0) + 1)
  for (const f of list) if (f.group !== FAVORITES && sizes.get(f.group) === 1) f.group = OTHER
  const rank = (group: string) => (group === FAVORITES ? 0 : group === OTHER ? 2 : 1)
  // the first of several before the numbered ones: BATT_ and then BATT2_
  return list.sort((a, b) => rank(a.group) - rank(b.group) || order.compare(a.group, b.group) || order.compare(a.name.replaceAll('_', ' '), b.name.replaceAll('_', ' ')))
}

/** Every word somewhere in the title, the name, what it does or the group. */
export function findFriendly(list: readonly Friendly[], search: string, group: string): Friendly[] {
  const words = search.toLowerCase().split(' ').filter(Boolean)
  return list.filter((f) => (group === ALL || f.group === group) && words.every((w) => f.text.includes(w)))
}
export function groupsOf(list: readonly Friendly[]): { group: string; count: number }[] {
  const groups = new Map<string, number>()
  for (const f of list) groups.set(f.group, (groups.get(f.group) ?? 0) + 1)
  return [{ group: ALL, count: list.length }, ...[...groups].map(([group, count]) => ({ group, count }))]
}
/** Kept as a float, a value isn't quite what it is written as. */
export const isOutside = (value: number, range: { min: number; max: number }): boolean => {
  const now = Math.round(value * 1e5) / 1e5
  return now < range.min || now > range.max
}
