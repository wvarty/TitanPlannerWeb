import { createSocket, type Socket } from 'node:dgram'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UdpClientTransport, UdpTransport } from '../src/index.ts'
import { isMulticast } from '../src/udp.ts'
import { bytes, freeUdpPort, text, until, watch } from './util.ts'

interface Peer { socket: Socket; port: number; heard: string; from: number }
let cleanup: (() => unknown)[]
beforeEach(() => void (cleanup = []))
afterEach(async () => void (await Promise.all(cleanup.map((f) => f()))))

const peer = (port = 0) => new Promise<Peer>((done) => {
  const socket = createSocket('udp4')
  const p: Peer = { socket, port, heard: '', from: 0 }
  socket.on('message', (d, r) => {
    p.heard += text(d)
    p.from = r.port
  })
  cleanup.push(() => new Promise<void>((ok) => void socket.close(() => ok())))
  socket.bind(port, () => {
    p.port = socket.address().port
    done(p)
  })
})
const track = <T extends UdpTransport | UdpClientTransport>(t: T): T => {
  cleanup.push(() => t.close())
  return t
}

describe('listening', () => {
  it('waits for the first packet, and keeps it', async () => {
    const t = track(new UdpTransport(await freeUdpPort()))
    const w = watch(t)
    const opening = t.open()
    await new Promise((r) => setTimeout(r, 50))
    await t.write(bytes('nobody yet'))
    expect(w.states).toEqual(['opening'])
    const a = await peer()
    a.socket.send('first', Number(t.id.slice(4)), '127.0.0.1')
    await opening
    expect(w.states).toEqual(['opening', 'open'])
    expect(w.data()).toBe('first')
    await t.write(bytes('hello'))
    await until(() => a.heard === 'hello')
    expect(t.stats).toEqual({ bytesIn: 5, bytesOut: 5 })
  })
  it('answers everyone it has heard from', async () => {
    const t = track(new UdpTransport(await freeUdpPort()))
    const w = watch(t)
    const port = Number(t.id.slice(4))
    const opening = t.open()
    const [a, b] = [await peer(), await peer()]
    a.socket.send('a', port, '127.0.0.1')
    await opening
    b.socket.send('b', port, '127.0.0.1')
    await until(() => w.data() === 'ab')
    expect(t.endpoints).toEqual([`127.0.0.1:${a.port}`, `127.0.0.1:${b.port}`])
    await t.write(bytes('all'))
    await until(() => a.heard === 'all' && b.heard === 'all')
  })
  it('goes on when one of them has gone', async () => {
    const t = track(new UdpTransport(await freeUdpPort()))
    const w = watch(t)
    const port = Number(t.id.slice(4))
    const opening = t.open()
    const [a, b] = [await peer(), createSocket('udp4')]
    a.socket.send('a', port, '127.0.0.1')
    await opening
    await new Promise<void>((done) => b.send('b', port, '127.0.0.1', () => b.close(() => done())))
    await until(() => w.data() === 'ab')
    for (const s of ['1', '2', '3']) {
      await t.write(bytes(s))
      await new Promise((r) => setTimeout(r, 10))
    }
    await until(() => a.heard === '123')
    expect(w.states).toEqual(['opening', 'open'])
  })
  it('can be closed while it waits, and frees the port', async () => {
    const port = await freeUdpPort()
    const t = track(new UdpTransport(port))
    const failed = expect(t.open()).rejects.toThrow('Canceled')
    await new Promise((r) => setTimeout(r, 30))
    await t.close()
    await failed
    expect((await peer(port)).port).toBe(port)
  })
  it('says when the port is taken', async () => {
    const a = await peer()
    const t = track(new UdpTransport(a.port))
    const w = watch(t)
    await expect(t.open()).rejects.toThrow(`UDP port ${a.port} is already in use`)
    expect(w.states).toEqual(['opening', { error: expect.stringContaining('already in use') }])
  })
  it('has TP\'s default port', () => expect(new UdpTransport().label).toBe('UDP 14550'))
})

describe('client', () => {
  it('is open at once, and sends to its address whoever answers', async () => {
    const a = await peer()
    const t = track(new UdpClientTransport('localhost', a.port))
    const w = watch(t)
    await t.open()
    await t.write(bytes('hi'))
    await until(() => a.heard === 'hi')
    const b = await peer()
    b.socket.send('from b', a.from, '127.0.0.1')
    await until(() => w.data() === 'from b')
    await t.write(bytes('!'))
    await until(() => a.heard === 'hi!')
    expect(b.heard).toBe('')
    await t.close()
    expect(w.states).toEqual(['opening', 'open', 'closed'])
  })
  it('keeps the link when nothing listens', async () => {
    const t = track(new UdpClientTransport('127.0.0.1', await freeUdpPort()))
    const w = watch(t)
    await t.open()
    for (let i = 0; i < 3; i++) {
      await t.write(bytes('x'))
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(w.states).toEqual(['opening', 'open'])
  })
  it('may send to a broadcast address', async () => {
    const t = track(new UdpClientTransport('255.255.255.255', await freeUdpPort()))
    const w = watch(t)
    await t.open()
    await t.write(bytes('x'))
    await new Promise((r) => setTimeout(r, 30))
    expect(w.states).toEqual(['opening', 'open'])
  })
  it('listens on the port itself for a multicast group', async () => {
    const port = await freeUdpPort()
    const t = track(new UdpClientTransport('239.255.145.50', port))
    const w = watch(t)
    await t.open()
    const a = await peer()
    a.socket.send('direct', port, '127.0.0.1')
    await until(() => w.data() === 'direct')
    expect(['223.255.255.255', '224.0.0.0', '239.255.255.255', '240.0.0.0'].map(isMulticast)).toEqual([false, true, true, false])
  })
  it('says when the name is not found', () =>
    expect(track(new UdpClientTransport('no-such-host.invalid')).open()).rejects.toThrow(/Can't (find|look up) no-such-host/))
})
