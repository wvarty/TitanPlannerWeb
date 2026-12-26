/** The DroneCAN feature over real sockets: CAN over multicast, and an SLCAN adapter made up here behind TCP. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { connect, createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CanMessage, CanState, CanWay } from '@tgcs/core/api/dronecan.ts'
import { bytesOf, crc16, decode, TransferReader, frameLine, parseLine, RTCM_STREAM, TARGETTED, type CanBus, type CanFrame } from '@tgcs/core/dronecan/index.ts'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { Emitter } from '@tgcs/core/util/event.ts'
import { FakeNode } from '../../core/test/dronecan/fake-node.ts'
import { dronecan, MulticastBus, specOf } from '../src/dronecan.ts'

let folder: string
const stops: (() => unknown)[] = []
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'can-')) })
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s()
  await rm(folder, { recursive: true, force: true })
})
function start() {
  const said: [string, unknown][] = []
  const f = dronecan({ links: () => [], emit: (e: string, d: unknown) => void said.push([e, d]) } as unknown as HostContext)
  stops.push(() => f.stop?.())
  const ctx = (signal = new AbortController().signal, progress: (p: never) => void = () => undefined) => ({ signal, progress }) as never
  return { said, h: f.handlers, ctx, status: () => f.handlers['dronecan.status']({}, ctx()) as CanState, connect: (way: CanWay) => f.handlers['dronecan.connect']({ way, logDir: folder }, ctx()) as Promise<void> }
}
/** An adapter with a node behind it; `answers`: it says it took a command. */
async function adapter(answers = true) {
  const told: string[] = []
  const frames = new Emitter<CanFrame>()
  let client: Socket | undefined
  const server = createServer((s) => {
    client = s
    let text = ''
    s.on('error', () => undefined)
    s.on('data', (d) => {
      text += d.toString('latin1')
      for (let i = text.indexOf('\r'); i >= 0; i = text.indexOf('\r')) {
        const line = text.slice(0, i)
        text = text.slice(i + 1)
        const f = parseLine(line)
        if (f) frames.emit(f)
        else if (line) {
          told.push(line)
          if (answers) s.write('\r')
        }
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  stops.push(() => {
    client?.destroy()
    server.close()
  })
  const bus: CanBus = { onFrame: frames.event, send: (f) => void client?.write(`${frameLine(f)}\r`) }
  const node = new FakeNode(bus, 42)
  const timer = setInterval(() => node.second(), 200)
  stops.push(() => clearInterval(timer))
  return { told, node, frames, way: { kind: 'slcan', transport: { kind: 'tcp', host: '127.0.0.1', port: (server.address() as { port: number }).port } } as const }
}

it('works a node over SLCAN: parameters, files, firmware, statistics, log', async () => {
  const a = await adapter(), o = start()
  await o.connect(a.way)
  expect(a.told).toEqual(['C', 'S8', 'N', 'V', 'O', 'F'])
  await vi.waitFor(() => expect(o.status().nodes.find((n) => n.id === 42)?.info?.name).toBe('org.ardupilot.MatekL431-GPS'), 3000)
  const { params } = await o.h['dronecan.params']({ node: 42 }, o.ctx())
  expect(params).toHaveLength(4)
  expect(await o.h['dronecan.setParam']({ node: 42, name: 'RATE', type: 'real', value: 5 }, o.ctx())).toMatchObject({ value: 5 })
  expect(await o.h['dronecan.saveParams']({ node: 42 }, o.ctx())).toBe(true)
  await writeFile(join(folder, 'up.bin'), 'some text')
  await o.h['dronecan.writeFile']({ node: 42, path: '/up.bin', from: join(folder, 'up.bin') }, o.ctx())
  await o.h['dronecan.readFile']({ node: 42, path: '/up.bin', to: join(folder, 'down.bin') }, o.ctx())
  expect(await readFile(join(folder, 'down.bin'), 'utf8')).toBe('some text')
  const image = Uint8Array.from({ length: 3000 }, (_, i) => i & 255)
  expect(await o.h['dronecan.update']({ node: 42, image }, o.ctx())).toBe('sent')
  // it has the last piece a moment after it was sent
  await vi.waitFor(() => expect(a.node.firmware).toEqual(image))
  a.node.stats()
  a.node.log('no fix')
  await vi.waitFor(() => expect(o.status().nodes.find((n) => n.id === 42)?.can[0]).toMatchObject({ rx_received: 99, rx_errors: 1 }))
  expect(o.said.find(([e]) => e === 'dronecanLog')?.[1]).toMatchObject({ node: 42, level: 2, source: 'gps', text: 'no fix' })
  await expect((async () => o.h['dronecan.params']({ node: 43 }, o.ctx()))()).rejects.toThrow('There is no node 43')

  const seen: CanMessage[][] = []
  const stop = new AbortController()
  const inspecting = o.h['dronecan.inspect']({}, o.ctx(stop.signal, (p: CanMessage[]) => void seen.push(p)))
  await vi.waitFor(() => expect(seen.at(-1)?.find((m) => m.node === 42 && m.type === 'uavcan.protocol.NodeStatus')?.count).toBeGreaterThan(2), 3000)
  expect(() => structuredClone(seen.at(-1))).not.toThrow()
  stop.abort()
  await inspecting

  const { log } = o.status()
  await o.h['dronecan.disconnect']({ exit: true }, o.ctx())
  await vi.waitFor(() => expect(a.told.at(-1)).toBe('C'))
  await vi.waitFor(async () => expect((await readFile(log, 'latin1')).split('\r').filter((l) => parseLine(l)).length).toBeGreaterThan(50))
  expect(o.status()).toMatchObject({ state: 'closed', nodes: [] })
}, 15_000)
it('says when nothing there speaks SLCAN, and is canceled', async () => {
  const a = await adapter(false), o = start()
  await expect(o.connect(a.way)).rejects.toThrow('answers as an SLCAN adapter does')
  const p = o.connect(a.way)
  setTimeout(() => void o.h['dronecan.disconnect']({ exit: false }, o.ctx()), 200)
  await expect(p).rejects.toThrow('Canceled')
  expect(o.status().state).toBe('closed')
}, 20_000)

it('carries a GPS over TCP, both ways of reaching it', async () => {
  const a = await adapter(), o = start()
  await o.connect(a.way)
  await vi.waitFor(() => expect(o.status().nodes.some((n) => n.id === 42)).toBe(true), 3000)
  const port = 20_000 + (process.pid % 20_000)
  const program = async () => {
    const s = connect(port, '127.0.0.1')
    const got: number[] = []
    s.on('data', (d) => got.push(...d))
    await new Promise((r) => s.once('connect', r))
    stops.push(() => s.destroy())
    return { s, got }
  }
  const can = a.node
  await o.h['dronecan.gps']({ port, node: 42, baud: 230400, lock: true }, o.ctx())
  const options: unknown[] = []
  const reader = new TransferReader()
  a.frames.event((f) => {
    const t = reader.add(f)
    if (t?.type.name === TARGETTED && t.source === 127) options.push((decode(t.type.request, t.payload) as { options: unknown }).options)
  })
  const p = await program()
  await vi.waitFor(() => expect(o.status().gps).toEqual({ node: 42, port, connected: true }))
  can.send(TARGETTED, 'message', 0, { protocol: { protocol: 2 }, target_node: 127, serial_id: -1, baudrate: 230400, options: 1, buffer: bytesOf('from gps') })
  can.send(TARGETTED, 'message', 0, { protocol: { protocol: 2 }, target_node: 5, serial_id: -1, baudrate: 230400, options: 1, buffer: bytesOf('not ours') })
  await vi.waitFor(() => expect(Buffer.from(p.got).toString()).toBe('from gps'))
  p.s.write('to gps')
  // what it is sent, and what keeps it open
  await vi.waitFor(() => expect(options.length).toBeGreaterThan(2), 3000)
  expect(new Set(options)).toEqual(new Set([1]))
  p.s.destroy()
  options.length = 0
  await o.h['dronecan.gps']({ port, node: 42, baud: 230400, lock: false }, o.ctx())
  const free = await program()
  free.s.write('to gps')
  await vi.waitFor(() => expect(options.length).toBeGreaterThan(8), 3000)
  expect(new Set(options)).toEqual(new Set([0]))
  await o.h['dronecan.gps']({ port: port + 1, node: null, baud: 230400, lock: true }, o.ctx())
  const q = connect(port + 1, '127.0.0.1')
  stops.push(() => q.destroy())
  const got: number[] = []
  q.on('data', (d) => got.push(...d))
  await vi.waitFor(() => expect(o.status().gps?.connected).toBe(true))
  can.send(RTCM_STREAM, 'message', 0, { protocol_id: 3, data: bytesOf('rtcm') })
  await vi.waitFor(() => expect(Buffer.from(got).toString()).toBe('rtcm'))
  await o.h['dronecan.gpsStop']({}, o.ctx())
  expect(o.status().gps).toBeNull()
}, 15_000)

it('puts frames in multicast packets as pydronecan does', async () => {
  const failed = vi.fn()
  const [a, b] = [new MulticastBus(2, failed), new MulticastBus(2, failed)]
  stops.push(() => a.close(), () => b.close())
  await Promise.all([a.open('127.0.0.1'), b.open('127.0.0.1')])
  const got: CanFrame[] = []
  b.onFrame((f) => got.push(f))
  const f = { id: 0x1e015501, fd: false, data: Uint8Array.of(1, 2, 0xc0) }
  a.send(f)
  await vi.waitFor(() => expect(got).toEqual([f]))
  expect(failed).not.toHaveBeenCalled()
  expect(crc16(bytesOf('123456789'))).toBe(0x29b1)
})
it('opens a link again as it was', () => {
  expect(specOf('serial:/dev/ttyACM0', 57600)).toEqual({ kind: 'serial', path: '/dev/ttyACM0', baud: 57600 })
  expect(specOf('tcp:127.0.0.1:5760', undefined)).toEqual({ kind: 'tcp', host: '127.0.0.1', port: 5760 })
  expect(specOf('ble:abc', undefined)).toBeUndefined()
})
