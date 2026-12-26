/** The parameter pages' calls over the link host's rpc, against real ArduPilot. The pages themselves: tests/params.sitl.spec.ts. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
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
const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `copter: SKIPPED, ${missing}` : 'copter', () => {
  let sitl: Sitl, host: LinkHost, logs: string, vehicle: VehicleInfo
  const channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const list = async () => new Map((await client.call('params.list', { vehicle: vehicle.key })).map((p) => [p.name, p]))
  const write = async (name: string, value: number) => (await client.call('params.write', { vehicle: vehicle.key, values: [{ name, value }] }))[0]

  beforeAll(async () => {
    logs = mkdtempSync(join(tmpdir(), 'tgcs-logs-'))
    sitl = await startSitl({ vehicle: 'copter', speedup: 10 })
    host = new LinkHost(nodePlatform())
    host.attach(portOf(channel.port1))
    await client.call('host.configure', { logDir: logs })
    vehicle = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: sitl.port }, getParams: true, readOnly: false })
  })
  afterAll(async () => {
    await host.stop()
    await sitl.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  })

  it('writes one it doesn\'t list by its name, with those that then exist, and says which it hasn\'t', async () => {
    const before = await list()
    const hidden = [{ name: 'CAM2_TYPE', value: 1 }, { name: 'CAM2_DURATION', value: 2 }, { name: 'NOT_A_PARAM', value: 3 }].filter((v) => !before.has(v.name))
    const r = await client.call('params.writeByName', { vehicle: vehicle.key, values: hidden })
    expect(r).toMatchObject({ denied: [], missing: ['NOT_A_PARAM'], canceled: false })
    expect(r.written.length).toBe(hidden.length - 1)
  }, 60_000)

  it('counts what the vehicle has, which tells that the list has to be got again', async () => {
    // the one written by name came into the list; the vehicle has it in its own only after a reboot
    const { reported, received } = await client.call('params.counts', { vehicle: vehicle.key })
    expect([received - reported, (await list()).size]).toEqual([1, received])
    await client.call('params.refresh', { vehicle: vehicle.key })
    const after = await client.call('params.counts', { vehicle: vehicle.key })
    expect(after).toEqual({ reported, received: reported })
  }, 60_000)

  it('answers when its own system ID changes', async () => {
    const name = (await list()).has('MAV_SYSID') ? 'MAV_SYSID' : 'SYSID_THISMAV'
    const r = await write(name, 1)
    expect(r).toMatchObject({ ok: true })
  })
})
