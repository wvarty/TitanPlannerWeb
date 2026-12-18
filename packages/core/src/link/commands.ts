/** Commands with the retries, timeouts and special cases of TP MAVLinkInterface.cs. Each reports the vehicle's answer. */
import type { CommandResult } from '../api/link.ts'
import { MAV_CMD, MAV_FRAME, MAV_MODE_FLAG, MAV_RESULT } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'
import { getModesList } from '../state/modes.ts'
import { LinkError, TimeoutError, type Link } from './link.ts'
import { setItem } from './missions.ts'
import type { Vehicle } from './vehicle.ts'

const resultName = (r: number): string =>
  Object.entries(MAV_RESULT).find(([, v]) => v === r)?.[0] ?? `result ${r}`

const answer = (ack: MavMessages['COMMAND_ACK']): CommandResult => ({
  outcome: ack.result === MAV_RESULT.ACCEPTED ? 'accepted' : 'rejected', result: ack.result, text: resultName(ack.result),
})
const SENT: CommandResult = { outcome: 'sent', text: 'Sent' }
const onTimeout = (e: unknown): CommandResult => {
  if (e instanceof TimeoutError) return { outcome: 'timeout', text: e.message }
  throw e
}
const check = (link: Link) => {
  if (!link.isOpen || link.playback) throw new LinkError('Not connected')
  if (link.readOnly) throw new LinkError('This link is read only')
}

/**
 * What happens again each time it is asked for. TP sends these again as well when the answer is lost: a second picture, a
 * motor that spins once more. Here they go once, and no answer is said to be no answer.
 */
const EACH_TIME: ReadonlySet<number> = new Set([
  MAV_CMD.DO_MOTOR_TEST, MAV_CMD.DO_DIGICAM_CONTROL, MAV_CMD.IMAGE_START_CAPTURE, MAV_CMD.DO_REPEAT_SERVO, MAV_CMD.DO_REPEAT_RELAY, MAV_CMD.DO_WINCH, MAV_CMD.DO_SEND_SCRIPT_MESSAGE,
])
/** RCn_OPTION's Flip, Save Trim, Save WP and Camera Trigger, https://ardupilot.org/copter/docs/common-auxiliary-functions.html */
const AUX_EACH_TIME: ReadonlySet<number> = new Set([2, 5, 7, 9])
interface Timing { timeout: number; retries: number }
/** TP doCommandAsync's special cases. */
function timing(command: number, p: readonly number[]): Timing {
  if (command === MAV_CMD.PREFLIGHT_CALIBRATION || command === MAV_CMD.FLASH_BOOTLOADER) return { timeout: 25_000, retries: 0 }
  if (command === MAV_CMD.COMPONENT_ARM_DISARM) return { timeout: 10_000, retries: 3 }
  if (EACH_TIME.has(command) || (command === MAV_CMD.CONDITION_YAW && p[3] === 1) || (command === MAV_CMD.DO_AUX_FUNCTION && AUX_EACH_TIME.has(p[0] ?? 0))) return { timeout: 3000, retries: 0 }
  return { timeout: 2000, retries: 3 }
}

/** The arm, disarm or mode a vehicle was asked for and has not answered yet. */
const asked = new WeakMap<Vehicle, Map<number, AbortController>>()
const REPLACED: CommandResult = { outcome: 'rejected', text: 'Something newer was asked for' }
/**
 * Arming and modes don't wait for one another: the newest goes out at once, and the one before it is sent no more. Its
 * answer may still come, so the first that is heard then is not taken for this one's: this one is sent again, and that
 * is answered.
 */
async function newest(v: Vehicle, command: number, signal: AbortSignal | undefined, run: (signal: AbortSignal, late: boolean) => Promise<CommandResult>): Promise<CommandResult> {
  const of = asked.get(v) ?? new Map<number, AbortController>(), before = of.get(command), mine = new AbortController()
  asked.set(v, of)
  of.set(command, mine)
  before?.abort(REPLACED)
  const cancel = () => mine.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    return await run(mine.signal, before !== undefined)
  } catch (e) {
    if (mine.signal.reason === REPLACED) return REPLACED
    return onTimeout(e)
  } finally {
    signal?.removeEventListener('abort', cancel)
    if (of.get(command) === mine) of.delete(command)
  }
}
/** TP sends it again every 10 s, three times; not once the vehicle has done it, as its pilot may have undone it since. */
const armOrDisarm = (link: Link, v: Vehicle, p: readonly number[], signal?: AbortSignal): Promise<CommandResult> => {
  const command = MAV_CMD.COMPONENT_ARM_DISARM, on = p[0] === 1
  let done = false, other = false
  return newest(v, command, signal, (signal, late) => {
    // after an arm that was replaced, "disarmed" may be from before that arm
    const inDoubt = late
    return link.request<CommandResult>({
      what: commandName(command), ...timing(command, p), signal,
      send: (n) => link.command(v, command, p, n),
      expect: (answered, again) => [
        link.subscribe('COMMAND_ACK', v, (ack) => {
          if (ack.command !== command) return
          if (late) {
            late = false
            again(!done)
          } else if (ack.result === MAV_RESULT.IN_PROGRESS) again(false, 0)
          else answered(answer(ack))
        }),
        link.subscribe('HEARTBEAT', v, (h) => {
          const wanted = ((h.base_mode & MAV_MODE_FLAG.SAFETY_ARMED) !== 0) === on
          other ||= !wanted
          if (done || !wanted || (inDoubt && !other)) return
          done = true
          again(false, 0)
        }),
      ],
    }).catch((e: unknown) => {
      if (done && e instanceof TimeoutError) return { outcome: 'accepted', text: on ? 'Armed' : 'Disarmed' }
      throw e
    })
  })
}

export async function doCommand(link: Link, v: Vehicle, command: number, p: readonly number[] = [], o: { requireAck?: boolean; signal?: AbortSignal | undefined } = {}): Promise<CommandResult> {
  check(link)
  if (o.requireAck === false) {
    link.command(v, command, p)
    return SENT
  }
  if (command === MAV_CMD.PREFLIGHT_CALIBRATION && p[4] === 1) {
    // accelerometer calibration answers with questions, not an acknowledgement
    link.command(v, command, p)
    return SENT
  }
  if (command === MAV_CMD.PREFLIGHT_CALIBRATION && p[5] === 1) {
    link.command(v, command, p)
    link.command(v, command, p)
    return SENT
  }
  if (command === MAV_CMD.GET_HOME_POSITION) {
    link.command(v, command, p)
    return SENT
  }
  if (command === MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN) return reboot(link, v, p, o.signal)
  if (command === MAV_CMD.COMPONENT_ARM_DISARM) return armOrDisarm(link, v, p, o.signal)
  return link.exclusive(`${v.key}:cmd:${command}`, () =>
    link.request<CommandResult>({
      what: commandName(command), ...timing(command, p), signal: o.signal,
      send: (n) => link.command(v, command, p, n),
      expect: (done, again) => [link.subscribe('COMMAND_ACK', v, (ack) => {
        if (ack.command !== command) return
        // it is working on it: wait a full timeout more and don't ask again
        if (ack.result === MAV_RESULT.IN_PROGRESS) again(false, 0)
        else done(answer(ack))
      })],
    }).catch(onTimeout))
}

/** Sent twice, as TP does. The vehicle may restart before it answers, so no answer is not a failure. */
function reboot(link: Link, v: Vehicle, p: readonly number[], signal?: AbortSignal): Promise<CommandResult> {
  return link.request<CommandResult>({
    what: 'Reboot', timeout: 1000, retries: 0, signal,
    send: () => {
      link.command(v, MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, p)
      link.command(v, MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, p)
    },
    expect: (done) => [link.subscribe('COMMAND_ACK', v, (ack) => {
      if (ack.command === MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN) done(answer(ack))
    })],
  }).catch((e: unknown) => (e instanceof TimeoutError || e instanceof LinkError ? SENT : onTimeout(e)))
}

export const commandName = (c: number): string => Object.entries(MAV_CMD).find(([, v]) => v === c)?.[0] ?? `command ${c}`

export async function doCommandInt(link: Link, v: Vehicle, c: { command: number; frame: number; params: readonly number[]; x: number; y: number; z: number }, signal?: AbortSignal): Promise<CommandResult> {
  check(link)
  const [param1 = 0, param2 = 0, param3 = 0, param4 = 0] = c.params
  const { timeout, retries } = timing(c.command, c.params)
  return link.exclusive(`${v.key}:cmd:${c.command}`, () =>
    link.request<CommandResult>({
      what: commandName(c.command), timeout, retries, signal,
      send: () => link.send('COMMAND_INT', {
        target_system: v.sysid, target_component: v.compid, command: c.command, frame: c.frame, param1, param2, param3, param4, x: c.x, y: c.y, z: c.z,
      }, v),
      expect: (done, again) => [link.subscribe('COMMAND_ACK', v, (ack) => {
        if (ack.command !== c.command) return
        // TP fails on IN_PROGRESS here, though not in doCommand; it is not an answer in either
        if (ack.result === MAV_RESULT.IN_PROGRESS) again(false, 0)
        else done(answer(ack))
      })],
    }).catch(onTimeout))
}

/** TP doARMAsync, with its numbers for forcing. */
export const arm = (link: Link, v: Vehicle, on: boolean, force = false, signal?: AbortSignal): Promise<CommandResult> =>
  doCommand(link, v, MAV_CMD.COMPONENT_ARM_DISARM, [on ? 1 : 0, force ? (on ? 2989 : 21196) : 0], { signal })

/**
 * TP setMode: DO_SET_MODE and then SET_MODE twice. TP doesn't wait for the answer; we do, so that the person can be told.
 */
export async function setMode(link: Link, v: Vehicle, name: string): Promise<CommandResult> {
  check(link)
  const mode = getModesList(v.firmware)?.find((m) => m.name.toUpperCase() === name.toUpperCase())
  if (!mode) throw new LinkError(`No mode called ${name}`)
  const base = MAV_MODE_FLAG.CUSTOM_MODE_ENABLED
  const set = { target_system: v.sysid, base_mode: base, custom_mode: mode.id }
  let second: TimerHandle | undefined
  return newest(v, MAV_CMD.DO_SET_MODE, undefined, (signal, late) => link.request<CommandResult>({
    what: `mode ${mode.name}`, timeout: 2000, retries: 0, signal,
    send: () => {
      link.command(v, MAV_CMD.DO_SET_MODE, [base, mode.id])
      link.send('SET_MODE', set, v)
      second = setTimeout(() => !signal.aborted && link.send('SET_MODE', set, v), 10)
    },
    expect: (done, again) => [link.subscribe('COMMAND_ACK', v, (ack) => {
      if (ack.command !== MAV_CMD.DO_SET_MODE) return
      if (late) {
        late = false
        clearTimeout(second)
        again(true)
      } else if (ack.result === MAV_RESULT.IN_PROGRESS) again(false, 0)
      else done(answer(ack))
    })],
  }))
}

/**
 * TP setDigicamControl: the command, or the old message for a vehicle that doesn't take it. TP sends that one when nothing
 * answered as well, which takes a second picture where only the answer was lost.
 */
export async function triggerCamera(link: Link, v: Vehicle): Promise<CommandResult> {
  const r = await doCommand(link, v, MAV_CMD.DO_DIGICAM_CONTROL, [0, 0, 0, 0, 1, 0, 0])
  if (r.outcome !== 'rejected') return r
  link.send('DIGICAM_CONTROL', { target_system: v.sysid, target_component: v.compid, shot: 1 }, v)
  return SENT
}

/** TP setWPCurrentAsync */
export async function setWPCurrent(link: Link, v: Vehicle, seq: number, signal?: AbortSignal): Promise<CommandResult> {
  check(link)
  return link.exclusive(`${v.key}:setcurrent`, () =>
    link.request<CommandResult>({
      what: `set current waypoint ${seq}`, timeout: 2000, retries: 5, signal,
      send: () => link.send('MISSION_SET_CURRENT', { target_system: v.sysid, target_component: v.compid, seq }, v),
      // TP takes any MISSION_CURRENT for an answer; one for another waypoint is only the regular report
      expect: (done) => [link.subscribe('MISSION_CURRENT', v, (d) => {
        if (d.seq === seq) done({ outcome: 'accepted', text: 'ACCEPTED' })
      })],
    }).catch(onTimeout))
}

/** TP getHomePositionAsync. Altitude above sea level. */
export function getHome(link: Link, v: Vehicle, signal?: AbortSignal): Promise<{ lat: number; lng: number; alt: number }> {
  return link.request({
    what: 'home position', timeout: 700, retries: 3, signal,
    send: () => link.command(v, MAV_CMD.GET_HOME_POSITION),
    expect: (done) => [link.subscribe('HOME_POSITION', v, (d) => done({ lat: d.latitude / 1e7, lng: d.longitude / 1e7, alt: d.altitude / 1000 }))],
  })
}

/** TP setGuidedModeWP: switches to GUIDED first; a plane takes a mission item, the rest a position target. */
export async function guidedTo(link: Link, v: Vehicle, to: { lat: number; lng: number; alt: number; frame: number }, signal?: AbortSignal): Promise<void> {
  check(link)
  if (to.alt === 0 || to.lat === 0 || to.lng === 0) throw new LinkError('Fly to needs a position and an altitude that is not 0')
  if (String(v.state.mode).toUpperCase() !== 'GUIDED') {
    const r = await setMode(link, v, 'GUIDED')
    if (r.outcome === 'rejected') throw new LinkError(`The vehicle refused GUIDED: ${r.text}`)
    signal?.throwIfAborted()
  }
  if (v.firmware === 'ArduPlane') {
    const r = await setItem(link, v, { command: MAV_CMD.WAYPOINT, p1: 0, p2: 0, p3: 0, p4: 0, ...to }, 0, 0, { current: 2, signal })
    if (r !== 0) throw new LinkError('Guided mode failed')
  } else positionTarget(link, v, { ...to, position: true })
}

/** TP setNewWPAlt */
export async function setAlt(link: Link, v: Vehicle, alt: number, signal?: AbortSignal): Promise<CommandResult> {
  check(link)
  try {
    const r = await setItem(link, v, { command: MAV_CMD.WAYPOINT, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, p1: 0, p2: 0, p3: 0, p4: 0, lat: 0, lng: 0, alt }, 0, 0, { current: 3, signal })
    if (r !== 0) return { outcome: 'rejected', result: r, text: 'Alt change failed' }
  } catch (e) {
    return onTimeout(e)
  }
  if (v.firmware === 'ArduPlane' && v.guided && String(v.state.mode).toUpperCase() === 'GUIDED')
    v.guided = { ...v.guided, alt, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT }
  return { outcome: 'accepted', text: 'ACCEPTED' }
}

/** TP setPositionTargetGlobalInt and its type mask. */
export function positionTarget(link: Link, v: Vehicle, t: {
  position?: boolean; velocity?: boolean; acceleration?: boolean; yaw?: boolean
  frame: number; lat: number; lng: number; alt: number; vx?: number; vy?: number; vz?: number; yawAngle?: number; yawRate?: number
}): void {
  let mask = 0xffff & ~(1 << 9)
  if (t.position) mask &= t.lat !== 0 && t.lng !== 0 ? ~0b111 : t.lat === 0 && t.lng === 0 ? ~0b100 : ~0
  if (t.velocity) mask &= ~(0b111 << 3)
  if (t.acceleration) mask &= ~(0b111 << 6)
  if (t.yaw) mask &= ~(0b11 << 10)
  if (t.position) {
    const g = v.guided
    v.guided = {
      command: MAV_CMD.WAYPOINT, frame: t.frame, p1: 0, p2: 0, p3: 0, p4: 0, lat: t.lat || (g?.lat ?? 0), lng: t.lng || (g?.lng ?? 0), alt: t.alt,
    }
  }
  link.send('SET_POSITION_TARGET_GLOBAL_INT', {
    target_system: v.sysid, target_component: v.compid, coordinate_frame: t.frame, type_mask: mask & 0xffff,
    lat_int: Math.trunc(t.lat * 1e7), lon_int: Math.trunc(t.lng * 1e7), alt: t.alt,
    vx: t.vx ?? 0, vy: t.vy ?? 0, vz: t.vz ?? 0, yaw: t.yawAngle ?? 0, yaw_rate: t.yawRate ?? 0,
  }, v)
}

/** TP setupSigning: the key goes twice; an empty passphrase turns signing off. */
export function setupSigning(link: Link, v: Vehicle, key: Uint8Array | undefined): void {
  check(link)
  const body = {
    target_system: v.sysid, target_component: v.compid, secret_key: key ? [...key] : new Array<number>(32).fill(0),
    initial_timestamp: key ? BigInt(link.clock() - Date.UTC(2015, 0, 1)) * 100n : 0n,
  }
  link.send('SETUP_SIGNING', body, v)
  link.send('SETUP_SIGNING', body, v)
  v.setSigningKey(key)
  if (!key) v.mavlinkv2 = false
}
