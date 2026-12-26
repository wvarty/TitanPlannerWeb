/** RTK/GPS Inject against an NTRIP service, a TCP base and a u-blox receiver made up here, with an in-memory MAVLink link. */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SerialPortMock } from 'serialport'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RtkReceiver, RtkSource, RtkStatus } from '@tgcs/core/api/rtk.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { ubx, UbxParser } from '@tgcs/core/rtcm/ubx.ts'
import { openLink } from '../../core/test/link/fake.ts'
import { Msm7, rtcm1005 } from '../../core/test/rtcm/frames.ts'
import { makeRtk, type RtkOptions } from '../src/rtk.ts'

let folder: string
const stops: (() => unknown)[] = []
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'rtk-')) })
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s()
  await rm(folder, { recursive: true, force: true })
})

function start(o: RtkOptions = {}) {
  const l = openLink()
  l.heartbeat()
  const v = l.vehicle()
  const events: RtkStatus[] = []
  const ctx = { links: () => [l.link], selected: () => [l.link, v], emit: (_: string, s: RtkStatus) => void events.push(s) } as unknown as HostContext
  const f = makeRtk(o)(ctx)
  stops.push(() => f.stop?.())
  const call = { signal: new AbortController().signal, progress: () => undefined } as never
  const h = f.handlers
  return {
    ...l, v, events, h, call, status: () => h['rtk.status']({}, call) as RtkStatus, stop: () => h['rtk.stop']({}, call),
    connect: (source: RtkSource, receiver: RtkReceiver | null = null) => h['rtk.start']({ source, receiver, logDir: folder }, call) as Promise<void>,
    injected: () => l.t.of('GPS_RTCM_DATA').map((p) => Uint8Array.from(p.data.slice(0, p.len))),
  }
}
async function serve(on: (s: Socket) => void): Promise<{ port: number; server: Server; sockets: Socket[] }> {
  const sockets: Socket[] = []
  const server = createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    on(s)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  stops.push(() => {
    sockets.forEach((s) => s.destroy())
    return new Promise((r) => server.close(r))
  })
  return { port: (server.address() as { port: number }).port, server, sockets }
}
/** An NTRIP service with the mount point GOOD. */
async function caster() {
  const asked: string[] = []
  const heard: string[] = []
  const c = await serve((s) => s.on('data', (d) => {
    const text = d.toString('latin1')
    if (!text.startsWith('GET')) return void heard.push(text)
    asked.push(text)
    if (text.startsWith('GET /GOOD ')) s.write('HTTP/1.1 200 OK\r\nNtrip-Version: Ntrip/2.0\r\nContent-Type: gnss/data\r\nTransfer-Encoding: chunked\r\n\r\n')
    else s.end('SOURCETABLE 200 OK\r\n\r\nSTR;GOOD;x\r\nENDSOURCETABLE\r\n')
  }))
  return { ...c, asked, heard, send: (b: Uint8Array) => void c.sockets.at(-1)!.write(Buffer.concat([Buffer.from(`${b.length.toString(16)}\r\n`), b, Buffer.from('\r\n')])) }
}
const ntrip = (port: number, mount = 'GOOD'): RtkSource => ({ kind: 'ntrip', url: `http://me:pw@127.0.0.1:${port}/${mount}`, v1: false, position: true, home: { lat: -35, lng: 149, alt: 5 } })

it('takes an NTRIP stream to the vehicle, tells it where the vehicle is, and comes back after it is lost', async () => {
  const o = start({ reconnectEvery: 50 }), c = await caster()
  const msm = Msm7(1077, 1000, Array.from({ length: 20 }, (_, i) => [i + 1, 45] as const))
  await o.connect(ntrip(c.port))
  expect(c.asked[0]).toContain('Authorization: Basic bWU6cHc=')
  c.send(rtcm1005)
  await vi.waitFor(() => expect(o.status().messages).toHaveLength(1))
  c.send(msm)
  await vi.waitFor(() => expect(o.status().messages).toEqual([{ name: 'RTCM 1005', count: 1 }, { name: 'RTCM 1077', count: 1 }]))
  // the first goes as it came too, while nobody knows yet what it is: as in TP
  expect(Buffer.concat(o.injected())).toEqual(Buffer.concat([rtcm1005, rtcm1005, msm]))
  expect(o.t.of('GPS_RTCM_DATA').map((p) => [p.flags, p.len])).toEqual([[0, 25], [8, 25], [17, 180], [19, msm.length - 180]])
  expect(o.status().base!.alt).toBeCloseTo(o.v.state.Base.alt, 6)
  expect(o.status().satellites.G).toHaveLength(20)
  await vi.waitFor(() => expect(c.heard[0]).toMatch(/^\$GPGGA,[\d.]+,3500\.00,S,14900\.00,E,1,10,1\.0,5\.00,M/))
  c.sockets[0]!.destroy()
  await vi.waitFor(() => expect(o.events.at(-1)!.state).toBe('reconnecting'))
  await vi.waitFor(() => expect(o.events.at(-1)!.state).toBe('connected'))
  c.send(rtcm1005)
  await vi.waitFor(() => expect(o.status().messages[0]!.count).toBe(2))
  const { file } = o.status()
  await o.stop()
  expect(o.status().state).toBe('stopped')
  await vi.waitFor(async () => expect(await readFile(file)).toEqual(Buffer.concat([rtcm1005, msm, rtcm1005])))
})
it('tells an NTRIP service where the vehicle is now, not where home is, once it has a fix', async () => {
  const o = start(), c = await caster()
  o.say('GPS_RAW_INT', { fix_type: 6, lat: -353600000, lon: 1491600000, alt: 590_000, satellites_visible: 17, eph: 60 })
  o.v.state.update()
  await o.connect(ntrip(c.port))
  await vi.waitFor(() => expect(c.heard[0]).toMatch(/^\$GPGGA,[\d.]+,3521\.60,S,14909\.60,E,4,17,0\.6,590\.00,M/))
})
it('names the mount points when there is no such one', async () => {
  const o = start(), c = await caster()
  await expect(o.connect(ntrip(c.port, 'BAD'))).rejects.toThrow('has no mount point "BAD". It has GOOD.')
  expect(o.status().state).toBe('stopped')
})
it('opens a silent TCP connection again', async () => {
  const o = start({ silent: 1200 })
  const c = await serve((s) => void s.write(rtcm1005))
  await o.connect({ kind: 'tcp', host: '127.0.0.1', port: c.port })
  await vi.waitFor(() => expect(c.sockets.length).toBeGreaterThan(1), 5000)
  await vi.waitFor(() => expect(o.status().messages[0]!.count).toBeGreaterThan(1))
  expect(o.status().state).toBe('connected')
})

/** Takes its settings and surveys, as a ZED-F9P's answers are documented. */
function receiver() {
  const path = '/dev/tty.base'
  let port!: SerialPortMock
  const told: string[] = []
  const bauds: number[] = []
  let mode = new Uint8Array(40)
  const create = (opts: ConstructorParameters<typeof SerialPortMock>[0]) => {
    SerialPortMock.binding.createPort(path, { echo: false, record: true })
    port = new SerialPortMock({ ...opts, path })
    const parser = new UbxParser()
    const write = port.write.bind(port) as (...a: unknown[]) => boolean
    port.write = ((data: Buffer, ...rest: unknown[]) => {
      bauds.push(port.baudRate)
      for (const b of data) {
        const f = parser.push(b)
        if (!f) continue
        told.push(`${f.cls.toString(16)} ${f.id.toString(16)} ${f.payload.length}`)
        if (f.cls !== 0x06) continue
        if (f.id === 0x71 && f.payload.length === 0) say(ubx(0x06, 0x71, mode))
        else {
          if (f.id === 0x71) mode = Uint8Array.from(f.payload)
          say(ubx(0x05, 0x01, [f.cls, f.id]))
        }
      }
      return write(data, ...rest)
    }) as never
    return port
  }
  const say = (b: Uint8Array) => void setTimeout(() => port.port?.emitData(Buffer.from(b)))
  return { path, create, told, bauds, say, mode: () => mode }
}
const survey = { type: 'ublox', accuracy: 1.5, seconds: 90, shorter: false, position: null } as const

it('sets a u-blox receiver up to survey, then to use a position', async () => {
  const r = receiver()
  const o = start({ createPort: r.create })
  await o.connect({ kind: 'serial', path: r.path, baud: 115200 }, survey)
  expect(o.status()).toMatchObject({ state: 'connected', text: '' })
  expect(new Set(r.bauds)).toEqual(new Set([115200, 9600, 38400, 57600, 230400, 460800]))
  // survey-in for 90 s to 1.5 m
  expect([r.mode()[2], new DataView(r.mode().buffer).getUint32(24, true), new DataView(r.mode().buffer).getUint32(28, true)]).toEqual([1, 90, 15000])
  const svin = new Uint8Array(40), v = new DataView(svin.buffer)
  v.setUint32(8, 61, true)
  v.setUint32(28, 8000, true)
  v.setUint32(32, 60, true)
  svin[37] = 1
  r.say(ubx(0x01, 0x3b, svin))
  r.say(rtcm1005)
  await vi.waitFor(() => expect(o.status().survey).toMatchObject({ duration: 61, accuracy: 0.8, observations: 60, valid: false, active: true }))
  await vi.waitFor(() => expect(o.injected().at(-1)).toEqual(rtcm1005))
  await o.h['rtk.usePosition']({ lat: -35.36, lng: 149.16, alt: 584, name: 'x' }, o.call)
  expect(r.mode()[2]).toBe(2)
  await o.stop()
}, 20_000)
it('says when no receiver answers, and refuses the vehicle\'s own port', async () => {
  const silent = '/dev/tty.silent'
  const o = start({ createPort: (opts) => {
    SerialPortMock.binding.createPort(silent, { echo: false, record: true })
    return new SerialPortMock({ ...opts, path: silent })
  } })
  await o.connect({ kind: 'serial', path: silent, baud: 115200 }, survey)
  expect(o.status().text).toContain("didn't answer its setup")
  await expect(o.connect(ntrip(1))).rejects.toThrow('already')
}, 20_000)
