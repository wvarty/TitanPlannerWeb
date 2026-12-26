import { describe, expect, it } from 'vitest'
import type { CommandResult } from '@tgcs/core/api/link.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { actions, altitudeChange, answerText, hasRelay, isGrave, radiusParam, shownFor, speedRefused, startRadius, startSpeed, waypointChoices, type Craft } from '../src/fly/actions/actions.ts'
import { amslOffset } from '../src/fly/actions/alt-amsl.ts'
import { auxChoices } from '../src/fly/actions/aux-functions.ts'
import { auxStep, keptPwm, relayStep, servoIsAt, servoPwm, servos, servoStep } from '../src/fly/actions/output-steps.ts'
import { badWaypoint, resumeItems, resumeMission, startWaypoint, takeoffAlt, type ResumeSteps } from '../src/fly/actions/resume.ts'

const copter: Craft = { firmware: 'ArduCopter2', outputsLive: true }
const sends = (id: string, v = copter) => actions.find((a) => a.id === id)!.sends(v)

describe('Do Action', () => {
  it("has TP's list, in its order", () => {
    expect(actions.map((a) => a.id)).toEqual([
      'Loiter_Unlim', 'Return_To_Launch', 'Preflight_Calibration', 'Mission_Start', 'Preflight_Reboot_Shutdown', 'Trigger_Camera', 'System_Time', 'Battery_Reset', 'ADSB_Out_Ident',
      'Scripting_cmd_stop_and_restart', 'Scripting_cmd_stop', 'HighLatency_Enable', 'HighLatency_Disable', 'Toggle_Safety_Switch', 'Parachute_Release', 'Engine_Start', 'Engine_Stop',
      'Terminate_Flight', 'Format_SD_Card', 'Reboot_Mass_Storage',
    ])
  })
  it.each([
    ['Loiter_Unlim', 'long', 17, []], ['Return_To_Launch', 'long', 20, []], ['Mission_Start', 'long', 300, []], ['Battery_Reset', 'long', 42651, [255, 100, 0]],
    ['ADSB_Out_Ident', 'long', 10001, []], ['HighLatency_Enable', 'long', 2600, [1]], ['HighLatency_Disable', 'long', 2600, [0]], ['Parachute_Release', 'long', 208, [2]],
    ['Engine_Start', 'long', 223, [1]], ['Engine_Stop', 'long', 223, [0]], ['Terminate_Flight', 'long', 185, [1]], ['Reboot_Mass_Storage', 'long', 246, [5]],
    ['Scripting_cmd_stop_and_restart', 'int', 42701, [3]], ['Scripting_cmd_stop', 'int', 42701, [2]], ['Format_SD_Card', 'int', 526, [1, 1]],
  ])('%s sends its command', (id, by, command, params) => expect(sends(id)).toEqual({ by, command, params }))
  it('calibrates the gyros of a copter only', () => {
    expect(sends('Preflight_Calibration')).toEqual({ by: 'long', command: 241, params: [1, 0, 1] })
    expect(sends('Preflight_Calibration', { ...copter, firmware: 'ArduPlane' })).toEqual({ by: 'long', command: 241, params: [0, 0, 1] })
  })
  it('turns the safety switch over, and not before the vehicle has said how it is', () => {
    expect(sends('Toggle_Safety_Switch')).toEqual({ by: 'long', command: 176, params: [128, 1] })
    expect(sends('Toggle_Safety_Switch', { ...copter, outputsLive: false })).toEqual({ by: 'long', command: 176, params: [128, 0] })
    expect(sends('Toggle_Safety_Switch', { ...copter, outputsLive: undefined })).toHaveProperty('refuse')
  })
  it('asks before all but those TP does not ask for, and before formatting', () => {
    expect(actions.filter((a) => !a.asks).map((a) => a.id)).toEqual(['Trigger_Camera', 'System_Time', 'Scripting_cmd_stop_and_restart', 'Scripting_cmd_stop'])
    expect(actions.filter((a) => isGrave(a.id)).every((a) => a.asks)).toBe(true)
  })
  it('has words for every answer', () => {
    expect(answerText({ outcome: 'accepted', text: 'ACCEPTED' }).ok).toBe(true)
    expect(answerText({ outcome: 'sent', text: '' }).ok).toBe(true)
    expect(answerText({ outcome: 'rejected', text: 'DENIED' })).toEqual({ ok: false, text: 'The vehicle refused it: DENIED' })
    expect(answerText({ outcome: 'timeout', text: '' }).ok).toBe(false)
  })
})

describe('what is shown, and what it starts at', () => {
  const params = (p: Record<string, number>) => new Map(Object.entries(p).map(([name, value]) => [name, { value }]))
  const read = (p: Record<string, number>) => (name: string) => p[name]
  it('shows all until the parameters are known', () => {
    expect(shownFor(false, undefined, params({}), 0)).toMatchObject({ lands: true, circles: true, mount: true })
    expect(shownFor(true, 'ArduCopter2', params({ A: 1 }), 2)).toMatchObject({ lands: false, circles: true, mount: true })
    expect(shownFor(true, 'ArduCopter2', params({ A: 1 }), 2).relays).toHaveLength(16)
  })
  it('then only what the vehicle has', () => {
    expect(shownFor(true, 'ArduCopter2', params({ MNT1_TYPE: 0, RELAY1_FUNCTION: 1, RELAY1_PIN: 54, RELAY3_FUNCTION: 5, RELAY3_PIN: 55 }), 5)).toEqual({ lands: false, circles: false, mount: false, relays: [0] })
    expect(shownFor(true, 'ArduPlane', params({ WP_LOITER_RAD: 60, MNT1_TYPE: 4 }), 2)).toMatchObject({ lands: true, circles: true, mount: true, relays: [] })
  })
  it('knows relays by their pins, before and since they have functions', () => {
    expect(hasRelay(read({ RELAY_PIN: 13 }), 0)).toBe(true)
    expect(hasRelay(read({ RELAY_PIN2: -1 }), 1)).toBe(false)
    expect(hasRelay(read({ RELAY2_FUNCTION: 1, RELAY2_PIN: -1 }), 1)).toBe(false)
    expect(hasRelay(read({ RELAY2_FUNCTION: 1 }), 1)).toBe(true)
  })
  it("starts at the vehicle's own speed, in m/s", () => {
    expect(startSpeed('ArduPlane', read({ AIRSPEED_CRUISE: 18 }))).toBe(18)
    expect(startSpeed('ArduPlane', read({ TRIM_ARSPD_CM: 1500 }))).toBe(15)
    expect(startSpeed('ArduCopter2', read({ WPNAV_SPEED: 800 }))).toBe(8)
    expect(startSpeed('ArduRover', read({}))).toBe(2)
    expect(startSpeed('ArduPlane', read({ AIRSPEED_CRUISE: 500 }))).toBe(100)
  })
  it("starts inside a plane's own limits", () => {
    const at = (cruise: number) => startSpeed('ArduPlane', read({ AIRSPEED_MIN: 12, AIRSPEED_MAX: 25, AIRSPEED_CRUISE: cruise }))
    expect([at(18), at(30), at(5)]).toEqual([18, 25, 12])
  })
  it('reads and writes the loiter radius under the name the vehicle has', () => {
    expect(startRadius(read({ LOITER_RAD: 40, WP_LOITER_RAD: 60 }))).toBe(60)
    expect(radiusParam(read({ LOITER_RAD: 40, WP_LOITER_RAD: 60 }))).toBe('WP_LOITER_RAD')
    expect(radiusParam(read({ LOITER_RAD: 40 }))).toBe('LOITER_RAD')
    expect(radiusParam(read({}))).toBeUndefined()
  })
  it('says why a speed was refused: TP FlightData.cs SpeedRefused', () => {
    const ms = { name: 'm/s', multiplier: 1 }, plane = read({ AIRSPEED_MIN: 12, AIRSPEED_MAX: 24.55 })
    expect(speedRefused('ArduPlane', 'FBWA', plane, ms)).toMatch(/only in Auto and Guided/)
    expect(speedRefused('ArduPlane', 'Auto', plane, ms)).toBe('The vehicle takes a speed between 12 and 24.6 m/s.')
    expect(speedRefused('ArduPlane', 'Guided', read({ ARSPD_FBW_MIN: 10, ARSPD_FBW_MAX: 20 }), { name: 'kph', multiplier: 3.6 })).toBe('The vehicle takes a speed between 36 and 72 kph.')
    expect(speedRefused('ArduPlane', 'Auto', read({ AIRSPEED_MIN: 20, AIRSPEED_MAX: 10 }), ms)).toBeUndefined()
    expect(speedRefused('ArduCopter2', 'Guided', plane, ms)).toBeUndefined()
  })
  it("Alt AMSL adds home's height once it is known", () => {
    expect([amslOffset(true, undefined), amslOffset(true, 0), amslOffset(true, 600), amslOffset(false, 600)]).toEqual([0, 0, -600, 0])
  })
  it('lists the waypoints from home', () => {
    expect(waypointChoices(3)).toEqual([{ value: 0, label: '0 (Home)' }, { value: 1, label: '1' }, { value: 2, label: '2' }])
    expect(waypointChoices(0)).toHaveLength(1)
  })
})

describe('Set Altitude', () => {
  const at = { lat: -27, lng: 153 }
  it("is TP's message for a plane, in any mode", () => expect(altitudeChange({ firmware: 'ArduPlane', mode: 'Auto', ...at })).toEqual({ by: 'alt' }))
  it('sends a copter in Guided to where it is, as it ignores that message', () => expect(altitudeChange({ firmware: 'ArduCopter2', mode: 'GUIDED', ...at })).toEqual({ by: 'position', ...at }))
  it('sends a copter nothing in another mode, or without a position', () => {
    expect(altitudeChange({ firmware: 'ArduCopter2', mode: 'Loiter', ...at })).toHaveProperty('refuse')
    expect(altitudeChange({ firmware: 'ArduCopter2', mode: 'Guided', lat: 0, lng: 0 })).toHaveProperty('refuse')
  })
})

describe('servos, relays and aux functions', () => {
  it('works servos 5 to 16', () => expect([servos[0], servos.at(-1), servos.length]).toEqual([5, 16, 12]))
  it('sends low, the middle and high', () => {
    expect((['low', 'mid', 'high'] as const).map((p) => servoStep(9, p, 1100, 1901).params)).toEqual([[9, 1100], [9, 1500], [9, 1901]])
    // turned round, as a servo can be set up
    expect(servoPwm('mid', 1900, 1099)).toBe(1500)
    expect(servoStep(9, 'low', 1100, 1900).command).toBe(183)
  })
  it('lights where the vehicle says the output is, else where it was put', () => {
    expect(servoIsAt('mid', 1100, 1900, 1500, 'high')).toBe(true)
    expect(servoIsAt('high', 1100, 1900, 1500, 'high')).toBe(false)
    expect(servoIsAt('high', 1100, 1900, 0, 'high')).toBe(true)
  })
  it('never takes a kept PWM it cannot read for 0', () => expect(['1200', ' 1200 ', '', 'abc', '3000', '-5'].map((t) => keptPwm(t, 1100))).toEqual([1200, 1200, 1100, 1100, 1100, 1100]))
  it('counts relays from 0 on the wire', () => expect(relayStep(0, 'high')).toEqual({ command: 181, params: [0, 1], position: 'high' }))
  it('runs an aux function as a switch does', () => expect((['low', 'mid', 'high'] as const).map((p) => auxStep(9, p).params)).toEqual([[9, 0], [9, 1], [9, 2]]))
  it('lists the functions of the kind of vehicle, and one it does not know', () => {
    expect(auxChoices('ArduPlane', 0).find((o) => o.value === 4)?.label).toBe('ModeRTL')
    expect(auxChoices('ArduCopter2', 0)[0]).toEqual({ value: 0, label: 'Do Nothing' })
    expect(auxChoices('ArduCopter2', 999).at(-1)).toEqual({ value: 999, label: 'Function 999' })
    expect(auxChoices('ArduCopter2', 0).every((o) => Number.isInteger(o.value) && o.label !== '')).toBe(true)
  })
})

const item = (command: number, alt = 0, frame = 3, p1 = 0): MissionItem => ({ command, frame, p1, p2: 0, p3: 0, p4: 0, lat: 1, lng: 1, alt })
// home, takeoff, waypoint, DO_CHANGE_SPEED, waypoint, a jump to 2, waypoint, a command past DO_LAST, waypoint
const mission = [item(16, 580, 0), item(22, 50), item(16, 80), item(178), item(16, 90), item(177, 0, 3, 2), item(16, 100), item(300), item(16, 120)]

describe('Resume Mission', () => {
  it('keeps home, the takeoff, what is set on the way, and the mission from the waypoint on', () => {
    expect(resumeItems(mission, 6).map((i) => [i.command, i.alt])).toEqual([[16, 580], [22, 50], [178, 0], [16, 100], [300, 0], [16, 120]])
    expect(resumeItems(mission, 8).map((i) => i.command)).toEqual([16, 22, 178, 16])
    expect(resumeItems(mission, 1)).toEqual(mission)
  })
  it('numbers a jump again, to the waypoint resumed at when its own was left out', () => {
    const left = resumeItems(mission, 4)
    expect(left.map((i) => i.command)).toEqual([16, 22, 178, 16, 177, 16, 300, 16])
    expect(left[4]!.p1).toBe(3)
    const later = [item(16), item(22, 50), item(16, 80), item(16, 90), item(16, 100), item(177, 0, 3, 4)]
    expect(resumeItems(later, 3).at(-1)!.p1).toBe(3)
  })
  it('takes off to the waypoint above home, also one above sea level', () => {
    expect(takeoffAlt(mission, 4)).toBe(90)
    expect(takeoffAlt([item(16, 580, 0), item(16, 640, 0)], 1)).toBe(60)
  })
  it('starts at the last waypoint flown, or the first', () => {
    expect([startWaypoint(undefined), startWaypoint(-1), startWaypoint(0), startWaypoint(5)]).toEqual([1, 1, 1, 5])
    expect([badWaypoint('0'), badWaypoint('x'), badWaypoint('9', 9)].every((x) => x !== undefined)).toBe(true)
    expect(badWaypoint(' 8 ', 9)).toBeUndefined()
  })

  const ok: CommandResult = { outcome: 'accepted', text: 'ACCEPTED' }
  function vehicle(over: Partial<ResumeSteps> = {}, start = { mode: 'RTL', armed: false, alt: 0 }) {
    const log: string[] = []
    const state = { ...start }
    let climbing = 0
    const steps: ResumeSteps = {
      read: async () => mission, write: async (items) => void log.push(`write ${items.length}`), setCurrent: async (n) => (log.push(`current ${n}`), ok),
      setMode: async (m) => (log.push(m), (state.mode = m), ok), arm: async () => (log.push('arm'), (state.armed = true), ok),
      takeoff: async (alt) => (log.push(`takeoff ${alt}`), (climbing = 1), ok), state: () => state, wait: async () => void (state.alt += climbing), check: () => undefined, told: () => undefined, ...over,
    }
    return { log, steps, state }
  }
  it('arms and takes a copter off, each step once', async () => {
    const v = vehicle()
    await resumeMission(v.steps, 6, true)
    expect(v.log).toEqual(['write 6', 'current 1', 'Guided', 'arm', 'takeoff 100', 'Auto'])
  })
  it('only changes a plane to Auto', async () => {
    const v = vehicle()
    await resumeMission(v.steps, 6, false)
    expect(v.log).toEqual(['write 6', 'current 1', 'Auto'])
  })
  it('does not arm or climb one that flies there already', async () => {
    const v = vehicle({}, { mode: 'Guided', armed: true, alt: 99 })
    await resumeMission(v.steps, 6, true)
    expect(v.log).toEqual(['write 6', 'current 1', 'Auto'])
  })
  it('stops at a refusal, with its reason', async () => {
    const v = vehicle({ arm: async () => ({ outcome: 'rejected', text: 'FAILED' }) })
    await expect(resumeMission(v.steps, 6, true)).rejects.toThrow('Arm: the vehicle refused it (FAILED)')
    expect(v.log).toEqual(['write 6', 'current 1', 'Guided'])
  })
  it('gives up when nothing comes of a step, without sending it again', async () => {
    let sent = 0
    const v = vehicle({ setMode: async () => (sent++, ok) })
    await expect(resumeMission(v.steps, 6, true)).rejects.toThrow('after 30 s')
    expect(sent).toBe(1)
    const still = vehicle({ takeoff: async () => ok })
    await expect(resumeMission(still.steps, 6, true)).rejects.toThrow('has not climbed for 40 s')
  })
  it('writes nothing when the waypoint is not in the mission, or has no height to take off to', async () => {
    const v = vehicle()
    await expect(resumeMission(v.steps, 9, true)).rejects.toThrow('ends at waypoint 8')
    await expect(resumeMission(v.steps, 3, true)).rejects.toThrow('no height')
    expect(v.log).toEqual([])
  })
})
