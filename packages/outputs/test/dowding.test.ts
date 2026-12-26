/** Dowding against a server on this computer, as TP's Plugins/Dowding/server/node.js, and a MAVLink tracker on TCP. No account. */
import { createServer, type Server } from 'node:http'
import { createServer as tcpServer, type Server as TcpServer, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket } from 'ws'
import type { DowdingState } from '@tgcs/core/api/dowding.ts'
import { encodeV2, FrameParser, MAV_TYPE } from '@tgcs/core/mavlink/index.ts'
import { dowdingWith } from '../src/dowding.ts'
import { host, rest, until } from './host.ts'

const now = Date.now()
const asked: { path: string; auth?: string | undefined; body?: string }[] = [], subscribed: string[] = []
let sockets: WebSocket[] = []
const http: Server = createServer((req, res) => {
  let body = ''
  req.on('data', (c: Buffer) => { body += String(c) })
  req.on('end', () => {
    asked.push({ path: req.url ?? '', auth: req.headers.authorization, body })
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/1.0/authentication/login') {
      const { email, password } = JSON.parse(body) as { email: string; password: string }
      if (email !== 'pilot@example.com' || password !== 'secret') return res.writeHead(401).end('{}')
      return res.end(JSON.stringify({ token: 'test' }))
    }
    if (req.headers.authorization !== 'Bearer test') return res.writeHead(401).end('{}')
    if (req.url?.startsWith('/api/1.0/contact')) {
      return res.end(JSON.stringify([
        { id: 'c1', vehicle_id: 'v1', serial: 'SER1', vendor: 'DJI', model: 'Mavic', vehicle_last_ts: now - 5000, vehicle_last_lat: -35.36, vehicle_last_lon: 149.16, vehicle_last_hae: 600 },
        { id: 'c2', vehicle_id: 'v2', vehicle_last_ts: now - 9000, vehicle_last_lat: -35.37, vehicle_last_lon: 149.17, vehicle_last_hae: 610 },
      ]))
    }
    res.end('[]')
  })
})
const wss = new WebSocketServer({ server: http, path: '/ws' })
wss.on('connection', (s) => {
  sockets.push(s)
  s.on('message', (m) => subscribed.push(String(m)))
})
let server = ''
beforeAll(async () => {
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
  server = `127.0.0.1:${(http.address() as AddressInfo).port}`
})
afterAll(async () => {
  wss.close()
  await new Promise((r) => http.close(r))
})
const tick = (o: Record<string, unknown>) => JSON.stringify({ datatype: 'vehicle_ticks', operation: 'insert', data: { ts: Date.now(), vendor: 'DJI', model: 'Mavic', ...o } })

let stop: (() => Promise<void>) | undefined
afterEach(async () => {
  await stop?.()
  stop = undefined
  sockets = []
})
const start = () => {
  const h = host()
  const f = dowdingWith({ plain: true, reconnectMs: 100, tickMs: 50 })(h.ctx)
  stop = async () => { await f.stop?.() }
  return { h, f, state: () => h.last<DowdingState>('dowding') }
}

it('verifies, and says so when the name or password is wrong', async () => {
  const { f } = start()
  await expect(f.handlers['dowding.verify']({ server, username: 'pilot@example.com', password: 'secret' }, rest)).resolves.toEqual({ token: 'test' })
  expect(JSON.parse(asked.at(-1)!.body!)).toEqual({ email: 'pilot@example.com', password: 'secret' })
  await expect(f.handlers['dowding.verify']({ server, username: 'pilot@example.com', password: 'nope' }, rest)).rejects.toThrow('Username or password invalid')
})

it('starts with the last contacts, then follows the ticks; reconnects when the service drops it', async () => {
  const { f, state } = start()
  await f.handlers['dowding.start']({ server, username: 'pilot@example.com', password: 'secret' }, rest)
  const contact = asked.find((a) => a.path.startsWith('/api/1.0/contact'))!
  expect(contact.auth).toBe('Bearer test')
  const since = Number(new URL(contact.path, 'http://x').searchParams.get('min_ts'))
  expect(Math.abs(since - (Math.floor(Date.now() / 1000) - 120))).toBeLessThan(5)
  await until(() => sockets.length === 1 && subscribed.length === 1)
  expect(JSON.parse(subscribed[0]!)).toEqual({ event: 'vehicle_ticks', data: { headers: { authorization: 'Bearer test' } } })
  await until(() => state()?.running === true)
  expect(state().ticks.map((t) => [t.serial ?? t.id, t.hae])).toEqual([['SER1', 600], ['v2', 610]])
  // the same drone by its tick id: one marker, as the contacts are kept by serial
  sockets[0]!.send(tick({ id: 'v1', serial: 'SER1', lat: -35.3601, lon: 149.1601, hae: 601 }))
  await until(() => state().ticks.find((t) => t.serial === 'SER1')?.hae === 601)
  expect(state().ticks).toHaveLength(2)
  sockets[0]!.close()
  await until(() => sockets.length === 2 && subscribed.length === 2, 3000)
  sockets[1]!.send(tick({ id: 'v3', lat: -35.38, lon: 149.18, hae: 620 }))
  await until(() => state().ticks.length === 3)
  await f.handlers['dowding.stop']({}, rest)
  expect(state().running).toBe(false)
})

it('with the token alone, as TP does without a password; and nothing without either', async () => {
  const { f } = start()
  await f.handlers['dowding.start']({ server, token: 'test' }, rest)
  await until(() => sockets.length === 1)
  await f.handlers['dowding.stop']({}, rest)
  await expect(f.handlers['dowding.start']({ server }, rest)).rejects.toThrow('Dowding invalid settings')
})

/** A MAVLink antenna tracker: heartbeats, and MISSION_ACK to an item */
function fakeTracker() {
  const got: { name: string; data: Record<string, unknown> }[] = []
  let sock: Socket | undefined
  const send = (b: Uint8Array) => sock?.write(b)
  const srv: TcpServer = tcpServer((s) => {
    sock = s
    // Windows ends the link with a reset when the output stops: not this test's concern
    s.on('error', () => undefined)
    const p = new FrameParser()
    s.on('data', (d) => {
      for (const fr of p.push(new Uint8Array(d))) {
        got.push({ name: fr.name, data: fr.data })
        if (fr.name === 'MISSION_WRITE_PARTIAL_LIST') send(encodeV2('MISSION_REQUEST', { target_system: 255, target_component: 190, seq: 0 }, { sysid: 2, seq: 0 }))
        if (fr.name === 'MISSION_ITEM' || fr.name === 'MISSION_ITEM_INT') send(encodeV2('MISSION_ACK', { target_system: 255, target_component: 190, type: 0 }, { sysid: 2, seq: 1 }))
      }
    })
  })
  const beat = setInterval(() => send(encodeV2('HEARTBEAT', { type: MAV_TYPE.ANTENNA_TRACKER, autopilot: 3, mavlink_version: 3 }, { sysid: 2, seq: 2 })), 100)
  return { srv, got, close: () => { clearInterval(beat); sock?.destroy(); srv.close() } }
}

it('turns the tracker to the contact followed, to a place, and sets its home on a press only', async () => {
  const t = fakeTracker()
  await new Promise<void>((r) => t.srv.listen(0, '127.0.0.1', r))
  const port = (t.srv.address() as AddressInfo).port
  try {
    const { f, state } = start()
    await f.handlers['dowding.start']({ server, token: 'test' }, rest)
    await f.handlers['dowding.trackerConnect']({ to: { kind: 'tcp', host: '127.0.0.1', port }, home: { lat: -35.3, lng: 149.1, alt: 580 } }, rest)
    await until(() => state()?.tracker.running === true)
    await new Promise((r) => setTimeout(r, 300))
    // connected, nothing followed: nothing is sent, and no home
    expect(t.got.filter((g) => g.name === 'GLOBAL_POSITION_INT' || g.name.startsWith('MISSION'))).toEqual([])
    await f.handlers['dowding.track']({ target: { tick: 'SER1' } }, rest)
    await until(() => t.got.some((g) => g.name === 'GLOBAL_POSITION_INT'))
    const gpi = t.got.find((g) => g.name === 'GLOBAL_POSITION_INT')!.data
    expect([gpi.lat, gpi.lon, gpi.alt, gpi.relative_alt]).toEqual([-353600000, 1491600000, 600000, 20000])
    await new Promise((r) => setTimeout(r, 300))
    // the same place is sent once
    expect(t.got.filter((g) => g.name === 'GLOBAL_POSITION_INT')).toHaveLength(1)
    await f.handlers['dowding.track']({ target: null }, rest)
    await f.handlers['dowding.pointAt']({ lat: -35.4, lng: 149.2, alt: 700 }, rest)
    await until(() => t.got.filter((g) => g.name === 'GLOBAL_POSITION_INT').length === 2)
    expect(t.got.some((g) => g.name.startsWith('MISSION'))).toBe(false)
    await expect(f.handlers['dowding.trackerHome']({ lat: -35.31, lng: 149.11, alt: 581 }, rest)).resolves.toBe('MAV_MISSION_ACCEPTED')
    expect(t.got.find((g) => g.name === 'MISSION_WRITE_PARTIAL_LIST')!.data).toMatchObject({ start_index: 0, end_index: 1, mission_type: 0 })
    const item = t.got.find((g) => g.name === 'MISSION_ITEM' || g.name === 'MISSION_ITEM_INT')!.data
    expect([item.seq, item.command, item.frame, item.z]).toEqual([0, 16, 0, 581])
    await f.handlers['dowding.trackerStop']({}, rest)
  } finally {
    t.close()
  }
})

it('takes Cursor on Target in as contacts, however the stream is cut', async () => {
  const { f, state } = start()
  const probe = tcpServer()
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
  const port = (probe.address() as AddressInfo).port
  await new Promise((r) => probe.close(r))
  await f.handlers['dowding.cotStart']({ from: { kind: 'tcplisten', port } }, rest)
  const { connect } = await import('node:net')
  const c = connect(port, '127.0.0.1')
  await new Promise((r) => c.on('connect', r))
  const xml = `<?xml version="1.0" standalone="yes"?><event version="2.0" uid="drone-7" type="a-h-A-M-F-Q" time="${new Date(now).toISOString()}" start="x" stale="y" how="m-g"><point lat="-35.39" lon="149.19" hae="630.5" ce="9" le="9"/></event>`
  c.write('junk' + xml.slice(0, 50))
  await new Promise((r) => setTimeout(r, 50))
  c.write(xml.slice(50) + xml)
  await until(() => state()?.ticks.some((t) => t.id === 'drone-7') === true)
  expect(state().ticks.find((t) => t.id === 'drone-7')).toMatchObject({ vendor: 'CoT', model: 'a-h-A-M-F-Q', lat: -35.39, lon: 149.19, hae: 630.5, ts: Math.floor(now / 1000) * 1000 })
  c.destroy()
  await f.handlers['dowding.cotStop']({}, rest)
})
