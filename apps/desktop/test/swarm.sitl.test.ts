/** Copters on one link that fly ahead of a ground master, take up the layouts of a sequence and follow a leader's path; and three planes: a message's rate set and measured, commands to each, and a formation that holds its stations. */
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, connect, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { FrameParser, MAV_CMD, MSG_ID } from '@tgcs/core/mavlink/index.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { distanceOf, newpos } from '@tgcs/core/mission/geodesy.ts'
import { placesOf, readSequence } from '@tgcs/core/swarm/sequence.ts'
import type { SwarmStatus } from '@tgcs/core/swarm/run.ts'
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
/** One TCP port in front of several, whole packets at a time: a telemetry radio with several aircraft on it. */
async function combine(sitls: Sitl[]): Promise<{ port: number; stop(): void }> {
  const open: Socket[] = []
  const server: Server = createServer((client) => {
    open.push(client)
    for (const s of sitls) {
      const up = connect(s.port, s.host)
      const parser = new FrameParser()
      open.push(up)
      up.on('data', (d) => { for (const f of parser.push(d)) if (!client.destroyed) client.write(f.bytes) })
      up.on('error', () => undefined)
      client.on('data', (d) => { if (!up.destroyed) up.write(d) })
    }
    client.on('error', () => undefined)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    port: (server.address() as { port: number }).port,
    stop() {
      for (const s of open) s.destroy()
      server.close()
    },
  }
}

const missing = await sitlMissing('plane')
describe.skipIf(missing)(missing ? `swarm: SKIPPED, ${missing}` : 'a swarm of three planes on one link', () => {
  const sitls: Sitl[] = []
  let host: LinkHost, logs: string, mux: Awaited<ReturnType<typeof combine>>
  let planes: VehicleInfo[] = []
  const channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  const state = async (v: VehicleInfo) => client.call('vehicle.state', { vehicle: v.key })
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const speed = async (value: number) => {
    for (const p of planes) {
      await client.call('params.read', { vehicle: p.key, name: 'SIM_SPEEDUP' })
      expect((await client.call('params.write', { vehicle: p.key, values: [{ name: 'SIM_SPEEDUP', value }] }))[0]).toMatchObject({ ok: true })
    }
  }
  const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 90_000) => {
    const end = Date.now() + ms
    while (!(await ok())) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
      await wait(200)
    }
  }

  beforeAll(async () => {
    logs = mkdtempSync(join(tmpdir(), 'tgcs-swarm-'))
    for (const id of [1, 2, 3]) sitls.push(await startSitl({ vehicle: 'plane', speedup: 5, params: { SYSID_THISMAV: id, MAV_SYSID: id } }))
    mux = await combine(sitls)
    host = new LinkHost(nodePlatform())
    host.attach(portOf(channel.port1))
    await client.call('host.configure', { logDir: logs })
    await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: mux.port }, getParams: false, readOnly: false })
    await until('all three are heard', async () => (planes = (await client.call('vehicle.list', {})).filter((v) => v.firmware === 'ArduPlane')).length === 3)
    planes.sort((a, b) => a.sysid - b.sysid)
  }, 120_000)
  afterAll(async () => {
    await host?.stop()
    mux?.stop()
    for (const s of sitls) await s.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  })

  it('sends a message as often as it is told, and as it likes again', async () => {
    const vehicle = planes[1]!.key
    // the rate is of the wall clock, the vehicle's of its own: here they go together
    await speed(1)
    const rate = async () => (await client.call('inspector.rates', { vehicle })).find((r) => r.msgid === MSG_ID.ATTITUDE)?.hz ?? 0
    const ask = (hz: number) => client.call('vehicle.command', { vehicle, command: MAV_CMD.SET_MESSAGE_INTERVAL, params: [MSG_ID.ATTITUDE, hz && 1e6 / hz, 0, 0, 0, 0, 0] })
    expect((await ask(25)).outcome).toBe('accepted')
    await until('it comes 25 times a second', async () => Math.abs((await rate()) - 25) < 3, 20_000)
    expect((await ask(0)).outcome).toBe('accepted')
    await until('it comes less often', async () => (await rate()) < 15, 20_000)
    await speed(5)
  }, 60_000)

  it('answers for each plane', async () => {
    await until('they are ready to arm', async () => (await Promise.all(planes.map(state))).every((s) => (s['sensors_health'] as { prearm?: boolean }).prearm === true))
    const results = await Promise.all(planes.map((p) => client.call('vehicle.setMode', { vehicle: p.key, mode: 'TAKEOFF' })))
    expect(results.map((r) => r.outcome)).toEqual(['accepted', 'accepted', 'accepted'])
    const armed = await Promise.all(planes.map((p) => client.call('vehicle.arm', { vehicle: p.key, arm: true })))
    expect(armed.map((r) => r.outcome)).toEqual(['accepted', 'accepted', 'accepted'])
    await until('all have climbed', async () => (await Promise.all(planes.map(state))).every((s) => (s['alt'] as number) > 45))
  }, 180_000)

  it('refuses a formation with two planes in one place', async () => {
    const at = (p: VehicleInfo) => ({ vehicle: p.key, offset: { x: 30, y: 0, z: 0 } })
    await expect(client.call('swarm.run', { kind: 'formation', leader: planes[0]!.key, followers: [at(planes[1]!), at(planes[2]!)] })).rejects.toThrow(/have the same place/)
  })

  it('flies a formation that holds its stations, until it is stopped', async () => {
    const [leader, a, b] = planes as [VehicleInfo, VehicleInfo, VehicleInfo]
    expect((await client.call('vehicle.setMode', { vehicle: leader.key, mode: 'CRUISE' })).outcome).toBe('accepted')
    for (const p of [a, b]) expect((await client.call('vehicle.setMode', { vehicle: p.key, mode: 'GUIDED' })).outcome).toBe('accepted')
    await speed(1)
    // as a user holds no throttle in Cruise here, the leader keeps its trim throttle
    const stop = new AbortController()
    const seen: { t: number; d: (number | null)[] }[] = []
    const begun = Date.now()
    const run = client.call('swarm.run', { kind: 'formation', leader: leader.key, followers: [{ vehicle: a.key, offset: { x: 40, y: -40, z: 5 } }, { vehicle: b.key, offset: { x: -40, y: -40, z: -5 } }] }, {
      signal: stop.signal, onProgress: (s: SwarmStatus) => seen.push({ t: Date.now() - begun, d: s.crafts.map((c) => c.distance) }),
    })
    run.catch(() => undefined)
    const held = (ms: number) => seen.filter((s) => s.t > Date.now() - begun - ms)
    // a controller of TP's that swings about the station, some 30 m along the course
    await until('both have held their stations for a minute', () => Date.now() - begun > 65_000 && held(60_000).every((s) => s.d.every((d) => d !== null && d < 50)), 150_000)
    await expect(client.call('swarm.run', { kind: 'path', leader: leader.key, followers: [a.key], gap: 20 })).rejects.toThrow(/Stop it first/)
    stop.abort()
    await expect(run).rejects.toThrow()
    const height = await Promise.all([leader, a, b].map(async (p) => (await state(p))['alt'] as number))
    expect(height[1]! - height[0]!).toBeGreaterThan(height[2]! - height[0]!)
    // and nothing runs any more
    await expect(client.call('swarm.change', { gap: 10 })).rejects.toThrow('No swarm is flying.')
  }, 200_000)
})

const noCopter = await sitlMissing('copter')
describe.skipIf(noCopter)(noCopter ? `copters: SKIPPED, ${noCopter}` : 'three copters on one link', () => {
  const home = { lat: -35.363261, lng: 149.16523 }
  const sitls: Sitl[] = [], logs = mkdtempSync(join(tmpdir(), 'tgcs-swarm-')), channel = new MessageChannel()
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2))
  let host: LinkHost, mux: Awaited<ReturnType<typeof combine>>, craft: [VehicleInfo, VehicleInfo, VehicleInfo]
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const at = async (v: VehicleInfo) => {
    const s = await client.call('vehicle.state', { vehicle: v.key })
    return { lat: s['lat'] as number, lng: s['lng'] as number, alt: s['alt'] as number, armed: s['armed'] as boolean, mode: String(s['mode']) }
  }
  const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 60_000) => {
    const end = Date.now() + ms
    while (!(await ok())) {
      if (Date.now() > end) throw new Error(`Timed out waiting until ${what}; ${JSON.stringify(await Promise.all(craft.map(at)))}`)
      await wait(200)
    }
  }
  const up = async (v: VehicleInfo, alt: number) => {
    // a copter that has just started goes by its radio's switch once more
    await until('it can arm', async () => ((await client.call('vehicle.state', { vehicle: v.key }))['sensors_health'] as { prearm?: boolean }).prearm === true)
    expect((await client.call('vehicle.setMode', { vehicle: v.key, mode: 'Guided' })).outcome).toBe('accepted')
    await until('it arms', async () => (await client.call('vehicle.arm', { vehicle: v.key, arm: true })).outcome === 'accepted')
    expect((await client.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, alt], requireAck: true })).outcome).toBe('accepted')
    await until('it is up', async () => (await at(v)).alt > alt - 1)
  }
  const go = (v: VehicleInfo, p: { lat: number; lng: number }, alt: number) => client.call('vehicle.guided', { vehicle: v.key, ...p, alt, frame: 3 })

  beforeAll(async () => {
    for (const id of [1, 2, 3]) sitls.push(await startSitl({ vehicle: 'copter', speedup: 4, home: { ...newpos(home, 90, (id - 1) * 8), alt: 584, heading: 0 }, params: { MAV_SYSID: id, DISARM_DELAY: 0 } }))
    mux = await combine(sitls)
    host = new LinkHost(nodePlatform())
    host.attach(portOf(channel.port1))
    await client.call('host.configure', { logDir: logs })
    await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port: mux.port }, getParams: false, readOnly: false })
    let list: VehicleInfo[] = []
    await until('all three are heard', async () => (list = (await client.call('vehicle.list', {})).filter((v) => v.firmware === 'ArduCopter2')).length === 3).catch(() => undefined)
    craft = list.sort((a, b) => a.sysid - b.sysid) as typeof craft
    expect(craft).toHaveLength(3)
  }, 120_000)
  afterAll(async () => {
    await host?.stop()
    mux?.stop()
    for (const s of sitls) await s.stop()
    channel.port1.close()
    channel.port2.close()
    rmSync(logs, { recursive: true, force: true })
  })

  it('takes off, flies a mission ahead of the ground master, and returns as that leaves the path', async () => {
    const [ground, air, other] = craft, item = (command: number, north: number, alt: number) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, ...newpos(home, 0, north), alt })
    const options = { separation: 10, lead: 30, offPath: 15, takeoffSeparation: 3, v: false, altInterleave: false, accel: 2 }
    const run = (signal: AbortSignal, seen: SwarmStatus[]) => client.call('swarm.run', { kind: 'waypoint', ground: ground.key, air: air.key, others: [other.key], options }, { signal, onProgress: (s: SwarmStatus) => seen.push(s) })
    await up(ground, 40) // who walks under the swarm is a copter over it here
    expect((await run(new AbortController().signal, [])).ended).toMatch(/has no mission/)
    await client.call('mission.write', { vehicle: air.key, type: 0, items: [item(MAV_CMD.WAYPOINT, 0, 0), item(MAV_CMD.WAYPOINT, 1, 15), item(MAV_CMD.WAYPOINT, 220, 15)] })
    for (const v of [air, other]) for (const name of ['WP_ACC', 'RTL_ALT_M']) await client.call('params.read', { vehicle: v.key, name })
    const seen: SwarmStatus[] = [], phase = () => seen.at(-1)?.phase
    const flying = run(new AbortController().signal, seen)
    let ended: unknown
    flying.then((r) => (ended = r), (e: unknown) => (ended = e))
    await until('they are ahead of the ground master', () => ended !== undefined || phase() === 'followuser', 90_000)
    expect(ended).toBeUndefined()
    const north = (p: { lat: number }) => (p.lat - home.lat) * 111_195
    for (const to of [40, 90]) {
      await go(ground, newpos(home, 0, to), 40)
      await until(`they are ahead of it at ${to} m`, async () => {
        const [g, a, o] = (await Promise.all(craft.map(at))).map(north) as [number, number, number]
        return Math.abs(g - to) < 3 && Math.abs(a - g - options.lead) < 6 && Math.abs(a - o - options.separation) < 5
      })
    }
    // off the path by more than it may: they fly it to its end, spread out, return and land
    await go(ground, newpos(newpos(home, 0, 90), 90, 40), 40)
    await until('they have all landed', () => ended !== undefined, 120_000)
    expect(ended).toMatchObject({ ended: 'All have landed.' })
    expect((ended as { written: string[] }).written.join()).toMatch(/WP_ACC/)
    expect([...new Set(seen.map((s) => s.phase))]).toEqual(expect.arrayContaining(['takeoff', 'flytouser', 'followuser', 'RTH', 'Land']))
    expect((await Promise.all([air, other].map(at))).map((s) => s.armed)).toEqual([false, false])
  }, 300_000)

  it('takes up the layouts of a sequence, each in its place', async () => {
    await client.call('vehicle.setMode', { vehicle: craft[1].key, mode: 'Loiter' })
    await up(craft[1], 20)
    await up(craft[2], 25)
    const offsets = (z: number, y: number) => ({ 1: { x: -20, y, z: 30 + z }, 2: { x: 0, y, z: 20 + z }, 3: { x: 20, y, z: 25 + z } })
    const { layouts } = readSequence(JSON.stringify({ Layouts: [{ Id: 'line', DelayStart: 0, DelayEnd: 0, Offset: offsets(0, 10) }, { Id: 'away', DelayStart: 0, DelayEnd: 0, Offset: offsets(5, 40) }], Steps: ['line', 'away'] }))
    for (const layout of layouts) {
      const to = placesOf(layout, home).map((p) => ({ vehicle: craft[p.sysid - 1]!.key, ...p.to }))
      expect(to).toHaveLength(3)
      await client.call('swarm.goTo', { to })
      await until(`they are in ${layout.id}`, async () => (await Promise.all(craft.map(at))).every((s, i) => distanceOf(s, to[i]!) < 2 && Math.abs(s.alt - to[i]!.alt) < 1))
    }
  }, 180_000)

  it('follows the way its leader went, one behind the other, until it is stopped', async () => {
    const [leader, a, b] = craft, begin = await at(leader), stop = new AbortController()
    const run = client.call('swarm.run', { kind: 'path', leader: leader.key, followers: [a.key, b.key], gap: 15 }, { signal: stop.signal })
    run.catch(() => undefined)
    // around a corner, which a formation would cut
    const corner = newpos(begin, 0, 60), end = newpos(corner, 90, 60)
    await go(leader, corner, 35)
    await until('the leader is at the corner', async () => distanceOf(await at(leader), corner) < 2)
    await go(leader, end, 35)
    await until('the leader is at the end, the others behind it on its way', async () => {
      const [l, x, y] = await Promise.all(craft.map(at)) as [Awaited<ReturnType<typeof at>>, Awaited<ReturnType<typeof at>>, Awaited<ReturnType<typeof at>>]
      return distanceOf(l, end) < 2 && Math.abs(distanceOf(l, x) - 15) < 4 && Math.abs(distanceOf(l, y) - 30) < 6 && Math.abs(x.lat - end.lat) * 111_195 < 3 && Math.abs(y.lat - end.lat) * 111_195 < 3
    })
    stop.abort()
    await expect(run).rejects.toThrow()
    await wait(2000) // it reaches the last place it was sent to
    const rest = await at(a)
    await go(leader, corner, 35)
    await wait(3000)
    expect(distanceOf(await at(a), rest)).toBeLessThan(2)
  }, 180_000)
})
