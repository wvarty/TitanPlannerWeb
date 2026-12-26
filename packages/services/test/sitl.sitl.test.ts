/**
 * Runs the real simulator through ServicesHost: TGCS_SITL_DIR's, a built ArduPilot tree, or the one that comes with the
 * app (macOS), or the one ArduPilot has to download (Windows, Linux).
 */
import type { ServicesEvents, servicesMethods } from '@tgcs/core/api/services.ts'
import { encodeV2, FrameParser, MAV_TYPE, type MavFrame } from '@tgcs/core/mavlink/index.ts'
import { createClient } from '@tgcs/core/rpc/index.ts'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { ServicesHost } from '../src/index.ts'
import { HOME, MODELS } from '../src/sitl/sitl.ts'
import { externalSims, installJsbsim } from './external-sims.ts'
import { noFetch, portPair } from './helpers.ts'

const resourcesDir = fileURLToPath(new URL('../../../apps/desktop/resources', import.meta.url))
const bundled = existsSync(join(resourcesDir, 'sitl', `${process.platform}-${process.arch}`))
const own = process.env['TGCS_SITL_DIR']

/** Reads frames from a port until `enough` is satisfied. It sends heartbeats: ArduPilot passes others' packets only to a link it has heard from. */
function read(host: string, port: number, enough: (f: MavFrame) => boolean): Promise<MavFrame> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, host)
    const parser = new FrameParser()
    const hello = encodeV2('HEARTBEAT', { type: MAV_TYPE.GCS, autopilot: 8, mavlink_version: 3 }, { sysid: 255, compid: 190, seq: 0 })
    const beat = setInterval(() => socket.write(hello), 500)
    const timer = setTimeout(() => finish(() => reject(new Error(`nothing on port ${port}`))), 60_000)
    const finish = (then: () => void) => {
      clearTimeout(timer)
      clearInterval(beat)
      socket.destroy()
      then()
    }
    socket.on('error', (e) => finish(() => reject(e)))
    socket.on('data', (d) => {
      const f = parser.push(d).find(enough)
      if (f) finish(() => resolve(f))
    })
  })
}

describe.skipIf(process.platform === 'darwin' && !own && !bundled)('SITL through ServicesHost', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tgcs sitl, '))
  const host = new ServicesHost({ dataDir, logDir: join(dataDir, 'logs'), resourcesDir, ...(bundled && !own ? { fetch: noFetch } : {}) })
  const [a, b] = portPair()
  host.attach(a)
  const client = createClient<typeof servicesMethods, ServicesEvents>(b)
  afterAll(async () => {
    await host.stop()
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
  })

  it('starts a copter that sends heartbeats, and stops it', async () => {
    const at = await client.call('sitl.start', { vehicle: 'copter', model: '+', lat: 34.174424, lng: -118.480992, alt: 240, heading: 324, speedup: 1, wipe: true, extra: '' })
    const beat = await read(at.host, at.port, (f) => f.is('HEARTBEAT'))
    expect(beat.sysid).toBe(1)
    expect(beat.as('HEARTBEAT').type).toBe(MAV_TYPE.QUADROTOR)
    expect(await client.call('sitl.status', {})).toMatchObject({ running: true, vehicle: 'copter', model: '+' })
    await client.call('sitl.stop', {})
    expect((await client.call('sitl.status', {})).running).toBe(false)
  })
  it('puts a swarm on one link', async () => {
    await client.call('services.configure', { offline: !!own || bundled })
    const at = await client.call('sitl.startSwarm', { vehicle: 'copter', count: 3, oneLink: true, lat: 34.174424, lng: -118.480992, heading: 324 })
    expect(at.ports).toHaveLength(1)
    const seen = new Set<number>()
    await read(at.host, at.ports[0]!, (f) => f.is('HEARTBEAT') && seen.add(f.sysid).size === 3)
    expect([...seen].sort()).toEqual([1, 2, 3])
    await client.call('sitl.stop', {})
  })
  it('gives each vehicle of a swarm its own port', async () => {
    const at = await client.call('sitl.startSwarm', { vehicle: 'copter', count: 2, oneLink: false, lat: 34.174424, lng: -118.480992, heading: 324 })
    expect(at.ports).toHaveLength(2)
    const ids = await Promise.all(at.ports.map(async (p) => (await read(at.host, p, (f) => f.is('HEARTBEAT'))).sysid))
    expect(ids).toEqual([1, 2])
    await client.call('sitl.stop', {})
  })
})

/** Each model with the vehicle it is for, and what that says it is (frame_type in ArduPilot's GCS_MAVLink_*.cpp, _mav_type in AP_Motors). */
const T = MAV_TYPE
const EXPECTED: Record<string, ['copter' | 'plane' | 'rover' | 'sub', number]> = {
  '': ['copter', T.QUADROTOR], '+': ['copter', T.QUADROTOR], 'quad': ['copter', T.QUADROTOR], 'copter': ['copter', T.QUADROTOR], 'x': ['copter', T.QUADROTOR],
  'hexa': ['copter', T.HEXAROTOR], 'octa': ['copter', T.OCTOROTOR], 'tri': ['copter', T.TRICOPTER], 'y6': ['copter', T.HEXAROTOR],
  'heli': ['copter', T.HELICOPTER], 'heli-dual': ['copter', T.HELICOPTER], 'heli-compound': ['copter', T.HELICOPTER], 'xplane-heli': ['copter', T.HELICOPTER],
  'singlecopter': ['copter', T.COAXIAL], 'coaxcopter': ['copter', T.COAXIAL], 'balloon': ['copter', T.QUADROTOR], 'calibration': ['copter', T.QUADROTOR],
  'plane': ['plane', T.FIXED_WING], 'plane-jet': ['plane', T.FIXED_WING], 'plane-3d': ['plane', T.FIXED_WING], 'quadplane': ['plane', T.FIXED_WING], 'firefly': ['plane', T.FIXED_WING],
  'xplane': ['plane', T.FIXED_WING], 'crrcsim': ['plane', T.FIXED_WING], 'jsbsim': ['plane', T.FIXED_WING], 'flightaxis': ['plane', T.FIXED_WING], 'last_letter': ['plane', T.FIXED_WING],
  'gazebo': ['copter', T.QUADROTOR],
  'rover': ['rover', T.GROUND_ROVER], 'rover-skid': ['rover', T.GROUND_ROVER], 'morse-rover': ['rover', T.GROUND_ROVER], 'sailboat': ['rover', T.SURFACE_BOAT], 'motorboat': ['rover', T.SURFACE_BOAT],
  'tracker': ['copter', T.ANTENNA_TRACKER],
}

describe.skipIf(!bundled || !!own)('the simulators that come with the app', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tgcs sitl, '))
  // whatever it would fetch fails
  const host = new ServicesHost({ dataDir, logDir: join(dataDir, 'logs'), resourcesDir, fetch: noFetch })
  const [a, b] = portPair()
  host.attach(a)
  const client = createClient<typeof servicesMethods, ServicesEvents>(b)
  afterAll(async () => {
    await host.stop()
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
  })
  const beatOf = async (vehicle: 'copter' | 'plane' | 'rover' | 'sub', model: string) => {
    if (model === 'jsbsim') installJsbsim(join(dataDir, 'sitl', model))
    const at = await client.call('sitl.start', { vehicle, model, lat: HOME.lat, lng: HOME.lng, alt: 240, heading: HOME.heading, speedup: 1, wipe: true, extra: '' })
    const stopSim = await externalSims[model]?.((at.port - 5760) / 10)
    try {
      return (await read(at.host, at.port, (f) => f.is('HEARTBEAT') && f.compid === 1)).as('HEARTBEAT').type
    } catch (e) {
      throw new Error(`${(e as Error).message}: ${(await client.call('sitl.status', {})).printed.flatMap((p) => p.lines).join('\n')}`, { cause: e })
    } finally {
      await client.call('sitl.stop', {})
      stopSim?.()
    }
  }

  it('are tried with every model', () => expect(Object.keys(EXPECTED).sort()).toEqual([...MODELS].sort()))
  for (const model of MODELS) it(`model ${model || '(none)'}`, async () => {
    const [vehicle, type] = EXPECTED[model]!
    expect(await beatOf(vehicle, model)).toBe(type)
  })
  it('a sub', async () => expect(await beatOf('sub', '')).toBe(T.SUBMARINE))
  for (const [vehicle, type] of [['plane', T.FIXED_WING], ['rover', T.GROUND_ROVER], ['sub', T.SUBMARINE]] as const) {
    it(`a swarm of ${vehicle}s on one link`, async () => {
      const at = await client.call('sitl.startSwarm', { vehicle, count: 3, oneLink: true, lat: HOME.lat, lng: HOME.lng, heading: HOME.heading })
      const seen = new Map<number, number>()
      await read(at.host, at.ports[0]!, (f) => f.is('HEARTBEAT') && f.compid === 1 && seen.set(f.sysid, f.as('HEARTBEAT').type).size === 3)
      expect([...seen].sort()).toEqual([[1, type], [2, type], [3, type]])
      await client.call('sitl.stop', {})
    })
  }
})
