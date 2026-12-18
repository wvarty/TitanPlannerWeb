import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JoystickSetup } from '../../src/api/joystick.ts'
import type { HostContext } from '../../src/host/feature.ts'
import { joystick, manualControl } from '../../src/host/joystick.ts'
import { emptyConfig, noButton, type JoyButton } from '../../src/joystick/config.ts'
import { defaultLinkConfig } from '../../src/link/config.ts'
import type { Link, Vehicle } from '../../src/link/index.ts'
import { openLink } from '../link/fake.ts'

const setup = (o: { manual?: boolean; buttons?: Partial<JoyButton>[] } = {}): JoystickSetup => {
  const config = emptyConfig()
  config.channels[1] = { axis: 'X', reverse: false, expo: 0 }
  config.channels[9] = { axis: 'Y', reverse: false, expo: 0 }
  o.buttons?.forEach((b, i) => (config.buttons[i] = { ...noButton, ...b }))
  return { config, options: { elevons: false, manual: o.manual ?? false }, rate: 50 }
}

describe('the joystick', () => {
  let chosen: [Link, Vehicle] | undefined, events: unknown[], feature: ReturnType<typeof joystick>
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_700_000_000_000 })
    chosen = undefined
    events = []
    feature = joystick({ config: defaultLinkConfig(), selected: () => chosen, emit: (_e, d) => void events.push(d) } as HostContext)
  })
  afterEach(() => vi.useRealTimers())
  const vehicle = () => {
    const o = openLink()
    o.heartbeat()
    chosen = [o.link, o.vehicle()]
    return o
  }
  const start = (s = setup()) => {
    const abort = new AbortController()
    const run = Promise.resolve(feature.handlers['joystick.run'](s, { signal: abort.signal, progress: () => {} }))
    return { run, abort }
  }
  const read = (X = 65535, buttons: boolean[] = []) => feature.handlers['joystick.reading']({ axes: { X, Y: 0 }, hat: -1, buttons }, undefined as never)
  const overrides = (o: ReturnType<typeof openLink>) => o.t.of('RC_CHANNELS_OVERRIDE')

  it('sends each reading, and leaves the channels without an axis to the transmitter', async () => {
    const o = vehicle()
    expect(await read()).toBeNull()
    start()
    expect(await read()).toMatchObject({ sent: true, channels: expect.arrayContaining([2000, 1000]) as number[] })
    expect(overrides(o)).toEqual([expect.objectContaining({ target_system: 1, chan1_raw: 2000, chan2_raw: 65535, chan8_raw: 65535, chan9_raw: 1000, chan10_raw: 0, chan18_raw: 0 })])
    expect(o.vehicle().state.rcoverridech1).toBe(2000)
    vi.advanceTimersByTime(5)
    await read()
    expect(overrides(o)).toHaveLength(1)
    vi.advanceTimersByTime(15)
    await read()
    expect(overrides(o)).toHaveLength(2)
  })
  it.each(['disabled', 'window gone', 'app closing'])('gives the channels back: %s', async (how) => {
    const o = vehicle(), { run, abort } = start()
    await read()
    if (how === 'app closing') void feature.stop?.()
    else if (how === 'disabled') abort.abort()
    else vi.advanceTimersByTime(1200)
    await vi.advanceTimersByTimeAsync(300)
    expect(await run).toEqual({ ended: how === 'window gone' ? 'silent' : 'stopped' })
    const back = overrides(o).slice(1)
    expect(back).toHaveLength(6)
    // 9 was flown: 65534 gives it back, where TP's 0 leaves it as it is
    expect(back[0]).toMatchObject({ chan1_raw: 0, chan8_raw: 0, chan9_raw: 65534, chan10_raw: 0 })
    expect(o.vehicle().state.rcoverridech1).toBe(0)
    expect(await read()).toBeNull()
  })
  it('a vehicle that is no longer selected gets its channels back', async () => {
    const a = vehicle()
    start()
    await read()
    const b = vehicle()
    await read()
    await vi.advanceTimersByTimeAsync(300)
    expect(overrides(a).slice(1)).toHaveLength(6)
    expect(overrides(b)).toEqual([expect.objectContaining({ chan1_raw: 2000 })])
  })
  it('one at a time, and nothing without a vehicle', async () => {
    const { run } = start()
    run.catch(() => {})
    expect(await read()).toMatchObject({ sent: false })
    await expect(start().run).rejects.toThrow('enabled already')
  })
  it('a button does its function once, and what came of it is told', async () => {
    const o = vehicle()
    o.t.onSend = (f) => f.is('COMMAND_LONG') && o.say('COMMAND_ACK', { command: f.data.command, result: f.data.param1 === 3 ? 4 : 0 })
    start(setup({ buttons: [{ buttonno: 0, function: 'Do_Set_Relay', p1: 2 }, { buttonno: 1, function: 'Do_Set_Servo', p1: 3, p2: 1500 }, { buttonno: 2, function: 'Do_Repeat_Servo', p1: 9, p2: 1700, p3: 2, p4: 3 }] }))
    for (const b of [[], [true], [true], [], [false, true], [false, false, true]]) {
      await read(0, b as boolean[])
      await vi.advanceTimersByTimeAsync(20)
    }
    const sent = o.t.of('COMMAND_LONG').map((c) => [c.command, c.param1, c.param2, c.param3, c.param4])
    expect(sent).toEqual([[181, 2, 1, 0, 0], [181, 2, 0, 0, 0], [183, 3, 1500, 0, 0], [184, 9, 1700, 2, 3]])
    expect(events).toMatchObject([{ ok: true, action: 'Relay on while held' }, { ok: true }, { ok: false, action: 'Move a servo', text: 'FAILED' }, { ok: true }])
  })
  it('manual control goes to the vehicle, not to its component', async () => {
    const o = vehicle()
    start(setup({ manual: true }))
    await read(0)
    expect(o.t.of('MANUAL_CONTROL')).toEqual([expect.objectContaining({ target: 1, x: -1000, y: 32767, z: 32767, r: 32767 })])
    expect(overrides(o)).toEqual([])
  })
})

it('manual control has the throttle in the range each vehicle takes', () => {
  expect(manualControl('ArduSub', [0, 0, 0, null])).toMatchObject({ x: 0, y: 0, z: 500, r: 0 })
  expect(manualControl('ArduCopter2', [1000, -1000, -1000, 65535])).toMatchObject({ x: 1000, y: -1000, z: 0, r: 32767 })
  expect(manualControl('ArduRover', [null, 0, -500, 0])).toMatchObject({ x: 32767, z: -500 })
})
