/** What must not be sent twice, must not wait, and must not go to another vehicle. docs/parity/safety.md */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { arm, doCommand, doCommandInt, setMode } from '../../src/link/index.ts'
import { MAV_CMD, MAV_RESULT } from '../../src/mavlink/index.ts'
import { openLink } from './fake.ts'

beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }))
afterEach(() => void vi.useRealTimers())

const ARM = MAV_CMD.COMPONENT_ARM_DISARM
function setup() {
  const o = openLink()
  o.heartbeat()
  o.t.sent.length = 0
  const armed = (on: boolean) => o.say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: on ? 209 : 81, custom_mode: 0, system_status: 3, mavlink_version: 3 })
  return { ...o, v: o.vehicle(), armed, ack: (command: number, result = 0) => o.say('COMMAND_ACK', { command, result }), asked: (command = ARM) => o.t.of('COMMAND_LONG').filter((c) => c.command === command).map((c) => c.param1) }
}

describe('arming', () => {
  it('is not asked for again once the vehicle has armed, though its answer was lost', async () => {
    const s = setup(), r = arm(s.link, s.v, true)
    await vi.advanceTimersByTimeAsync(1000)
    s.armed(true)
    // its pilot disarms it by radio
    await vi.advanceTimersByTimeAsync(5000)
    s.armed(false)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(s.asked()).toEqual([1])
    expect(await r).toMatchObject({ outcome: 'accepted' })
  })
  it('a forced disarm is not sent again to a vehicle that has armed since', async () => {
    const s = setup()
    s.armed(true)
    const r = arm(s.link, s.v, false, true)
    await vi.advanceTimersByTimeAsync(500)
    s.armed(false)
    await vi.advanceTimersByTimeAsync(3000)
    s.armed(true)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(s.asked()).toEqual([0])
    expect(await r).toMatchObject({ outcome: 'accepted' })
  })
  it('is asked for again while the vehicle shows nothing of it', async () => {
    const s = setup(), r = arm(s.link, s.v, true)
    for (let i = 0; i < 41; i++) {
      await vi.advanceTimersByTimeAsync(1000)
      s.armed(false)
    }
    expect(await r).toMatchObject({ outcome: 'timeout' })
    expect(s.asked()).toEqual([1, 1, 1, 1])
  })
  it('a disarm does not wait for an arm that has no answer, and ends it', async () => {
    const s = setup(), on = arm(s.link, s.v, true)
    await vi.advanceTimersByTimeAsync(1000)
    const off = arm(s.link, s.v, false)
    await vi.advanceTimersByTimeAsync(0)
    expect(s.asked()).toEqual([1, 0])
    expect((await on).outcome).not.toBe('accepted')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.asked().filter((x) => x === 1)).toHaveLength(1)
    expect(await off).toMatchObject({ outcome: 'timeout' })
  })
  it('a disarm is asked for again when the vehicle armed after it, by the arm that came before', async () => {
    const s = setup()
    void arm(s.link, s.v, true)
    const off = arm(s.link, s.v, false)
    await vi.advanceTimersByTimeAsync(200)
    s.armed(false) // from before it armed
    await vi.advanceTimersByTimeAsync(1000)
    s.armed(true) // and the disarm was lost
    await vi.advanceTimersByTimeAsync(9500)
    expect(s.asked()).toEqual([1, 0, 0])
    s.armed(false)
    await vi.advanceTimersByTimeAsync(10_500)
    expect(await off).toMatchObject({ outcome: 'accepted', text: 'Disarmed' })
  })
  it('the answer to the arm is not taken for the disarm\'s', async () => {
    const s = setup()
    void arm(s.link, s.v, true)
    await vi.advanceTimersByTimeAsync(100)
    const off = arm(s.link, s.v, false)
    await vi.advanceTimersByTimeAsync(0)
    s.ack(ARM, MAV_RESULT.ACCEPTED) // the arm's
    s.ack(ARM, MAV_RESULT.FAILED)
    expect(await off).toMatchObject({ outcome: 'rejected', text: 'FAILED' })
  })
})

it('a mode does not wait for the one before it, which is sent no more', async () => {
  const s = setup(), before = setMode(s.link, s.v, 'Auto')
  await vi.advanceTimersByTimeAsync(5)
  const now = setMode(s.link, s.v, 'RTL')
  await vi.advanceTimersByTimeAsync(0)
  expect(s.t.of('COMMAND_LONG').map((c) => c.param2)).toEqual([3, 6])
  await vi.advanceTimersByTimeAsync(100)
  expect(s.t.of('SET_MODE').map((m) => m.custom_mode)).toEqual([3, 6, 6])
  expect((await before).outcome).not.toBe('accepted')
  s.ack(MAV_CMD.DO_SET_MODE, MAV_RESULT.ACCEPTED) // Auto's
  s.ack(MAV_CMD.DO_SET_MODE, MAV_RESULT.DENIED)
  expect(await now).toMatchObject({ outcome: 'rejected', text: 'DENIED' })
})

describe('a command that does something each time', () => {
  it.each([
    ['DO_MOTOR_TEST', [1, 0, 5, 2, 0]], ['DO_DIGICAM_CONTROL', [0, 0, 0, 0, 1]], ['DO_REPEAT_SERVO', [9, 1500, 2, 1]], ['DO_REPEAT_RELAY', [0, 2, 1]], ['IMAGE_START_CAPTURE', [0, 0, 1]],
    ['PREFLIGHT_CALIBRATION', [1]], ['FLASH_BOOTLOADER', [0, 0, 0, 0, 290876]], ['DO_WINCH', [0, 1, 2]], ['DO_SEND_SCRIPT_MESSAGE', [1]], ['CONDITION_YAW', [30, 10, 1, 1]], ['DO_AUX_FUNCTION', [2, 2]],
  ] as const)('%s is sent once, and says that nothing answered', async (name, p) => {
    const s = setup(), command = MAV_CMD[name]
    const r = doCommand(s.link, s.v, command, p), i = doCommandInt(s.link, s.v, { command: command, frame: 3, params: p, x: 0, y: 0, z: 0 })
    await vi.advanceTimersByTimeAsync(120_000)
    expect([s.t.of('COMMAND_LONG').length, s.t.of('COMMAND_INT').length]).toEqual([1, 1])
    expect([(await r).outcome, (await i).outcome]).toEqual(['timeout', 'timeout'])
  })
  it('a heading by the compass, and a switch that is put somewhere, are asked for again', async () => {
    const s = setup()
    void doCommand(s.link, s.v, MAV_CMD.CONDITION_YAW, [90, 10, 1, 0])
    void doCommand(s.link, s.v, MAV_CMD.DO_AUX_FUNCTION, [31, 2])
    await vi.advanceTimersByTimeAsync(10_000)
    expect([s.asked(MAV_CMD.CONDITION_YAW).length, s.asked(MAV_CMD.DO_AUX_FUNCTION).length]).toEqual([4, 4])
  })
})
