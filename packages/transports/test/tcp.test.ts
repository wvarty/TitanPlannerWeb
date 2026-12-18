import { createServer, type Server, type Socket } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TcpTransport } from '../src/index.ts'
import { bytes, freeTcpPort, text, until, watch } from './util.ts'

let server: Server
let port: number
let sockets: Socket[]
let heard: string
const listen = (p = 0) => new Promise<void>((done) => {
  server = createServer((s) => {
    sockets.push(s)
    s.on('data', (d) => (heard += text(d))).on('error', () => {})
  }).listen(p, '127.0.0.1', () => {
    port = (server.address() as { port: number }).port
    done()
  })
})
const stop = () => new Promise<void>((done) => {
  for (const s of sockets.splice(0)) s.destroy()
  server.close(() => done())
})
let open: TcpTransport[] = []
const make = (...a: ConstructorParameters<typeof TcpTransport>) => {
  const t = new TcpTransport(...a)
  open.push(t)
  return t
}
beforeEach(async () => {
  sockets = []
  heard = ''
  open = []
  await listen()
})
afterEach(async () => {
  await Promise.all(open.map((t) => t.close()))
  await stop()
})

it('carries bytes both ways', async () => {
  const t = make('localhost', port)
  const w = watch(t)
  await t.open()
  await t.write(bytes('hello'))
  await until(() => heard === 'hello')
  sockets[0]!.write('there')
  await until(() => w.data() === 'there')
  expect(t.stats).toEqual({ bytesIn: 5, bytesOut: 5 })
  expect([t.id, t.label, t.kind]).toEqual([`tcp:localhost:${port}`, `TCP localhost:${port}`, 'tcp'])
  await t.close()
  await t.close()
  expect(w.states).toEqual(['opening', 'open', 'closed'])
  await expect(t.write(bytes('x'))).rejects.toThrow('is not open')
})
it('has TP\'s default port', () => expect(new TcpTransport('h').id).toBe('tcp:h:5760'))
it('sends what was written before it closes', async () => {
  const t = make('127.0.0.1', port)
  await t.open()
  void t.write(new Uint8Array(200_000).fill(65))
  await t.close()
  await until(() => heard.length === 200_000)
})
it('opens again after closing', async () => {
  const t = make('127.0.0.1', port)
  const w = watch(t)
  await t.open()
  void t.close()
  await t.open()
  await until(() => sockets.length === 2)
  await t.write(bytes('again'))
  await until(() => heard === 'again')
  expect(w.states.at(-1)).toBe('open')
})
it('says in plain words why it can\'t connect', async () => {
  const t = make('127.0.0.1', await freeTcpPort())
  const w = watch(t)
  await expect(t.open()).rejects.toThrow('refused the connection. Check that the other end is started')
  expect(w.states).toEqual(['opening', { error: expect.stringContaining('refused the connection') }])
  await t.close()
  expect(w.states).toHaveLength(2)
  await expect(make('no-such-host.invalid', 1).open()).rejects.toThrow(/Can't (find|look up) no-such-host\.invalid/)
})
it('reports a connection the other end closed, or cut', async () => {
  for (const cut of [(s: Socket) => s.end(), (s: Socket) => s.resetAndDestroy()]) {
    const t = make('127.0.0.1', port)
    const w = watch(t)
    await t.open()
    await until(() => sockets.length === 1)
    cut(sockets.pop()!)
    await until(() => w.states.length === 3)
    expect(w.states[2]).toEqual({ error: `The connection to 127.0.0.1:${port} was closed by the other end.` })
  }
})
it('can be closed while it connects', async () => {
  const t = make('192.0.2.1', 5760) // an address nobody has
  const w = watch(t)
  const opening = t.open()
  const failed = expect(opening).rejects.toThrow('Canceled')
  await new Promise((r) => setTimeout(r, 20))
  await t.write(bytes('dropped'))
  await t.close()
  await failed
  expect(w.states).toEqual(['opening', 'closed'])
})
it('with autoReconnect, connects again until it is closed', async () => {
  const t = make('127.0.0.1', port, { autoReconnect: true, reconnectEvery: 50 })
  const w = watch(t)
  await t.open()
  await until(() => sockets.length === 1)
  const p = port
  await stop()
  await until(() => w.states.length === 3)
  await t.write(bytes('lost')) // dropped, as TP
  await new Promise((r) => setTimeout(r, 150))
  await listen(p)
  await until(() => w.states.length === 4)
  await t.write(bytes('back'))
  await until(() => heard === 'back')
  expect(w.states).toEqual(['opening', 'open', 'opening', 'open'])
  await stop()
  await until(() => w.states.length === 5)
  await t.close()
  await listen(p)
  await new Promise((r) => setTimeout(r, 150))
  expect(sockets).toHaveLength(0)
  expect(w.states.at(-1)).toBe('closed')
})
it('with autoReconnect, does not try again when the first connection fails', async () => {
  const p = await freeTcpPort()
  const t = make('127.0.0.1', p, { autoReconnect: true, reconnectEvery: 20 })
  await expect(t.open()).rejects.toThrow('refused')
  const seen = sockets.length
  await new Promise((r) => setTimeout(r, 100))
  expect(sockets).toHaveLength(seen)
  expect(t.state).toEqual({ error: expect.any(String) })
})
