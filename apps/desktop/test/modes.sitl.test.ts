/** Every mode of the list of each vehicle, by its name: it is in it then, or the person is told why not. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { sitlMissing, type SitlOptions } from '../../../packages/transports/test/sitl.ts'
import { Bench, sleep } from './bench.ts'

/** Those ArduPilot has to take from one that stands on the ground and knows where it is; and what it goes on to by itself. */
const setups: [name: string, options: SitlOptions, home: string, takes: string[], goesOn: Record<string, string>][] = [
  ['copter', { vehicle: 'copter', speedup: 10 }, 'Stabilize', ['Acro', 'Althold', 'Auto', 'Guided', 'Loiter', 'RTL', 'Circle', 'Land', 'Poshold', 'Brake', 'Guided Nogps'], {}],
  ['plane', { vehicle: 'plane', speedup: 10 }, 'Manual', ['Circle', 'Stabilize', 'FBWA', 'Cruise', 'Auto', 'RTL', 'Loiter', 'Guided', 'Takeoff'], {}],
  ['quadplane', { vehicle: 'quadplane', speedup: 10 }, 'Manual', ['QSTABILIZE', 'QHOVER', 'QLOITER', 'QLAND', 'QRTL', 'Loiter To QLAND'], { 'Loiter To QLAND': 'QLAND' }],
  ['rover', { vehicle: 'rover', speedup: 10 }, 'Manual', ['Acro', 'Steering', 'Hold', 'Loiter', 'Auto', 'RTL', 'Guided', 'Circle', 'Smartrtl', 'Simple'], {}],
  ['sub', { vehicle: 'sub', speedup: 10 }, 'Manual', ['Stabilize', 'Acro', 'Depth Hold', 'Auto', 'Guided', 'Surface', 'Position Hold'], {}],
]
for (const [name, options, home, takes, goesOn] of setups) {
  const missing = await sitlMissing(options.vehicle)
  describe.skipIf(missing)(missing ? `${name}: SKIPPED, ${missing}` : name, () => {
    const b = new Bench()
    beforeAll(() => b.start(options), 180_000)
    afterAll(() => b.stop())
    it('goes into each mode, or says why not', async () => {
      await b.until('it knows where it is', () => Number(b.state.lat ?? 0) !== 0 && Number(b.state.gpsstatus ?? 0) >= 3)
      await sleep(3000)
      // Auto wants a mission, and one that isn't over at once
      const [lat, lng] = [Number(b.state.lat), Number(b.state.lng)], item = (command: number, n: number, alt: number) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: lat + n * 0.002, lng, alt })
      const up = name === 'rover' || name === 'sub' ? [] : [item(MAV_CMD.TAKEOFF, 1, 50)], depth = name === 'sub' ? -5 : name === 'rover' ? 0 : 50
      await b.client.call('mission.write', { vehicle: b.key, type: 0, items: [item(MAV_CMD.WAYPOINT, 0, 0), ...up, item(MAV_CMD.WAYPOINT, 2, depth), item(MAV_CMD.WAYPOINT, 3, depth)] })
      const list = (await b.client.call('vehicle.modes', { vehicle: b.key })).map((m) => m.name)
      expect(list).toContain(home)
      const told: Record<string, string> = {}
      for (const mode of list.filter((m) => m !== home)) {
        const before = b.state.mode
        const r = await b.client.call('vehicle.setMode', { vehicle: b.key, mode })
        told[mode] = r.outcome === 'accepted' ? 'accepted' : `${r.outcome}: ${r.text}`
        if (r.outcome === 'accepted') await b.until(`it is in ${mode}`, () => b.state.mode === (goesOn[mode] ?? mode), 10_000)
        else expect(b.state.mode, mode).toBe(before)
      }
      expect(Object.values(told).filter((t) => !/^(accepted|rejected: .+)$/.test(t))).toEqual([])
      for (const mode of takes) expect(told[mode], mode).toBe('accepted')
      expect((await b.client.call('vehicle.setMode', { vehicle: b.key, mode: home })).outcome).toBe('accepted')
      await expect(b.client.call('vehicle.setMode', { vehicle: b.key, mode: 'No Such Mode' })).rejects.toThrow('No mode called No Such Mode')
    }, 120_000)
  })
}

const noCopter = await sitlMissing('copter')
describe.skipIf(noCopter)(noCopter ? `no GPS: SKIPPED, ${noCopter}` : 'a copter without a GPS', () => {
  const b = new Bench()
  beforeAll(() => b.start({ vehicle: 'copter', speedup: 5, params: { SIM_GPS1_ENABLE: 0, GPS1_TYPE: 0, ARMING_CHECK: 0 } }), 120_000)
  afterAll(() => b.stop())
  it('takes the EKF origin it is given', async () => {
    const at = { lat: -35.36, lng: 149.16, alt: 600 }
    await b.until('its EKF runs', async () => (await b.messages()).some((m) => /initial yaw alignment complete/.test(m)))
    expect((await b.messages()).some((m) => /origin set/.test(m))).toBe(false)
    await b.client.call('vehicle.setOrigin', { vehicle: b.key, ...at })
    await b.until('it has it', async () => (await b.messages()).some((m) => /EKF3 IMU0 origin set/.test(m)), 20_000)
  }, 90_000)
})
