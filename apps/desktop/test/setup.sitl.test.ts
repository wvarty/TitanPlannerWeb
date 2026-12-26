/** SETUP's Mandatory Hardware through the real link host against ArduPilot: what the pages ask for is what the vehicle does. */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import type { AccelStep } from '@tgcs/core/setup/accel-cal.ts'
import { batteryNames, powerModules, powerPorts, setMonitor } from '@tgcs/core/setup/battery.ts'
import { isDone, type CompassCalState } from '@tgcs/core/setup/compass-cal.ts'
import { compassesOf } from '@tgcs/core/setup/compass-list.ts'
import { whatHappens } from '@tgcs/core/setup/failsafe.ts'
import { initialTune, tuneDefaults } from '@tgcs/core/setup/initial-tune.ts'
import { motorsOf, type MotorLayouts } from '@tgcs/core/setup/motors.ts'
import { parseUarts, portsOf } from '@tgcs/core/setup/serial.ts'
import { testPath } from '@tgcs/core/setup/servo-row.ts'
import { surfacesOf } from '@tgcs/core/setup/surfaces.ts'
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
    for (const p of await this.client.call('params.list', { vehicle: this.key })) this.params.set(p.name, p)
  }
  async stop() {
    await this.host?.stop()
    await this.sitl?.stop()
    this.channel.port1.close()
    this.channel.port2.close()
  }
  async until(what: string, ok: () => boolean, ms = 40_000) {
    const end = Date.now() + ms
    while (!ok()) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await this.client.call('vehicle.messages', { vehicle: this.key })).slice(-8).map((m) => m.text))}`)
      await sleep(40)
    }
  }
  /** Writes, and asks the vehicle itself what it has then. */
  async write(values: Write[]) {
    expect((await this.client.call('params.write', { vehicle: this.key, values })).filter((r) => !r.ok)).toEqual([])
    for (const { name, value } of values) expect((await this.client.call('params.read', { vehicle: this.key, name })).value, name).toBeCloseTo(Math.fround(value), 4)
  }
  servo(n: number, pwm: number) { return this.client.call('vehicle.command', { vehicle: this.key, command: MAV_CMD.DO_SET_SERVO, params: [n, pwm], requireAck: true }) }
}
const layouts = JSON.parse(readFileSync(new URL('../../../packages/core/data/APMotorLayout.json', import.meta.url), 'utf8')) as MotorLayouts

const noCopter = await sitlMissing('copter'), noPlane = await sitlMissing('plane')
describe.skipIf(noCopter)(noCopter ? `copter: SKIPPED, ${noCopter}` : 'copter', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'copter', speedup: 1 }))
  afterAll(() => b.stop())

  it('spins the motor that was asked for, for its time, and no other', async () => {
    const motors = motorsOf(b.params, b.vehicle.type, layouts), a = motors[1]!
    expect(motors).toHaveLength(4)
    await b.until('it is ready', () => Number(b.state['ch1out']) > 0)
    await sleep(3000)
    const idle = motors.map((m) => Number(b.state[`ch${m.servo}out`]))
    const r = await b.client.call('motor.test', { vehicle: b.key, motor: a.order, throttle: 10, seconds: 2, count: 0 })
    expect(r).toMatchObject({ outcome: 'accepted' })
    await b.until(`motor ${a.letter} spins`, () => Number(b.state[`ch${a.servo}out`]) > idle[1]! + 30, 4000)
    for (const m of motors) if (m !== a) expect(Number(b.state[`ch${m.servo}out`])).toBeLessThanOrEqual(idle[m.order - 1]! + 5)
    await b.until('it stops by itself', () => Number(b.state[`ch${a.servo}out`]) <= idle[1]! + 5, 6000)
  })
  it('stops a test before its time', async () => {
    const a = motorsOf(b.params, b.vehicle.type, layouts)[0]!, at = () => Number(b.state[`ch${a.servo}out`]), idle = at()
    await b.client.call('motor.test', { vehicle: b.key, motor: a.order, throttle: 10, seconds: 60, count: 0 })
    await b.until('it spins', () => at() > idle + 30, 4000)
    expect(await b.client.call('motor.stop', { vehicle: b.key, motors: 4 })).toMatchObject({ outcome: 'accepted' })
    await b.until('it is stopped', () => at() <= idle + 5, 3000)
  })
  it('takes another frame', async () => {
    await b.write([{ name: 'FRAME_CLASS', value: 2 }, { name: 'FRAME_TYPE', value: 0 }])
    await b.until('the parameters follow', () => b.params.get('FRAME_CLASS')?.value === 2)
    expect(motorsOf(b.params, b.vehicle.type, layouts)).toHaveLength(6)
    await b.write([{ name: 'FRAME_CLASS', value: 1 }])
  })
  it('takes Initial Tune’s values, each of them', async () => {
    const major = Number(/(\d+)\./.exec(b.vehicle.versionString)?.[1])
    const all = initialTune(tuneDefaults, { plane: false, major, params: b.params }), there = all.filter((w) => b.params.has(w.name))
    // Copter 4.x has ACRO_Y_RATE in its place
    expect(all.filter((w) => !b.params.has(w.name)).map((w) => w.name)).toEqual(['ACRO_YAW_P'])
    await b.write(there)
    expect(b.params.get('INS_GYRO_FILTER')!.value).toBe(46)
  })
  it('takes the modes of the switch, Simple and an aux function', () => b.write([{ name: 'FLTMODE1', value: 5 }, { name: 'FLTMODE6', value: 9 }, { name: 'SIMPLE', value: 0b100001 }, { name: 'RC7_OPTION', value: 9 }, { name: 'FLTMODE_CH', value: 6 }]))
  it('takes the failsafes, and they read as what happens', async () => {
    await b.write([{ name: 'BATT_LOW_VOLT', value: 10.5 }, { name: 'BATT_FS_LOW_ACT', value: 2 }, { name: 'FS_THR_VALUE', value: 960 }, { name: 'FS_GCS_ENABLE', value: 1 }])
    await b.until('the parameters follow', () => b.params.get('FS_GCS_ENABLE')?.value === 1)
    expect(whatHappens(b.params, 'ground', () => 'RTL').moments.at(-1)).toEqual({ at: '5 s', text: 'Then: RTL.' })
  })
  it('takes a battery monitor with its module and pins, and lets go of them', async () => {
    const n = batteryNames(b.params, 1), cube = powerPorts.find((p) => p.name === 'Cube Orange')!, module = powerModules[9]!, was = ['BATT_MONITOR', 'BATT_VOLT_PIN', 'BATT_CURR_PIN'].map((name) => ({ name, value: b.params.get(name)!.value }))
    await b.write([{ name: n.divider!, value: module.divider }, { name: n.amps!, value: module.amps }, { name: n.voltagePin!, value: cube.voltage }, { name: n.currentPin!, value: cube.current }])
    await b.write(setMonitor(b.params, 1, 0))
    await b.write(was)
  })
  it('tells its serial ports, and takes a protocol and a speed', async () => {
    const ports = portsOf(b.params.keys())
    expect(ports.length).toBeGreaterThan(5)
    // SITL has no UARTs, so none is named
    expect([...parseUarts(new TextDecoder().decode(await b.client.call('ftp.read', { vehicle: b.key, path: '@SYS/uarts.txt' }))).keys()].every((p) => p > 0)).toBe(true)
    await b.write([{ name: 'SERIAL4_PROTOCOL', value: 23 }, { name: 'SERIAL4_BAUD', value: 115 }])
  })
})

describe.skipIf(noCopter)(noCopter ? `calibration: SKIPPED, ${noCopter}` : 'calibration', () => {
  const b = new Bench()
  // SIM_Calibration.h: output 5 says how it is turned, 6 to 8 by how much
  beforeAll(() => b.start({ vehicle: 'copter', model: 'calibration', speedup: 4, params: { SIM_ACC1_BIAS_X: 0.5, SIM_ACC1_BIAS_Y: -0.3, SIM_ACC2_BIAS_X: 0.4, SERVO5_FUNCTION: 0, SERVO6_FUNCTION: 0, SERVO7_FUNCTION: 0, SERVO8_FUNCTION: 0 } }))
  // it answers no command while it starts
  beforeAll(() => b.until('it has started', () => Number(b.state['gpsstatus']) >= 3, 90_000), 100_000)
  afterAll(() => b.stop())
  const pwm = (degrees: number) => 1500 + Math.round((500 * degrees) / 180)
  const turn = async (roll: number, pitch: number) => {
    for (const [n, v] of [[6, pwm(roll)], [7, pwm(pitch)], [8, 1500], [5, 1150]] as const) await b.servo(n, v)
    await sleep(2500)
  }

  // before it is turned: the model never holds quite still after that, and the vehicle wants it to
  it('calibrates its accelerometers level only', async () => {
    expect(await b.client.call('vehicle.command', { vehicle: b.key, command: MAV_CMD.PREFLIGHT_CALIBRATION, params: [0, 0, 0, 0, 4], requireAck: true })).toMatchObject({ outcome: 'accepted' })
  }, 60_000)
  it('calibrates the accelerometers in six positions', async () => {
    const attitudes: Record<number, [number, number]> = { 1: [0, 0], 2: [-90, 0], 3: [90, 0], 4: [0, -90], 5: [0, 90], 6: [180, 0] }
    const seen: number[] = []
    let turning = Promise.resolve()
    const onProgress = (s: AccelStep) => {
      if (!s.ready || s.pos === 0 || seen.at(-1) === s.pos) return
      seen.push(s.pos)
      turning = turning.then(async () => {
        await turn(...attitudes[s.pos]!)
        await b.client.call('accel.confirm', { vehicle: b.key })
      })
    }
    const end = await b.client.call('accel.calibrate', { vehicle: b.key }, { onProgress })
    expect(end).toMatchObject({ ok: true })
    expect(seen).toEqual([1, 2, 3, 4, 5, 6])
    // what it found is what the simulator is off by
    expect((await b.client.call('params.read', { vehicle: b.key, name: 'INS_ACCOFFS_X' })).value).toBeCloseTo(0.5, 1)
  }, 120_000)
  it('calibrates its level', async () => {
    await turn(0, 0)
    expect(await b.client.call('vehicle.command', { vehicle: b.key, command: MAV_CMD.PREFLIGHT_CALIBRATION, params: [0, 0, 0, 0, 2], requireAck: true })).toMatchObject({ outcome: 'accepted' })
  }, 60_000)
  it('calibrates the compasses while it is turned around every axis', async () => {
    let state: CompassCalState | undefined
    b.client.on('compassCal', (e) => { state = e.state })
    expect(compassesOf(b.params, b.params.keys()).length).toBeGreaterThan(0)
    // a cancel first: nothing is kept
    expect(await b.client.call('compass.calibrate', { vehicle: b.key, action: 'start' })).toMatchObject({ outcome: 'accepted' })
    await b.until('it starts', () => state?.compasses.some((c) => c.trying) === true)
    expect(await b.client.call('compass.calibrate', { vehicle: b.key, action: 'cancel' })).toMatchObject({ outcome: 'accepted' })
    expect(await b.client.call('compass.calibrate', { vehicle: b.key, action: 'start' })).toMatchObject({ outcome: 'accepted' })
    // the model's own turning around, through six poses
    await b.servo(5, 1250)
    await b.until('a compass is done', () => state?.compasses.some(isDone) === true, 150_000)
    await b.until('all are over', () => state?.compasses.every((c) => !c.trying) === true, 60_000)
    expect(state!.compasses.filter((c) => isDone(c) && c.saved).length).toBeGreaterThan(0)
  }, 240_000)
  it('calibrates for a heading that is known', async () => {
    await turn(0, 0)
    await b.until('it has a fix', () => Number(b.state['gpsstatus']) >= 3)
    const r = await b.client.call('vehicle.command', { vehicle: b.key, command: MAV_CMD.FIXED_MAG_CAL_YAW, params: [0], requireAck: true })
    expect(r.outcome).toBe('accepted')
  }, 60_000)
})

describe.skipIf(noPlane)(noPlane ? `plane: SKIPPED, ${noPlane}` : 'plane', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'plane', speedup: 1 }))
  afterAll(() => b.stop())
  it('drives an output for a test, and sets its function back', async () => {
    const s = surfacesOf(b.params).find((x) => x.kind === 'elevator')!, f = `SERVO${s.servo}_FUNCTION`, was = b.params.get(f)!.value, out = () => Number(b.state[`ch${s.servo}out`])
    const run = b.client.call('outputs.drive', { vehicle: b.key, outputs: [{ servo: s.servo, path: testPath({ min: 1100, trim: 1500, max: 1830 }, 'Max') }] })
    await b.until('it is at its most', () => out() === 1830, 8000)
    expect(await run).toMatchObject({ how: 'done', left: [] })
    expect((await b.client.call('params.read', { vehicle: b.key, name: f })).value).toBe(was)
  }, 30_000)
  it('stops a motor at once, and sets its function back', async () => {
    const out = () => Number(b.state['ch3out']), was = b.params.get('SERVO3_FUNCTION')!.value
    const run = b.client.call('outputs.drive', { vehicle: b.key, outputs: [{ servo: 3, rest: 1000, path: [[0, 1000], [500, 1000], [500, 1080], [30_000, 1080]] }] })
    await b.until('it spins', () => out() === 1080, 8000)
    await b.client.call('outputs.stop', { vehicle: b.key })
    expect(await run).toMatchObject({ how: 'stopped', left: [] })
    await b.until('it is at rest', () => out() <= 1000 || out() === b.params.get('SERVO3_MIN')?.value, 4000)
    expect((await b.client.call('params.read', { vehicle: b.key, name: 'SERVO3_FUNCTION' })).value).toBe(was)
  }, 30_000)
  it('reads what is behind an enable that was turned on', async () => {
    await b.write([{ name: 'ADSB_TYPE', value: 1 }])
    expect(await b.client.call('params.readNames', { vehicle: b.key, names: ['ADSB_LIST_MAX', 'ADSB_LIST_RADIUS', 'ADSB_NO_SUCH'] })).toEqual(expect.arrayContaining(['ADSB_LIST_MAX', 'ADSB_LIST_RADIUS']))
    await b.until('the list has it', () => b.params.has('ADSB_LIST_MAX'), 3000)
  }, 30_000)
  it('takes a reversed output', () => b.write([{ name: 'SERVO1_REVERSED', value: 1 }]))
  it('asks a transponder that is not there, and says nothing for it', async () => {
    expect(await b.client.call('transponder.ask', { vehicle: b.key })).toEqual({})
  }, 10_000)
})

const noHeli = await sitlMissing('heli')
describe.skipIf(noHeli)(noHeli ? `heli: SKIPPED, ${noHeli}` : 'heli', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'heli', speedup: 1 }))
  afterAll(() => b.stop())
  it('has what Heli Setup asks for, and takes it', async () => {
    for (const name of ['H_SV_MAN', 'H_RSC_MODE', 'H_COL_MIN', 'H_COL_MAX', 'H_TAIL_TYPE', 'H_SW_TYPE']) expect(b.params.has(name), name).toBe(true)
    await b.write([{ name: 'H_SV_MAN', value: 1 }])
    await b.write([{ name: 'H_SV_MAN', value: 0 }, { name: 'H_COL_MIN', value: 1260 }])
  })
})
