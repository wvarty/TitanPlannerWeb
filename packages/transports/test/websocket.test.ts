import { WebSocketServer, type WebSocket } from 'ws'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { WebSocketTransport } from '../src/index.ts'
import { bytes, freeTcpPort, text, until, watch } from './util.ts'

let server: WebSocketServer
let port: number
let sockets: { ws: WebSocket; url: string; auth: string | undefined; binary: string; texts: string[] }[]
let t: WebSocketTransport | undefined
beforeEach(async () => {
  sockets = []
  server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  server.on('connection', (ws, req) => {
    const s = { ws, url: req.url!, auth: req.headers.authorization, binary: '', texts: [] as string[] }
    sockets.push(s)
    ws.on('message', (d, binary) => (binary ? (s.binary += text(d as Buffer)) : s.texts.push(text(d as Buffer))))
  })
  await new Promise((r) => server.once('listening', r))
  port = (server.address() as { port: number }).port
})
afterEach(async () => {
  await t?.close()
  for (const s of server.clients) s.terminate()
  await new Promise((r) => server.close(r))
})

it('carries binary frames both ways', async () => {
  t = new WebSocketTransport(`ws://me:secret@127.0.0.1:${port}/mav`)
  const w = watch(t)
  await t.open()
  await t.write(bytes('\xfdhello'))
  await until(() => sockets[0]?.binary === '\xfdhello')
  sockets[0]!.ws.send(Buffer.from('there'))
  sockets[0]!.ws.send('text is not data')
  sockets[0]!.ws.send(Buffer.from('!'))
  await until(() => w.data() === 'there!')
  expect(sockets[0]!.texts).toEqual(['2probe'])
  expect(sockets[0]!.url).toBe('/mav')
  expect(sockets[0]!.auth).toBe(`Basic ${Buffer.from('me:secret').toString('base64')}`)
  expect([t.id, t.label]).toEqual([`ws:ws://127.0.0.1:${port}/mav`, `WS 127.0.0.1:${port}/mav`])
  await t.close()
  expect(w.states).toEqual(['opening', 'open', 'closed'])
})
it('speaks to a socket.io server as TP does', async () => {
  t = new WebSocketTransport(`ws://127.0.0.1:${port}/socket.io/?EIO=3&transport=websocket`)
  await t.open()
  const [s] = sockets
  s!.ws.send('0{"sid":"abc123","upgrades":[]}')
  s!.ws.send('3probe')
  await until(() => s!.texts.length === 3)
  expect(s!.texts).toEqual(['2probe', '40/MAVControl,', '5'])
  await t.write(bytes('M'))
  await until(() => s!.binary === '\x04M')
  s!.ws.terminate()
  await until(() => sockets.length === 2)
  expect(sockets[1]!.url).toBe('/socket.io/?EIO=3&transport=websocket&sid=abc123')
})
it('connects once more when it is cut off', async () => {
  t = new WebSocketTransport(`ws://127.0.0.1:${port}`)
  const w = watch(t)
  await t.open()
  await until(() => sockets.length === 1)
  sockets[0]!.ws.terminate()
  await until(() => w.states.length === 4)
  expect(w.states).toEqual(['opening', 'open', 'opening', 'open'])
  for (const s of server.clients) s.terminate()
  await new Promise((r) => server.close(r))
  await until(() => w.states.length === 6)
  expect(w.states[5]).toEqual({ error: expect.stringContaining('closed by the other end') })
})
it('does not when the server closes it', async () => {
  t = new WebSocketTransport(`ws://127.0.0.1:${port}`)
  const w = watch(t)
  await t.open()
  await until(() => sockets.length === 1)
  sockets[0]!.ws.close()
  await until(() => w.states.length === 3)
  expect(w.states[2]).toEqual({ error: `The connection to 127.0.0.1:${port} was closed by the other end.` })
})
it('says why it can\'t connect', async () => {
  await expect(new WebSocketTransport(`ws://127.0.0.1:${await freeTcpPort()}`).open()).rejects.toThrow('refused the connection')
  await expect(new WebSocketTransport('127.0.0.1').open()).rejects.toThrow("isn't a WebSocket address")
})
