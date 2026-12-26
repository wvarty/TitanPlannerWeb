/** SETUP's Optional Hardware and the joystick through the real link host against ArduPilot. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CompassMotStatus } from '@tgcs/core/api/compassmot.ts'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { emptyConfig, noButton, type Axis, type JoyButton } from '@tgcs/core/joystick/config.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import type { Write } from '@tgcs/core/setup/types.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl, type SitlOptions } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

class Bench {
  readonly channel = new MessageChannel()
  readonly client = createClient<typeof linkMethods, LinkEvents>(portOf(this.channel.port2))
  readonly state: Record<string, unknown> = {}
  readonly params = new Map<string, Param>()
  host!: LinkHost
  sitl!: Sitl
  vehicle!: VehicleInfo
  get key() { return this.vehicle.key }
  async start(o: SitlOptions) {
    this.sitl = await startSitl(o)
    this.host = new LinkHost(nodePlatform())
    this.host.attach(portOf(this.channel.port1))
    this.client.on('state', ({ changed }) => { Object.assign(this.state, changed) })
    this.client.on('params', ({ changed }) => { for (const p of changed) this.params.set(p.name, p) })
    this.vehicle = await this.client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: this.sitl.port }, getParams: true, readOnly: false })
    await this.client.call('vehicle.select', { vehicle: this.key })
    for (const p of await this.client.call('params.list', { vehicle: this.key })) this.params.set(p.name, p)
  }
  async stop() {
    await this.host?.stop()
    await this.sitl?.stop()
    this.channel.port1.close()
    this.channel.port2.close()
  }
  async until(what: string, ok: () => boolean | Promise<boolean>, ms = 40_000) {
    const end = Date.now() + ms
    while (!(await ok())) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await this.client.call('vehicle.messages', { vehicle: this.key })).slice(-8).map((m) => m.text))}`)
      await sleep(40)
    }
  }
  /** Writes, and asks the vehicle itself what it has then. */
  async write(values: Write[]) {
    expect((await this.client.call('params.write', { vehicle: this.key, values })).filter((r) => !r.ok)).toEqual([])
    for (const { name, value } of values) expect((await this.client.call('params.read', { vehicle: this.key, name })).value, name).toBeCloseTo(Math.fround(value), 4)
  }
}

/** A joystick in the window's place: read 50 times a second while it runs. */
class Stick {
  readonly axes: Partial<Record<Axis, number>> = {}
  readonly buttons: boolean[] = []
  readonly told: LinkEvents['joystickButton'][] = []
  #timer: ReturnType<typeof setInterval> | undefined
  #abort = new AbortController()
  readonly #b: Bench
  ended: Promise<{ ended: string }> | undefined
  constructor(b: Bench) {
    this.#b = b
    b.client.on('joystickButton', (e) => void this.told.push(e))
  }
  start(channels: Record<number, Axis>, buttons: Partial<JoyButton>[] = [], manual = false) {
    const config = emptyConfig()
    for (const [n, axis] of Object.entries(channels)) config.channels[Number(n)] = { axis, reverse: false, expo: 0 }
    buttons.forEach((x, i) => (config.buttons[i] = { ...noButton, ...x }))
    this.#abort = new AbortController()
    this.ended = this.#b.client.call('joystick.run', { config, options: { elevons: false, manual }, rate: 50 }, { signal: this.#abort.signal })
    this.#timer = setInterval(() => void this.#b.client.call('joystick.reading', { axes: { ...this.axes }, hat: -1, buttons: [...this.buttons] }).catch(() => {}), 20)
  }
  /** the window is gone: it is no longer read */
  vanish() { clearInterval(this.#timer) }
  disable() {
    this.vanish()
    this.#abort.abort()
    return this.ended
  }
}
const near = (v: unknown, to: number, by = 15) => typeof v === 'number' && Math.abs(v - to) <= by

const noCopter = await sitlMissing('copter'), noPlane = await sitlMissing('plane')
describe.skipIf(noPlane)(noPlane ? `plane: SKIPPED, ${noPlane}` : 'plane', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'plane', speedup: 2 }), 180_000)
  afterAll(() => b.stop())

  it('the joystick moves the servo outputs, and both ways of losing it give the channels back', async () => {
    await b.client.call('vehicle.setMode', { vehicle: b.key, mode: 'Manual' })
    await b.until('MANUAL', () => String(b.state.mode).toLowerCase() === 'manual')
    await b.until('the radio is received', () => near(b.state.ch1in, 1500, 60))
    const [middle, servo] = [Number(b.state.ch1in), Number(b.state.ch1out)]
    const stick = new Stick(b)
    Object.assign(stick.axes, { X: 65535, Y: 0 })
    stick.start({ 1: 'X' })
    await b.until('the aileron moved', () => Math.abs(Number(b.state.ch1out) - servo) > 200)
    expect(near(b.state.ch1in, 2000, 110)).toBe(true)
    const one = Number(b.state.ch1out)
    stick.axes.X = 0
    await b.until('it moved the other way', () => (Number(b.state.ch1out) - servo) * (one - servo) < 0 && Math.abs(Number(b.state.ch1out) - servo) > 200)
    expect(await stick.disable()).toEqual({ ended: 'stopped' })
    await b.until('disabling gave it back', () => near(b.state.ch1in, middle) && near(b.state.ch1out, servo))

    stick.start({ 1: 'X', 9: 'Y' })
    await b.until('it flies again', () => near(b.state.ch1in, 1000, 110) && near(b.state.ch9in, 1000, 110))
    stick.vanish()
    expect(await stick.ended).toEqual({ ended: 'silent' })
    await b.until('losing it gave it back', () => near(b.state.ch1in, middle))
    expect(b.state.rcoverridech1).toBe(0)
  }, 90_000)

  it('its buttons change the mode, move a servo, and say when the vehicle refuses', async () => {
    await b.write([{ name: 'SERVO9_FUNCTION', value: 0 }])
    const stick = new Stick(b)
    stick.start({}, [{ buttonno: 0, function: 'ChangeMode', mode: 'FBWA' }, { buttonno: 1, function: 'Do_Set_Servo', p1: 9, p2: 1650 }, { buttonno: 2, function: 'Do_Set_Servo', p1: 1, p2: 1650 }])
    await sleep(200)
    for (const n of [0, 1, 2]) {
      stick.buttons[n] = true
      await b.until(`button ${n} was told`, () => stick.told.length > n)
      stick.buttons[n] = false
    }
    await b.until('FBWA', () => String(b.state.mode).toUpperCase() === 'FBWA')
    await b.until('servo 9 moved', () => near(b.state.ch9out, 1650, 2))
    // an output with a function is the autopilot's own
    expect(stick.told.map((t) => t.ok)).toEqual([true, true, false])
    await stick.disable()
  }, 60_000)

  it('the settings of what is turned on are read by name', async () => {
    const names = ['ADDR', 'MIN', 'MAX', 'MIN_CM', 'MAX_CM', 'ORIENT', 'POS_X', 'SCALING', 'PIN'].map((n) => `RNGFND1_${n}`)
    expect(b.params.has('RNGFND1_ORIENT')).toBe(false)
    await b.write([{ name: 'RNGFND1_TYPE', value: 1 }])
    const got = await b.client.call('params.readNames', { vehicle: b.key, names })
    expect(got).toEqual(expect.arrayContaining(['RNGFND1_ORIENT', 'RNGFND1_PIN', 'RNGFND1_SCALING']))
    await b.until('they came', () => got.every((n) => b.params.has(n)))
    await b.write([{ name: 'CHUTE_ENABLED', value: 1 }])
    expect(await b.client.call('params.readNames', { vehicle: b.key, names: ['CHUTE_TYPE', 'CHUTE_SERVO_ON', 'CHUTE_ALT_MIN'] })).toHaveLength(3)
    await b.write([{ name: 'CHUTE_TYPE', value: 10 }, { name: 'SERVO10_FUNCTION', value: 27 }])
    await b.write([{ name: 'CHUTE_ENABLED', value: 0 }, { name: 'SERVO10_FUNCTION', value: 0 }, { name: 'RNGFND1_TYPE', value: 0 }])
  }, 60_000)
})

describe.skipIf(noCopter)(noCopter ? `copter: SKIPPED, ${noCopter}` : 'copter', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'copter', speedup: 1 }), 180_000)
  afterAll(() => b.stop())

  it('compass/motor calibration measures while the throttle goes up, and ends as it is finished', async () => {
    const stick = new Stick(b), seen: CompassMotStatus[] = []
    let started = false
    stick.axes.Z = 0
    stick.start({ 3: 'Z' })
    await b.until('the throttle is down', () => near(b.state.ch3in, 1000, 110))
    const run = b.client.call('compassmot.run', { vehicle: b.key }, { onProgress: (p) => (p === 'started' ? (started = true) : seen.push(p)) })
    const refused = await Promise.race([run, b.until('it started', () => started).then(() => undefined)])
    expect(refused).toBeUndefined()
    for (let i = 0; i <= 10; i++) {
      stick.axes.Z = Math.round((65535 * 0.65 * i) / 10)
      await sleep(400)
    }
    await b.until('it measures', () => seen.some((s) => s.throttle > 40 && s.current > 0))
    stick.axes.Z = 0
    await sleep(1500)
    await b.client.call('compassmot.finish', { vehicle: b.key })
    expect(await run).toEqual({ ok: true, text: 'Calibration successful' })
    await stick.disable()
    // it disarms by itself, which the next heartbeat tells
    await b.until('it is disarmed', () => b.state.armed === false)
  }, 90_000)
})

const noSub = await sitlMissing('sub')
describe.skipIf(noSub)(noSub ? `sub: SKIPPED, ${noSub}` : 'sub', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'sub', speedup: 1 }), 180_000)
  afterAll(() => b.stop())

  it('MANUAL_CONTROL drives its thrusters, and they stop as the joystick is let go or lost', async () => {
    expect((await b.client.call('vehicle.setMode', { vehicle: b.key, mode: 'Manual' })).outcome).toBe('accepted')
    const outs = () => [1, 2, 3, 4, 5, 6].map((n) => Number(b.state[`ch${n}out`]))
    const idle = () => outs().every((v) => near(v, 1500, 5))
    const stick = new Stick(b)
    // forward and sideways in the middle, the throttle of a sub too: neither up nor down
    Object.assign(stick.axes, { X: 32767, Y: 32767, Z: 32767, Rz: 32767 })
    stick.start({ 1: 'Y', 2: 'X', 3: 'Z', 4: 'Rz' }, [], true)
    await b.until('it arms', async () => (await b.client.call('vehicle.arm', { vehicle: b.key, arm: true })).outcome === 'accepted')
    await b.until('its thrusters stand still', idle)
    stick.axes.Y = 65535
    await b.until('the four level ones push', () => outs().slice(0, 4).every((v) => Math.abs(v - 1500) > 100) && outs().slice(4).every((v) => near(v, 1500, 20)))
    const ahead = outs()
    stick.axes.Y = 0
    await b.until('they push the other way', () => outs().slice(0, 4).every((v, i) => Math.sign(v - 1500) === -Math.sign(ahead[i]! - 1500) && Math.abs(v - 1500) > 100))
    Object.assign(stick.axes, { Y: 32767, Z: 65535 })
    await b.until('the two upright ones push', () => outs().slice(4).every((v) => Math.abs(v - 1500) > 100) && outs().slice(0, 4).every((v) => near(v, 1500, 20)))
    stick.axes.Z = 32767
    await b.until('they stand still again', idle)
    stick.axes.Y = 65535
    await b.until('ahead', () => !idle())
    expect(await stick.disable()).toEqual({ ended: 'stopped' })
    await b.until('they stop, with nobody to steer', idle, 15_000)
  }, 90_000)
})
