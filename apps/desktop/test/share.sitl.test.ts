/** A phone flies ArduPilot through the laptop, and drops off in the middle of it. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import type { ShareState } from '@tgcs/core/api/share.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { createClient } from '@tgcs/core/rpc/index.ts'
import { portPair } from '@tgcs/core/rpc/pair.ts'
import { readJoinLink, type Role } from '@tgcs/core/share/session.ts'
import { nodeFeatures } from '@tgcs/outputs/index.ts'
import { shareWith } from '@tgcs/outputs/share.ts'
import { dial, LaptopPort, type OpenSocket, type Session } from '../../../packages/ui/src/connection/laptop-link.ts'
import { nodePlatform } from '../src/linkhost/platform.ts'
import { sitlMissing, startSitl, type Sitl } from '../../../packages/transports/test/sitl.ts'

const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 90_000) => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}
const missing = await sitlMissing('copter')

describe.skipIf(missing !== undefined)('a phone with control through the laptop', () => {
  let sitl: Sitl, host: LinkHost, v: VehicleInfo, session: Session | undefined
  const [mine, theirs] = portPair(), laptop = createClient<typeof linkMethods, LinkEvents>(mine)
  const port = new LaptopPort(() => 'gone'), phone = createClient<typeof linkMethods, LinkEvents>(port), seen: Record<string, unknown> = {}
  let role: Role = 'view'
  beforeAll(async () => {
    sitl = await startSitl({ vehicle: 'copter', speedup: 5 })
    const sharing = shareWith({ attach: (p) => host.attach(p), port: 0 })
    host = new LinkHost(nodePlatform(), { ...nodeFeatures, share: sharing.feature })
    host.attach(sharing.local(theirs))
    v = await laptop.call('link.connect', { transport: { kind: 'tcp', host: sitl.host, port: sitl.port }, getParams: true, readOnly: false })
    await laptop.call('vehicle.select', { vehicle: v.key })
    const { link } = await laptop.call('share.start', { name: 'SITL laptop' })
    session = await dial({ ...readJoinLink(link!)!, hosts: ['127.0.0.1'] }, { id: 'phone-of-the-test', name: 'Phone' }, 'control', {
      note: (n) => { if ('r' in n) port.take(n.r); else if ('role' in n) role = n.role },
      gone: () => { port.session = undefined },
    }, ((u) => new WebSocket(u)) satisfies OpenSocket)
    port.session = session
    phone.on('state', ({ key, changed }) => { if (key === v.key) Object.assign(seen, changed) })
    Object.assign(seen, await phone.call('vehicle.state', { vehicle: v.key }))
  }, 180_000)
  afterAll(async () => {
    session?.close()
    await host?.stop()
    await sitl?.stop()
  })
  it('sees all of it, flies it once it is given control, and leaves it flying', async () => {
    expect((await phone.call('vehicle.list', {})).map((x) => x.key)).toContain(v.key)
    expect((await phone.call('params.list', { vehicle: v.key })).length).toBeGreaterThan(500)
    await expect(phone.call('vehicle.setMode', { vehicle: v.key, mode: 'Guided' })).rejects.toThrow('has control')

    await laptop.call('share.handOver', { device: 'phone-of-the-test' })
    await until('the phone has control', () => role === 'control')
    // a copter that has just started goes by its radio's switch once more
    await until('it can arm', () => (seen['sensors_health'] as { prearm?: boolean } | undefined)?.prearm === true)
    expect((await phone.call('vehicle.setMode', { vehicle: v.key, mode: 'Guided' })).outcome).toBe('accepted')
    await until('it arms', async () => (await phone.call('vehicle.arm', { vehicle: v.key, arm: true, force: false })).outcome === 'accepted')
    expect((await phone.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, 20], requireAck: true })).outcome).toBe('accepted')
    await until('the phone sees it at 18 m', () => (seen['alt'] as number) > 18)
    await expect(laptop.call('vehicle.setMode', { vehicle: v.key, mode: 'Land' })).rejects.toThrow('Phone has control')

    session!.close()
    await until('the laptop has control', async () => (await laptop.call('share.state', {}) as ShareState).controller === undefined)
    await new Promise((r) => setTimeout(r, 1500))
    const now = await laptop.call('vehicle.state', { vehicle: v.key })
    expect(now).toMatchObject({ armed: true, mode: 'Guided' })
    expect(now['alt']).toBeGreaterThan(18)
    await expect(phone.call('vehicle.setMode', { vehicle: v.key, mode: 'RTL' })).rejects.toThrow()
    await laptop.call('vehicle.setMode', { vehicle: v.key, mode: 'RTL' })
    await until('the laptop has it in RTL', async () => (await laptop.call('vehicle.state', { vehicle: v.key }))['mode'] === 'RTL')
  }, 240_000)
})
