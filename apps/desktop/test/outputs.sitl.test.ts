/** What goes out beside the link, with real ArduPilot: a second ground station through the Mirror, signed links, the web server, Follow Me. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createConnection, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type VehicleInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { COPTER_MODE, MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { sentence } from '@tgcs/core/outputs/nmea.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { nodeFeatures } from '@tgcs/outputs/index.ts'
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
const freePort = () => new Promise<number>((r) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number }
    s.close(() => { r(port) })
  })
})
/** A ground station: a link host of its own, as the app has one. */
async function station() {
  const channel = new MessageChannel(), host = new LinkHost(nodePlatform(), nodeFeatures), dir = mkdtempSync(join(tmpdir(), 'tgcs-outputs-'))
  host.attach(portOf(channel.port1))
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(channel.port2)), state: Record<string, unknown> = {}
  client.on('state', ({ changed }) => { Object.assign(state, changed) })
  await client.call('host.configure', { logDir: dir })
  return {
    client, state, dir,
    connect: async (port: number, getParams = false) => {
      const v = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port }, getParams, readOnly: false })
      await client.call('vehicle.select', { vehicle: v.key })
      return v
    },
    stop: async () => {
      await host.stop()
      channel.port1.close()
      channel.port2.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 60_000) => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}
const dm = (v: number, n: number) => `${String(Math.trunc(v)).padStart(n, '0')}${((v % 1) * 60).toFixed(5).padStart(8, '0')}`
/** An NMEA GPS on TCP, south and east. */
async function gpsAt(where: () => { lat: number; lng: number }) {
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    const t = setInterval(() => s.write(sentence(`$GPGGA,033011.40,${dm(-where().lat, 2)},S,${dm(where().lng, 3)},E,1,10,0.8,584.0,M,19.5,M,,`)), 200)
    s.on('close', () => clearInterval(t))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return {
    port: (server.address() as { port: number }).port,
    close: () => {
      sockets.forEach((s) => s.destroy())
      server.close()
    },
  }
}
type Station = Awaited<ReturnType<typeof station>>
const mode = async (s: Station, v: VehicleInfo, name: string) => (await s.client.call('vehicle.setMode', { vehicle: v.key, mode: name })).outcome

const missing = await sitlMissing('copter')
describe.skipIf(missing)(missing ? `outputs: SKIPPED, ${missing}` : 'outputs', () => {
  let sitl: Sitl, a: Station, vehicle: VehicleInfo
  beforeAll(async () => {
    sitl = await startSitl({ vehicle: 'copter', speedup: 5 })
    a = await station()
    vehicle = await a.connect(sitl.port)
  })
  afterAll(async () => {
    await a.stop()
    await sitl.stop()
  })

  it('gives a second ground station the vehicle through the Mirror, and lets it control only when it may', async () => {
    const port = await freePort(), b = await station()
    try {
      await a.client.call('mirror.add', { to: { kind: 'tcplisten', port }, write: true })
      const seen = await b.connect(port, true)
      expect(seen).toMatchObject({ sysid: 1, firmware: 'ArduCopter2' })
      expect((await b.client.call('params.list', { vehicle: seen.key })).length).toBeGreaterThan(900)
      // a vehicle that has just started goes back to its switch's mode once
      await until('both see Loiter', async () => {
        if ((await mode(b, seen, 'Loiter')) !== 'accepted') return false
        await new Promise((r) => setTimeout(r, 1500))
        return a.state['mode'] === 'Loiter' && b.state['mode'] === 'Loiter'
      })
      const mirror = await a.client.call('mirror.state', {})
      expect(mirror.links).toHaveLength(1)
      expect(mirror.links[0]!.bytesIn).toBeGreaterThan(100)
      await a.client.call('mirror.remove', { id: mirror.links[0]!.id })
      // stopped and added again while connected, now only to look
      const c = await station()
      try {
        await a.client.call('mirror.add', { to: { kind: 'tcplisten', port }, write: false })
        const looks = await c.connect(port)
        await until('it sees the vehicle', () => c.state['mode'] === 'Loiter')
        await mode(c, looks, 'AltHold').catch(() => undefined)
        expect(a.state['mode']).toBe('Loiter')
      } finally {
        await a.client.call('mirror.remove', { id: (await a.client.call('mirror.state', {})).links[0]!.id })
        await c.stop()
      }
    } finally { await b.stop() }
  })

  it('takes the rally point along with Moving Base', async () => {
    const { port, close } = await gpsAt(() => ({ lat: -35.3601, lng: 149.1602 }))
    try {
      await a.client.call('output.start', { id: 'movingbase', from: { kind: 'tcp', host: '127.0.0.1', port }, rate: 1, rally: true, height: 60 })
      const rally = async () => (await a.client.call('mission.read', { vehicle: vehicle.key, type: 2 })) as { lat: number; lng: number; alt: number }[]
      await until('the vehicle has it', async () => {
        const [p] = await rally()
        return p !== undefined && distanceOf(p, { lat: -35.3601, lng: 149.1602 }) < 1 && p.alt === 60
      })
      expect(await rally()).toHaveLength(1)
      await a.client.call('output.stop', { id: 'movingbase' })
    } finally { close() }
  })

  it('flies to where the web server’s guided page and the GPS of Follow Me say', async () => {
    const until3D = () => until('it can arm', async () => {
      if ((await mode(a, vehicle, 'Guided')) !== 'accepted') return false
      return (await a.client.call('vehicle.arm', { vehicle: vehicle.key, arm: true, force: false }).catch(() => undefined))?.outcome === 'accepted'
    }, 120_000)
    await until3D()
    await a.client.call('vehicle.command', { vehicle: vehicle.key, command: 22, params: [0, 0, 0, 0, 0, 0, 15], requireAck: true })
    await until('it has taken off', () => Number(a.state['alt']) > 13)
    const start = { lat: Number(a.state['lat']), lng: Number(a.state['lng']) }, at = () => ({ lat: Number(a.state['lat']), lng: Number(a.state['lng']) })

    const port = await freePort()
    expect(await a.client.call('web.configure', { on: true, port, lan: false, dataDir: a.dir })).toMatchObject({ running: true })
    const there = { lat: start.lat + 0.0004, lng: start.lng }
    expect(await (await fetch(`http://127.0.0.1:${port}/guided?lat=${there.lat}&lng=${there.lng}&alt=15`)).text()).toBe('Sent Guide Mode Wp')
    await until('it is where the page sent it', () => distanceOf(at(), there) < 3)
    expect(await (await fetch(`http://127.0.0.1:${port}/location.kml`)).text()).toContain(`<latitude>${String(a.state['lat']).slice(0, 7)}`)
    await a.client.call('web.configure', { on: false, port, lan: false, dataDir: a.dir })

    const person = { lat: start.lat - 0.0003, lng: start.lng + 0.0004 }
    const gps = await gpsAt(() => person)
    try {
      await a.client.call('output.start', { id: 'followme', from: { kind: 'tcp', host: '127.0.0.1', port: gps.port }, rate: 2, height: 25 })
      await until('it is over the person', () => distanceOf(at(), person) < 3 && Number(a.state['alt']) > 23)
      // another mode, and it is left alone
      expect(await mode(a, vehicle, 'Loiter')).toBe('accepted')
      await until('it loiters', () => a.state['mode'] === 'Loiter')
      const held = at()
      person.lat = start.lat + 0.0006
      await new Promise((r) => setTimeout(r, 3000))
      expect(distanceOf(at(), held)).toBeLessThan(6)
      await a.client.call('output.stop', { id: 'followme' })
    } finally {
      gps.close()
      await a.client.call('vehicle.arm', { vehicle: vehicle.key, arm: false, force: true })
    }
  })

  it('signs: the vehicle takes commands only from who has the key, also after connecting again', async () => {
    // the vehicle's second port, which unlike the first (USB) wants signed messages once there is a key
    const unsigned = async (name: 'STABILIZE' | 'ALT_HOLD') => {
      const s = createConnection(sitl.port + 2, '127.0.0.1')
      s.on('error', () => undefined).resume()
      await new Promise((r) => s.once('connect', r))
      for (let seq = 0; seq < 5; seq++) {
        s.write(encodeV2('COMMAND_LONG', { command: MAV_CMD.DO_SET_MODE, param1: 1, param2: COPTER_MODE[name] }, { seq, targetSystem: 1, targetComponent: 1 }))
        await new Promise((r) => setTimeout(r, 300))
      }
      s.destroy()
    }
    await unsigned('ALT_HOLD')
    await until('an unsigned command is taken while there is no key', () => a.state['mode'] === 'Althold')
    await unsigned('STABILIZE')
    await until('and another', () => a.state['mode'] === 'Stabilize')
    await a.client.call('signing.load', { dataDir: a.dir })
    expect((await a.client.call('signing.add', { name: 'field', passphrase: 'correct horse 42' })).keys).toHaveLength(1)
    const file = readFileSync(join(a.dir, 'signing-keys.json'), 'utf8')
    expect(file).not.toContain('field')
    await until('it is disarmed', () => a.state['armed'] === false)
    await a.client.call('signing.use', { vehicle: vehicle.key, name: 'field' })
    expect(await a.client.call('signing.vehicle', { vehicle: vehicle.key })).toMatchObject({ signing: true, key: 'field' })
    expect(await mode(a, vehicle, 'AltHold')).toBe('accepted')
    await until('it holds', () => a.state['mode'] === 'Althold')

    await unsigned('STABILIZE')
    expect(a.state['mode']).toBe('Althold')
    const c = await station()
    try {
      await c.client.call('signing.load', { dataDir: c.dir })
      await c.client.call('signing.add', { name: 'same', passphrase: 'correct horse 42' })
      const seen = await c.connect(sitl.port + 2)
      await until('the key is found', async () => (await c.client.call('signing.vehicle', { vehicle: seen.key })).key === 'same')
      expect(await mode(c, seen, 'Stabilize')).toBe('accepted')
      await until('it changed', () => a.state['mode'] === 'Stabilize')
    } finally { await c.stop() }

    await a.client.call('signing.use', { vehicle: vehicle.key, name: null })
    expect(await a.client.call('signing.vehicle', { vehicle: vehicle.key })).toMatchObject({ signing: false, key: null })
  })
})
