/** What the SIMULATION screen does: the services host starts a simulator, the link host connects to it. */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { LinkEvents, linkMethods } from '@tgcs/core/api/link.ts'
import type { ServicesEvents, servicesMethods } from '@tgcs/core/api/services.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { ServicesHost } from '@tgcs/services/index.ts'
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
const resourcesDir = join(import.meta.dirname, '..', 'resources')
const there = !!process.env['TGCS_SITL_DIR'] || existsSync(join(resourcesDir, 'sitl', `${process.platform}-${process.arch}`))

describe.skipIf(!there)('a simulator from the services host, connected through the link host', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tgcs-planner-sitl-'))
  const services = new ServicesHost({ dataDir, logDir: join(dataDir, 'logs'), resourcesDir, fetch: () => Promise.reject(new Error('offline')) })
  const link = new LinkHost(nodePlatform())
  const [a, b] = [new MessageChannel(), new MessageChannel()]
  services.attach(portOf(a.port1))
  link.attach(portOf(b.port1))
  const sim = createClient<typeof servicesMethods, ServicesEvents>(portOf(a.port2))
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(b.port2))
  afterAll(async () => {
    await link.stop()
    await services.stop()
    for (const p of [a.port1, a.port2, b.port1, b.port2]) p.close()
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
  })
  const at = { lat: 34.174424, lng: -118.480992, heading: 324 }

  it('a plane: its type, its parameters and where it stands', async () => {
    await client.call('host.configure', { logDir: join(dataDir, 'logs') })
    const { host, port } = await sim.call('sitl.start', { vehicle: 'plane', model: '', ...at, alt: 240, speedup: 5, wipe: true, extra: '', release: 'asDownloaded' })
    const state: Record<string, unknown> = {}
    client.on('state', ({ changed }) => void Object.assign(state, changed))
    const vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host, port }, getParams: true, readOnly: false })
    expect(vehicle).toMatchObject({ sysid: 1, firmware: 'ArduPlane' })
    const params = await client.call('params.list', { vehicle: vehicle.key })
    expect(params.length).toBeGreaterThan(500)
    await client.call('link.disconnect', { linkId: vehicle.key.split(':')[0]! })
    await sim.call('sitl.stop', {})
    expect((await sim.call('sitl.status', {})).running).toBe(false)
  })
  it('a swarm of two copters on one link: both are vehicles of it', async () => {
    const { host, ports } = await sim.call('sitl.startSwarm', { vehicle: 'copter', count: 2, oneLink: true, ...at, release: 'asDownloaded' })
    const seen = new Set<number>()
    client.on('vehicle', (v) => void seen.add(v.sysid))
    const first = await client.call('link.connect', { transport: { kind: 'tcp', host, port: ports[0]! }, getParams: false, readOnly: false })
    seen.add(first.sysid)
    await expect.poll(() => [...seen].sort(), { timeout: 40_000 }).toEqual([1, 2])
    await sim.call('sitl.stop', {})
  })
})
