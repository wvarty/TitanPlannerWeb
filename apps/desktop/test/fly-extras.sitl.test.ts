/** The summary after a flight, and a warning, with a real ArduCopter behind the real link host. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FlightEnded, WarningColors } from '@tgcs/core/api/fly-extras.ts'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { formatWarnings, newWarning } from '@tgcs/core/warnings/warnings.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl } from '../../../packages/transports/test/sitl.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
const HOME = { lat: -35.363261, lng: 149.16523 }
const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `flight summary: SKIPPED, ${missing}` : 'flight summary', () => {
  let sitl: Sitl, host: LinkHost, logs: string, vehicle: VehicleInfo
  const channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const state: Record<string, unknown> = {}, ended: FlightEnded[] = [], colors: WarningColors[] = []
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const until = async (what: string, ok: () => boolean, ms = 60_000) => {
    const end = Date.now() + ms
    while (!ok()) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; messages: ${JSON.stringify((await client.call('vehicle.messages', { vehicle: vehicle.key })).slice(-8).map((m) => m.text))}`)
      await pause(50)
    }
  }
  const arm = async () => {
    for (let i = 0; state['armed'] !== true && i < 180; i++) {
      await client.call('vehicle.arm', { vehicle: vehicle.key, arm: true, force: false })
      await pause(500)
    }
    await until('it is armed', () => state['armed'] === true, 5000)
  }
  // at the speed of life: the distance is summed from the speed and our clock
  beforeAll(async () => {
    logs = mkdtempSync(join(tmpdir(), 'tgcs-logs-'))
    sitl = await startSitl({ vehicle: 'copter', speedup: 1 })
    host = new LinkHost(nodePlatform())
    host.attach(portOf(channel.port1))
    client.on('state', ({ changed }) => { Object.assign(state, changed) })
    client.on('flightEnded', (e) => { ended.push(e) })
    client.on('warningColors', (c) => { colors.push(c) })
    await client.call('host.configure', { logDir: logs })
    vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: false, readOnly: false })
    await client.call('vehicle.select', { vehicle: vehicle.key })
  })
  afterAll(async () => {
    await host?.stop()
    await sitl?.stop()
    channel.port1.close()
    channel.port2.close()
    if (logs) rmSync(logs, { recursive: true, force: true })
  })

  it('arming and disarming on the ground is told, as not worth a summary', async () => {
    await until('it has a position', () => Number(state['gpsstatus']) >= 3 && Number(state['ekfstatus']) < 0.5, 120_000)
    await client.call('vehicle.setMode', { vehicle: vehicle.key, mode: 'Stabilize' })
    await arm()
    await client.call('vehicle.arm', { vehicle: vehicle.key, arm: false, force: false })
    await until('the end is told', () => ended.length === 1)
    await until('the state says so too', () => state['armed'] === false)
    expect(ended[0]).toMatchObject({ reason: 'disarmed', worthShowing: false })
  })
  it('a flight of over a minute and 100 m has its summary, once; a warning colors its reading on the way', async () => {
    const v = vehicle.key
    await client.call('warnings.configure', { xml: formatWarnings([{ ...newWarning(), name: 'alt', condition: 'GT', limit: 10, type: 'Coloring', color: 'Red' }]), distunits: 'Meters', altunits: 'Meters', speedunits: 'meters_per_second' })
    // refused until the position estimate is good
    let guided = await client.call('vehicle.setMode', { vehicle: v, mode: 'Guided' })
    for (let i = 0; guided.outcome !== 'accepted' && i < 120; i++) {
      await pause(500)
      guided = await client.call('vehicle.setMode', { vehicle: v, mode: 'Guided' })
    }
    expect(guided.outcome).toBe('accepted')
    await arm()
    const started = Date.now()
    expect((await client.call('vehicle.command', { vehicle: v, command: 22, params: [0, 0, 0, 0, 0, 0, 20], requireAck: true })).outcome).toBe('accepted')
    await until('it is at 20 m', () => Number(state['alt']) > 18)
    await until('the warning colors the altitude', () => colors.at(-1)?.colors['alt'] === 'Red', 5000)
    const there = HOME.lat + 0.0012
    await client.call('vehicle.guided', { vehicle: v, lat: there, lng: HOME.lng, alt: 20, frame: 3 })
    await until('it is there', () => Math.abs(Number(state['lat']) - there) < 5e-5)
    // the time armed is by our clock
    await pause(Math.max(0, 62_000 - (Date.now() - started)))
    expect((await client.call('vehicle.setMode', { vehicle: v, mode: 'Land' })).outcome).toBe('accepted')
    await until('it has landed and disarmed', () => state['armed'] === false, 90_000)
    await until('the end is told', () => ended.length === 2, 5000)
    await pause(1000)
    expect(ended).toHaveLength(2)
    const e = ended[1]!
    expect(e, JSON.stringify(e.summary)).toMatchObject({ kind: 'Copter', sysid: 1, reason: 'disarmed', worthShowing: true, several: false })
    expect(e.version).toMatch(/^ArduCopter V\d/)
    expect(Number(e.summary['armed_time_s'])).toBeGreaterThan(60)
    expect(Number(e.summary['distance_m'])).toBeGreaterThan(100)
    expect(Number(e.summary['max_altitude_m'])).toBeGreaterThan(17)
    expect(Number(e.summary['max_distance_from_home_m'])).toBeGreaterThan(100)
    expect(e.modes.map((m) => m.mode)).toEqual(['Guided', 'Land'])
    expect(e.path.at(-1)!.lat).toBeCloseTo(there, 3)
    await until('the color is gone', () => colors.at(-1)?.colors['alt'] === undefined, 5000)
  })
})
