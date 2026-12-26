import { createSocket } from 'node:dgram'
import { connect, createServer, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { MirrorState, OutputState } from '@tgcs/core/api/outputs.ts'
import { defaultCotSettings } from '@tgcs/core/outputs/cot.ts'
import { sentence } from '@tgcs/core/outputs/nmea.ts'
import { freeTcpPort, freeUdpPort } from '../../transports/test/util.ts'
import { mirror } from '../src/mirror.ts'
import { streams } from '../src/streams.ts'
import { host, rest, until } from './host.ts'

const closers: (() => unknown)[] = []
afterEach(async () => { for (const c of closers.splice(0).reverse()) await c() })
const listen = (port: number) => {
  const s = createSocket('udp4'), got: string[] = []
  s.on('message', (d) => got.push(d.toString())).bind(port, '127.0.0.1')
  closers.push(() => s.close())
  return { got, send: (text: string, to: number) => { s.send(text, to, '127.0.0.1') } }
}
const client = async (port: number) => {
  const got: string[] = []
  const s: Socket = connect(port, '127.0.0.1')
  s.on('data', (d) => got.push(d.toString())).on('error', () => {})
  closers.push(() => s.destroy())
  await new Promise((r) => s.once('connect', r))
  return { s, got }
}
const on = (h: ReturnType<typeof host>) => {
  const f = streams(h.ctx)
  closers.push(() => f.stop!())
  return { call: f.handlers, state: () => h.last<OutputState>('output') }
}

describe('MAVLink Mirror', () => {
  it('feeds several at once, and lets only those control that may', async () => {
    const h = host(), f = mirror(h.ctx)
    closers.push(() => f.stop!())
    const [tcp, udp] = [await freeTcpPort(), await freeUdpPort()]
    const other = listen(udp)
    await f.handlers['mirror.add']({ to: { kind: 'tcplisten', port: tcp }, write: true }, rest)
    await f.handlers['mirror.add']({ to: { kind: 'udpcl', host: 'localhost', port: udp }, write: false }, rest)
    const state = () => f.handlers['mirror.state']({}, rest) as MirrorState
    expect(state().links).toMatchObject([{ type: 'TCP', direction: 'Inbound', status: 'Waiting', write: true }, { type: 'UDP', direction: 'Outbound', status: 'Connected', write: false }])
    const [a, b] = [await client(tcp), await client(tcp)]
    await until(() => state().log.filter((l) => l.includes('TCP client connected from')).length === 2)
    h.fromVehicle('one')
    await until(() => [a.got, b.got, other.got].every((g) => g.join('') === 'one'))
    // what comes in goes on at once, without the vehicle saying anything
    a.s.write('fly')
    await until(() => h.toVehicle.join('') === 'fly')
    await expect(Promise.resolve(f.handlers['mirror.add']({ to: { kind: 'tcplisten', port: tcp }, write: true }, rest))).rejects.toThrow('already')
    // a client that goes and comes back
    a.s.destroy()
    b.s.destroy()
    await until(() => state().links[0]!.status === 'Waiting')
    const c = await client(tcp)
    await until(() => state().links[0]!.status === 'Connected')
    h.fromVehicle('two')
    await until(() => c.got.join('') === 'two')
    await f.handlers['mirror.remove']({ id: state().links[1]!.id }, rest)
    expect(state().log.at(-1)).toContain(`Stopped UDP connection to localhost:${udp}`)
    // the vehicle's connection goes, and its mirrors with it
    h.close()
    await until(() => state().links.length === 0)
  })
  it('says why one can’t be made', async () => {
    const h = host(), f = mirror(h.ctx), port = await freeTcpPort()
    const s = createServer().listen(port)
    closers.push(() => f.stop!(), () => s.close())
    await expect(Promise.resolve(f.handlers['mirror.add']({ to: { kind: 'tcplisten', port }, write: false }, rest))).rejects.toThrow(`port ${port} is in use by another program`)
  })
  it('a UDP listener never sends what others send to a vehicle without write access', async () => {
    const h = host(), f = mirror(h.ctx), [port, own] = [await freeUdpPort(), await freeUdpPort()]
    closers.push(() => f.stop!())
    await f.handlers['mirror.add']({ to: { kind: 'udp', port }, write: false }, rest)
    const gcs = listen(own)
    await until(() => {
      gcs.send('arm!', port)
      return (f.handlers['mirror.state']({}, rest) as MirrorState).links[0]!.status === 'Connected'
    })
    h.fromVehicle('x')
    await until(() => gcs.got.includes('x'))
    expect(h.toVehicle).toEqual([])
  })
})

describe('outputs', () => {
  it('sends NMEA at its pace until it is stopped', async () => {
    const h = host(), o = on(h), port = await freeTcpPort()
    await o.call['output.start']({ id: 'nmea', to: { kind: 'tcplisten', port }, rate: 1 }, rest)
    expect(o.state()).toMatchObject({ running: true, status: `Waiting for the other end of TCP port ${port}`, tone: 'caution' })
    const c = await client(port)
    await o.call['output.set']({ id: 'nmea', rate: 20 }, rest)
    await until(() => c.got.join('').split('$GPRPY').length > 5)
    expect(c.got.join('')).toMatch(/^\$GPGGA,\d{6}\.\d{3},3521\.60000,S,14909\.60000,E,1,10,1,594,M,19\.\d,M,,\*..\r\n\$GPGLL/)
    expect(o.state()).toMatchObject({ status: `Sending to TCP port ${port}`, tone: 'good' })
    await expect(Promise.resolve(o.call['output.start']({ id: 'nmea', to: { kind: 'tcplisten', port }, rate: 1 }, rest))).rejects.toThrow('running already')
    await o.call['output.stop']({ id: 'nmea' }, rest)
    expect(o.state()).toEqual({ id: 'nmea', running: false, status: 'Not sending', tone: 'off' })
    // the port is free again: TP's P-FIX-08
    await o.call['output.start']({ id: 'microdrones', to: { kind: 'tcplisten', port }, }, rest)
    const d = await client(port)
    await until(() => d.got.join('').includes('#9,'))
  })
  // TP MissionPlannerTests/Controls/CotSenderTests.cs
  it('StopSendsTheEndingsWhenTheTransportIsFine', async () => {
    const h = host(), o = on(h), port = await freeUdpPort(), tak = listen(port)
    await o.call['output.start']({ id: 'cot', to: { kind: 'udpcl', host: '127.0.0.1', port }, settings: { ...defaultCotSettings, rows: [] } }, rest)
    await until(() => tak.got.length > 0)
    const before = tak.got.length
    const t = Date.now()
    await o.call['output.stop']({ id: 'cot' }, rest)
    expect(Date.now() - t).toBeGreaterThan(450)
    await new Promise((r) => setTimeout(r, 100))
    expect(tak.got.slice(before).map((e) => /uid="[^"]*"/.exec(e)![0])).toEqual(['uid="NOsysid1"', 'uid="NOsysid1"'])
    const times = tak.got.at(-1)!.match(/(time|start|stale)="([^"]+)"/g)!.map((x) => x.split('"')[1])
    expect(new Set(times).size).toBe(1)
  })
  it('StopInterruptsABlockedSendAndReleasesTheTransport', async () => {
    // a server that takes the connection and never reads
    const held: Socket[] = [], server = createServer((s) => { held.push(s.pause()) })
    const port = await freeTcpPort()
    server.listen(port, '127.0.0.1')
    closers.push(() => { for (const s of held) s.destroy() }, () => server.close())
    const h = host(), o = on(h)
    await o.call['output.start']({ id: 'cot', to: { kind: 'tcp', host: '127.0.0.1', port }, settings: { ...defaultCotSettings, interval: 1, rows: [] } }, rest)
    await until(() => o.state()?.tone === 'good')
    const t = Date.now()
    await o.call['output.stop']({ id: 'cot' }, rest)
    expect(Date.now() - t).toBeLessThan(5000)
    await o.call['output.start']({ id: 'cot', to: { kind: 'tcp', host: '127.0.0.1', port }, settings: defaultCotSettings }, rest)
  })
  // GitHub's macOS runners deliver no multicast, not even back to themselves; it runs everywhere else
  it.skipIf(!!process.env['GITHUB_ACTIONS'] && process.platform === 'darwin')('sends CoT to a multicast group out of every adapter', async () => {
    const h = host(), o = on(h), port = await freeUdpPort(), got: string[] = []
    const s = createSocket({ type: 'udp4', reuseAddr: true })
    closers.push(() => s.close())
    await new Promise<void>((r) => { s.bind(port, () => r()) })
    const adapters = await o.call['output.adapters']({}, rest)
    if (!adapters.length) return
    for (const a of adapters) try { s.addMembership('239.2.3.1', a.address) } catch { /* one that can't */ }
    s.on('message', (d) => got.push(d.toString()))
    await o.call['output.start']({ id: 'cot', to: { kind: 'multicast', group: '239.2.3.1', port, adapter: '' }, settings: { ...defaultCotSettings, rows: [{ sysid: '1', uid: 'HAWK' }] } }, rest)
    await until(() => got.length > 0)
    expect(got[0]).toContain('uid="HAWK"')
  })
})

describe('Follow Me', () => {
  const gga = (lat = '3521.60000', quality = 1) => sentence(`$GNGGA,090503.00,${lat},S,14909.60000,E,${quality},09,1.1,584.0,M,19.2,M,,`)
  it('sends where to only in Guided, with a position and not after the GPS went quiet', async () => {
    const h = host({ mode: 'Loiter' }), o = on(h), port = await freeUdpPort(), own = await freeUdpPort(), gps = listen(own)
    await o.call['output.start']({ id: 'followme', from: { kind: 'udp', port }, rate: 20, height: 10 }, rest)
    await until(() => {
      gps.send(gga('', 0), port)
      return o.state()?.status === 'Waiting for the GPS to have a position'
    })
    gps.send(gga(), port)
    await until(() => o.state()?.status === 'The vehicle follows once it is in Guided')
    const sent = () => h.events.filter(([n]) => n === 'SET_POSITION_TARGET_GLOBAL_INT').map(([, d]) => d as Record<string, number>)
    expect(sent()).toEqual([])
    h.v.state.mode = 'Guided'
    await until(() => sent().length > 1)
    expect(sent()[0]).toMatchObject({ lat_int: -353600000, lon_int: 1491600000, alt: 10, coordinate_frame: 3 })
    await until(() => o.state()?.status === 'Following, 9 satellites, HDOP 1.1')
    await until(() => o.state()?.tone !== 'good', 7000)
    const n = sent().length
    await new Promise((r) => setTimeout(r, 200))
    expect(sent()).toHaveLength(n)
    expect(h.events.some(([name]) => name === 'COMMAND_LONG' || name === 'SET_MODE')).toBe(false)
  }, 20_000)
  it('is refused on a connection that is read only, as is who would control through the Mirror', async () => {
    const h = host({ mode: 'Guided' }), o = on(h), port = await freeUdpPort(), from = { kind: 'udp', port } as const
    h.link.readOnly = true
    await expect(o.call['output.start']({ id: 'followme', from, rate: 20, height: 10 }, rest)).rejects.toThrow('read only')
    expect(o.state()?.running ?? false).toBe(false)
    await expect(o.call['output.start']({ id: 'movingbase', from, rate: 20, rally: true, height: 10 }, rest)).rejects.toThrow('read only')
    await expect(mirror(h.ctx).handlers['mirror.add']({ to: from, write: true }, rest)).rejects.toThrow('read only')
    // only the map's base is moved
    await o.call['output.start']({ id: 'movingbase', from, rate: 20, rally: false, height: 10 }, rest)
    await o.call['output.stop']({ id: 'movingbase' }, rest)
  })
  it('Moving Base opens another kind of connection after a TCP server was used', async () => {
    const h = host(), o = on(h), tcp = await freeTcpPort(), udp = await freeUdpPort(), gps = listen(await freeUdpPort())
    const base = { id: 'movingbase', rate: 20, rally: false, height: 100 } as const
    await o.call['output.start']({ ...base, from: { kind: 'tcplisten', port: tcp } }, rest)
    await client(tcp)
    await o.call['output.stop']({ id: 'movingbase' }, rest)
    await o.call['output.start']({ ...base, from: { kind: 'udp', port: udp } }, rest)
    await until(() => {
      gps.send(gga(), udp)
      return (h.v.state as { Base?: { alt: number } }).Base?.alt === 584
    })
  })
  it('Moving Base puts the base on the vehicle’s state, and nothing on the link', async () => {
    const h = host(), o = on(h), port = await freeUdpPort(), gps = listen(await freeUdpPort())
    await o.call['output.start']({ id: 'movingbase', from: { kind: 'udp', port }, rate: 20, rally: false, height: 100 }, rest)
    await until(() => {
      gps.send(gga(), port)
      return (h.v.state as { Base?: { alt: number } }).Base?.alt === 584
    })
    await until(() => o.state()?.status === 'On the map, 9 satellites, HDOP 1.1')
    expect(h.events.every(([n]) => n === 'output')).toBe(true)
  })
})
