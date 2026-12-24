import type { CommandResult } from '@tpn/core/api/link.ts'
import type { VehicleClass } from '@tpn/core/state/current-state.ts'
import { flightSpeeds } from '@tpn/core/mission/estimate.ts'
import { MAV_CMD, MAV_MODE_FLAG, PARACHUTE_ACTION, SCRIPTING_CMD } from '@tpn/core/mavlink/generated/enums.ts'

/** What an action sends. `int` goes as a COMMAND_INT, in the frame GLOBAL with no position. */
export type Sends =
  | { by: 'long' | 'int'; command: number; params: number[] }
  | { by: 'camera' | 'reboot' | 'systemTime' }
/** What an action depends on of the vehicle. */
export interface Craft {
  firmware: string
  /** whether the outputs are live, by SYS_STATUS; undefined until it has told */
  outputsLive: boolean | undefined
}
export interface Action {
  /** TP's name of it (FlightData.actions); the list shows it with spaces */
  id: string
  /** TP asks "Are you sure you want to do ...?" */
  asks: boolean
  sends(v: Craft): Sends | { refuse: string }
}
const long = (command: number, ...params: number[]): Sends => ({ by: 'long', command, params })
const int = (command: number, ...params: number[]): Sends => ({ by: 'int', command, params })
const action = (id: string, asks: boolean, sends: Action['sends'] | Sends): Action => ({ id, asks, sends: typeof sends === 'function' ? sends : () => sends })
const REBOOT_TO_MASS_STORAGE = 5
const EVERY_BATTERY = 0xff

/** TP FlightData.BUTactiondo_Click, in the order of its list. */
export const actions: readonly Action[] = [
  action('Loiter_Unlim', true, long(MAV_CMD.LOITER_UNLIM)),
  action('Return_To_Launch', true, long(MAV_CMD.RETURN_TO_LAUNCH)),
  // the gyros on a copter only; the barometer, and a plane's airspeed sensor, on all
  action('Preflight_Calibration', true, (v) => long(MAV_CMD.PREFLIGHT_CALIBRATION, v.firmware === 'ArduCopter2' ? 1 : 0, 0, 1)),
  action('Mission_Start', true, long(MAV_CMD.MISSION_START)),
  action('Preflight_Reboot_Shutdown', true, { by: 'reboot' }),
  action('Trigger_Camera', false, { by: 'camera' }),
  action('System_Time', false, { by: 'systemTime' }),
  action('Battery_Reset', true, long(MAV_CMD.BATTERY_RESET, EVERY_BATTERY, 100, 0)),
  action('ADSB_Out_Ident', true, long(MAV_CMD.DO_ADSB_OUT_IDENT)),
  action('Scripting_cmd_stop_and_restart', false, int(MAV_CMD.SCRIPTING, SCRIPTING_CMD.STOP_AND_RESTART)),
  action('Scripting_cmd_stop', false, int(MAV_CMD.SCRIPTING, SCRIPTING_CMD.STOP)),
  action('HighLatency_Enable', true, long(MAV_CMD.CONTROL_HIGH_LATENCY, 1)),
  action('HighLatency_Disable', true, long(MAV_CMD.CONTROL_HIGH_LATENCY, 0)),
  action('Toggle_Safety_Switch', true, (v) => (v.outputsLive === undefined
    ? { refuse: 'The vehicle has not said yet whether its safety switch is on.' }
    : long(MAV_CMD.DO_SET_MODE, MAV_MODE_FLAG.SAFETY_ARMED, v.outputsLive ? 1 : 0))),
  action('Parachute_Release', true, long(MAV_CMD.DO_PARACHUTE, PARACHUTE_ACTION.PARACHUTE_RELEASE)),
  action('Engine_Start', true, long(MAV_CMD.DO_ENGINE_CONTROL, 1)),
  action('Engine_Stop', true, long(MAV_CMD.DO_ENGINE_CONTROL, 0)),
  action('Terminate_Flight', true, long(MAV_CMD.DO_FLIGHTTERMINATION, 1)),
  // both have to be 1 for it to format
  action('Format_SD_Card', true, int(MAV_CMD.STORAGE_FORMAT, 1, 1)),
  action('Reboot_Mass_Storage', true, long(MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, REBOOT_TO_MASS_STORAGE)),
]
export const actionLabel = (id: string): string => id.replaceAll('_', ' ')
/** What can bring an aircraft down, or wipe something: the question's button is red, and Enter alone does not press it. */
export const isGrave = (id: string): boolean => ['Terminate_Flight', 'Parachute_Release', 'Engine_Stop', 'Toggle_Safety_Switch', 'Format_SD_Card', 'Preflight_Reboot_Shutdown', 'Reboot_Mass_Storage'].includes(id)

type Read = (name: string) => number | undefined
const classes: Record<string, VehicleClass> = { ArduPlane: 'Plane', Ateryx: 'Plane', ArduRover: 'Rover', ArduCopter2: 'Copter', ArduTracker: 'Tracker' }
export const MAX_SPEED = 100
/** The speed it flies at, in m/s, to change it from. TP FlightData.UpdateSpeedAndLoiterRadius. */
export function startSpeed(firmware: string, param: Read): number {
  const { min, max } = speedLimits(firmware, param) ?? { min: 0, max: MAX_SPEED }
  return Math.max(min, Math.min(max, flightSpeeds(classes[firmware] ?? 'Unknown', 0, param).speed))
}
/** A plane's airspeed limits in m/s, where it has them. TP FlightData.cs AirspeedLimits. */
export function speedLimits(firmware: string, param: Read): { min: number; max: number } | undefined {
  if (firmware !== 'ArduPlane') return undefined
  const min = param('AIRSPEED_MIN') ?? param('ARSPD_FBW_MIN'), max = param('AIRSPEED_MAX') ?? param('ARSPD_FBW_MAX')
  return min === undefined || max === undefined || max <= min ? undefined : { min, max }
}
/** Why the vehicle refused a speed, where that can be told. TP FlightData.cs SpeedRefused. */
export function speedRefused(firmware: string, mode: string, param: Read, unit: { name: string; multiplier: number }): string | undefined {
  if (!['auto', 'guided'].includes(mode.toLowerCase())) return 'The vehicle changes its speed only in Auto and Guided.'
  const limits = speedLimits(firmware, param), text = (v: number) => Number((v * unit.multiplier).toFixed(1))
  return limits && `The vehicle takes a speed between ${text(limits.min)} and ${text(limits.max)} ${unit.name}.`
}
/** In meters, for a vehicle that has none of its own. */
export const LOITER_RADIUS = 80
/** The last one wins, as TP reads them. */
export const startRadius = (param: Read): number | undefined => param('WP_LOITER_RAD') ?? param('LOITER_RAD')
/** The one it circles by: a plane's WP_LOITER_RAD, or an older one's LOITER_RAD. TP FlightData.cs LoiterRadiusParam. */
export const radiusParam = (param: Read): string | undefined => ['WP_LOITER_RAD', 'LOITER_RAD'].find((n) => param(n) !== undefined)

/** What of the tab fits the vehicle. All of it until its parameters are known. TP FlightDataActions.ReadVehicle. */
export interface Shown { lands: boolean; circles: boolean; mount: boolean; relays: number[] }
export const RELAYS = 16
export function shownFor(connected: boolean, firmware: string | undefined, params: ReadonlyMap<string, { value: number }>, reported: number): Shown {
  const value = (name: string) => params.get(name)?.value
  const known = connected && params.size > 0 && params.size >= reported
  return {
    lands: !connected || firmware === 'ArduPlane',
    circles: !known || params.has('WP_LOITER_RAD') || params.has('LOITER_RAD'),
    mount: !known || ['MNT1_TYPE', 'MNT2_TYPE', 'MNT_TYPE'].some((n) => (value(n) ?? 0) !== 0),
    relays: Array.from({ length: RELAYS }, (_, i) => i).filter((i) => !known || hasRelay(value, i)),
  }
}
/** One with a pin. Since ArduPilot 4.5 they have functions as well, and those but Relay are the autopilot's own to work. */
export function hasRelay(value: Read, relay: number): boolean {
  const name = `RELAY${relay + 1}`
  const f = value(`${name}_FUNCTION`)
  return f !== undefined ? f === 1 && value(`${name}_PIN`) !== -1 : (value(`RELAY_PIN${relay === 0 ? '' : relay + 1}`) ?? -1) !== -1
}

/** ArduPilot's MNT1_DEFLT_MODE, in the words of its description. */
export const mountModes = ['Retracted', 'Neutral', 'MavLink Targeting', 'RC Targeting', 'GPS Point', 'SysID Target', 'Home Location'].map((label, value) => ({ value, label }))

/** Set Waypoint's list. `count` is the vehicle's mission with home. TP CMB_setwp_Click. */
export const waypointChoices = (count: number): { value: number; label: string }[] =>
  Array.from({ length: Math.max(1, count) }, (_, i) => ({ value: i, label: i === 0 ? '0 (Home)' : `${i}` }))

/** The outcome in words, for every command: nothing that was sent goes without an answer. */
export function answerText(r: CommandResult): { ok: boolean; text: string } {
  if (r.outcome === 'accepted') return { ok: true, text: 'The vehicle accepted it' }
  if (r.outcome === 'sent') return { ok: true, text: 'Sent. The vehicle does not answer this' }
  return { ok: false, text: r.outcome === 'timeout' ? `The vehicle did not answer\n${r.text}` : `The vehicle refused it: ${r.text}` }
}

/**
 * How a vehicle is told to change height. A copter takes TP's message for it (setNewWPAlt), says it accepts it, and stays where
 * it is: it needs a whole position (TP MAVLinkInterface.cs, in setNewWPAlt). So it is sent to where it is, at the new height,
 * which only Guided can do; the target of an earlier flight in Guided could be far off by now.
 */
export function altitudeChange(v: { firmware: string; mode: string; lat: number; lng: number }): { by: 'alt' } | { by: 'position'; lat: number; lng: number } | { refuse: string } {
  if (v.firmware !== 'ArduCopter2') return { by: 'alt' }
  if (v.mode.toLowerCase() !== 'guided') return { refuse: `A copter takes a height only in Guided, and this one is in ${v.mode || 'an unknown mode'}. Nothing was sent.` }
  if (v.lat === 0 && v.lng === 0) return { refuse: "The vehicle's position is not known yet. Nothing was sent." }
  return { by: 'position', lat: v.lat, lng: v.lng }
}
