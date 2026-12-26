/** DroneCAN and RTK corrections against ArduPilot itself: its own node over MAVLink and multicast, and what it makes of GPS_RTCM_DATA, as a CAN GPS gets it. */
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CanState } from '@tgcs/core/api/dronecan.ts'
import { linkMethods, type LinkEvents } from '@tgcs/core/api/link.ts'
import { decode, RTCM_STREAM, TransferReader } from '@tgcs/core/dronecan/index.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { MulticastBus } from '@tgcs/outputs/dronecan.ts'
import { nodeFeatures } from '@tgcs/outputs/index.ts'
import { FakeNode } from '../../../packages/core/test/dronecan/fake-node.ts'
import { Msm7, rtcm1005 } from '../../../packages/core/test/rtcm/frames.ts'
import { sitlMissing, startSitl, type Sitl } from '../../../packages/transports/test/sitl.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'

const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => { p.postMessage(m) },
  onMessage: (cb) => {
    const on = (e: MessageEvent) => { cb(e.data) }
    p.addEventListener('message', on)
    p.start()
    return () => { p.removeEventListener('message', on) }
  },
})
// SITL's CAN goes out on the adapter of the default route
const adapter = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address
const missing = (await sitlMissing('copter')) ?? (adapter ? undefined : 'no network adapter')
describe.skipIf(missing)(missing ? `CAN and RTK: SKIPPED, ${missing}` : 'CAN and RTK', () => {
  let sitl: Sitl, host: LinkHost, dir: string, vehicle: string, bus: MulticastBus, gps: FakeNode, caster: Server, timer: NodeJS.Timeout
  const sockets: Socket[] = []
  const channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const heard: number[] = []
  const node = (s: CanState, id: number) => s.nodes.find((n) => n.id === id)
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'tgcs-can-'))
    bus = new MulticastBus(1, () => undefined)
    await bus.open(adapter!)
    gps = new FakeNode(bus, 42)
    const reader = new TransferReader()
    bus.onFrame((f) => {
      const t = reader.add(f)
      if (t?.type.name === RTCM_STREAM) heard.push(...(decode(t.type.request, t.payload).data as Uint8Array))
    })
    let n = 0
    timer = setInterval(() => {
      if (n++ % 5 === 0) gps.second()
      gps.send('uavcan.equipment.gnss.Fix2', 'message', 0, {
        timestamp: { usec: 0n }, gnss_timestamp: { usec: BigInt(Date.now()) * 1000n }, gnss_time_standard: 2, num_leap_seconds: 18, longitude_deg_1e8: 14916523000n, latitude_deg_1e8: -3536326100n,
        height_ellipsoid_mm: 584000, height_msl_mm: 584000, ned_velocity: [0, 0, 0], sats_used: 17, status: 3, mode: 0, sub_mode: 0, covariance: [], pdop: 1, ecef_position_velocity: [],
      })
    }, 200)
    sitl = await startSitl({ vehicle: 'copter', speedup: 1, params: { CAN_P1_DRIVER: 1, CAN_D1_PROTOCOL: 1, GPS1_TYPE: 9 } })
    host = new LinkHost(nodePlatform(), nodeFeatures)
    host.attach(portOf(channel.port1))
    await client.call('host.configure', { logDir: dir })
    vehicle = (await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: false, readOnly: false })).key
  }, 120_000)
  afterAll(async () => {
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    caster?.close()
    await host?.stop()
    bus?.close()
    await sitl?.stop()
    channel.port1.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('finds the nodes over MAVLink, and works one through the autopilot', async () => {
    await client.call('dronecan.connect', { way: { kind: 'mavlink', vehicle, bus: 1 } })
    await vi.waitFor(async () => {
      const s = await client.call('dronecan.status', {})
      expect(node(s, 10)?.info?.name).toMatch(/ardupilot/i)
      expect(node(s, 42)?.info?.name).toBe('org.ardupilot.MatekL431-GPS')
    }, { timeout: 30_000, interval: 500 })
    const { params, complete } = await client.call('dronecan.params', { node: 42 })
    expect([complete, params.length]).toEqual([true, 4])
    expect(await client.call('dronecan.setParam', { node: 42, name: 'GPS_TYPE', type: 'integer', value: 9 })).toMatchObject({ value: 9 })
    const image = Uint8Array.from({ length: 4000 }, (_, i) => (i * 3) & 255)
    expect(await client.call('dronecan.update', { node: 42, image })).toBe('sent')
    await vi.waitFor(() => expect(gps.firmware).toEqual(image))
    // only what the filter lets through: no Fix2
    await client.call('dronecan.disconnect', { exit: false })
  })
  it('finds them over multicast too', async () => {
    await client.call('dronecan.connect', { way: { kind: 'multicast', bus: 1, adapter: adapter! } })
    await vi.waitFor(async () => expect(node(await client.call('dronecan.status', {}), 10)?.info?.name).toMatch(/ardupilot/i), { timeout: 15_000, interval: 500 })
    await client.call('dronecan.disconnect', { exit: false })
  })
  it('has ArduPilot pass the corrections of an NTRIP service on to its GPS, whole', async () => {
    const msm = Msm7(1077, 5000, Array.from({ length: 24 }, (_, i) => [i + 1, 44] as const))
    expect(msm.length).toBeGreaterThan(360)
    caster = createServer((s) => {
      sockets.push(s)
      s.on('error', () => undefined)
      s.once('data', () => s.write('ICY 200 OK\r\n'))
    })
    await new Promise<void>((r) => caster.listen(0, '127.0.0.1', r))
    await client.call('rtk.start', { source: { kind: 'ntrip', url: `http://127.0.0.1:${(caster.address() as { port: number }).port}/M`, v1: true, position: true, home: null }, receiver: null })
    await vi.waitFor(() => {
      sockets[0]!.write(rtcm1005)
      expect(Buffer.from(heard).includes(rtcm1005)).toBe(true)
    }, { timeout: 40_000, interval: 1000 })
    sockets[0]!.write(msm)
    await vi.waitFor(() => expect(Buffer.from(heard).includes(msm)).toBe(true), { timeout: 10_000 })
    await client.call('rtk.stop', {})
  })
  it('says what ArduPilot answers to a script prompt: it has taken it out', async () => {
    const r = await client.call('repl.open', { vehicle })
    expect(r.outcome).toBe('rejected')
  })
  it('says what the vehicle answers to a bootloader update', async () => {
    const r = await client.call('vehicle.command', { vehicle, command: MAV_CMD.FLASH_BOOTLOADER, params: [0, 0, 0, 0, 290876], requireAck: true })
    console.info('FLASH_BOOTLOADER:', r.outcome, r.text)
    expect(['rejected', 'accepted']).toContain(r.outcome)
  })
})
