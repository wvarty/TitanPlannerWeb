/** The terminal, the script prompt and the modules, each with a made-up other end. */
import { createServer, type Socket } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import type { HostContext } from '@tgcs/core/host/feature.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import { paramFromWire, paramToWire } from '@tgcs/core/params/param.ts'
import { BytePort } from '@tgcs/core/sik/port.ts'
import { openLink } from '../../core/test/link/fake.ts'
import { FakeRadio, ihex } from '../../core/test/sik/fake-radio.ts'
import { makeModules, modules, sik, terminal } from '../src/sik.ts'

const stops: (() => unknown)[] = []
afterEach(async () => {
  for (const s of stops.splice(0).reverse()) await s()
})
const call = (signal = new AbortController().signal, progress: (p: never) => void = () => undefined) => ({ signal, progress }) as never
async function serve(on: (s: Socket) => void) {
  const server = createServer(on)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  stops.push(() => server.close())
  return { kind: 'tcp', host: '127.0.0.1', port: (server.address() as { port: number }).port } as const
}
async function vehicle(compid = 1) {
  const o = await openLink()
  o.heartbeat(2, { compid })
  const v = o.vehicle()
  return { ...o, ctx: { at: () => [o.link, v] } as unknown as HostContext, v }
}

it('reads a radio through a port, and closes it after', async () => {
  const radio = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP')
  let closed = false
  const transport = await serve((s) => {
    radio.out = (b) => void s.write(b)
    s.on('data', (d) => radio.take(new Uint8Array(d)))
    s.on('close', () => { closed = true })
  })
  const h = sik({} as HostContext).handlers
  const r = await h['sik.load']({ way: { kind: 'port', transport } }, call())
  expect(r.local.settings.find((s) => s.name === 'NETID')?.value).toBe(25)
  await vi.waitFor(() => expect(closed).toBe(true))
  expect(() => h['sik.program']({ way: { kind: 'vehicle', vehicle: 'x' }, name: 'a', data: new Uint8Array(1) }, call())).toThrow("can't go through the vehicle")
}, 30_000)

it('tells the app while it writes firmware, and only then', async () => {
  const radio = new FakeRadio(0x4e, 'SiK 1.9 on HM-TRP'), said: unknown[] = [], at: (number | undefined)[] = []
  const transport = await serve((s) => {
    radio.out = (b) => void s.write(b)
    // a TCP address has no speed of its own to change
    s.on('data', (d) => {
      radio.portBaud = radio.mode === 'bootloader' ? 115200 : radio.baud
      radio.take(new Uint8Array(d))
    })
  })
  const h = sik({ emit: (...e: unknown[]) => { said.push(e) } } as unknown as HostContext).handlers
  const way = { kind: 'port', transport } as const
  const write = (text: string) => Promise.resolve(h['sik.program']({ way, name: 'a.ihx', data: new TextEncoder().encode(ihex(new TextEncoder().encode(text.padEnd(400, '.')))) }, call(undefined, (p: { percent: number }) => { if (p.percent >= 0) at.push(said.length) })))
  await h['sik.load']({ way }, call())
  expect(said).toEqual([])
  await write('HM-TRP')
  expect(said).toEqual([['firmwareBusy', true], ['firmwareBusy', false]])
  expect(new Set(at)).toEqual(new Set([1]))
  await expect(write('RFD900A')).rejects.toThrow("isn't firmware for this radio")
  expect(said).toHaveLength(4)
  expect(said.at(-1)).toEqual(['firmwareBusy', false])
}, 60_000)

it('is a terminal on a port, and says when it is lost', async () => {
  let client: Socket | undefined
  const transport = await serve((s) => {
    client = s
    s.on('data', (d) => void s.write(`${d.toString().replace('\r', '\r\n')}nsh> `))
  })
  const h = terminal({} as HostContext).handlers
  let text = ''
  const open = Promise.resolve(h['terminal.open']({ way: { kind: 'port', transport } }, call(undefined, (t: string) => { text += t })))
  await vi.waitFor(() => expect(text).toBe('\r\nnsh> '))
  await h['terminal.write']({ text: 'ver all\r' }, call())
  await vi.waitFor(() => expect(text).toContain('ver all\r\nnsh> '))
  client!.destroy()
  await expect(open).rejects.toThrow()
  await expect(h['terminal.write']({ text: 'x' }, call())).rejects.toThrow("isn't connected")
})
it("is the vehicle's shell over its link, and gives it back after", async () => {
  const o = await vehicle()
  const answer = (text: string) => o.say('SERIAL_CONTROL', { device: 10, flags: 1, timeout: 0, baudrate: 0, count: text.length, data: [...new TextEncoder().encode(text.padEnd(70, '\0'))] })
  o.t.onSend = (f) => {
    const d = f.data as { count: number; data: number[] }
    if (f.name === 'SERIAL_CONTROL' && d.count > 0) answer(String.fromCharCode(...d.data.slice(0, d.count)).replace('\r', '\r\nnsh> '))
  }
  const stop = new AbortController()
  let text = ''
  const h = terminal(o.ctx).handlers
  const open = Promise.resolve(h['terminal.open']({ way: { kind: 'shell', vehicle: 'x' } }, call(stop.signal, (t: string) => { text += t })))
  await vi.waitFor(() => expect(text).toBe('\r\nnsh> '))
  const long = 'a'.repeat(140)
  await h['terminal.write']({ text: long }, call())
  const sent = o.t.of('SERIAL_CONTROL').filter((d) => d.count > 1)
  // TP never asks for an answer to a text of just 70 or 140 letters: EXCLUSIVE, then RESPOND | EXCLUSIVE
  expect(sent.map((d) => [d.device, d.count, d.flags])).toEqual([[10, 70, 4], [10, 70, 6]])
  stop.abort()
  await expect(open).rejects.toThrow()
  expect(o.t.of('SERIAL_CONTROL').at(-1)).toMatchObject({ flags: 0, count: 0 })
})

it("talks to the scripting's prompt by its files, and says when the vehicle has none", async () => {
  const o = await vehicle()
  const files = new Map([['repl/in', ''], ['repl/out', '> ']])
  let result = 0, at = ''
  const told: number[] = []
  o.t.onSend = (f) => {
    const d = f.data as { command: number; param1: number }
    if (f.name !== 'COMMAND_INT') return
    expect(d.command).toBe(MAV_CMD.SCRIPTING)
    told.push(d.param1)
    o.say('COMMAND_ACK', { command: d.command, result })
  }
  const ftp = {
    listDirectory: async (dir: string) => (dir === '/' ? [{ name: 'repl', size: 0 }] : [...files].map(([n, t]) => ({ name: n.slice(5), size: t.length }))),
    openFileWO: async (p: string) => void (at = p), createFile: async (p: string) => void (at = p),
    writeFileAt: async (_n: string, offset: number, d: Uint8Array) => {
      files.set(at, files.get(at)!.slice(0, offset) + new TextDecoder().decode(d))
      files.set('repl/out', `${files.get('repl/out')}2\n> `)
    },
    terminateSession: async () => undefined, getFile: async (p: string) => new TextEncoder().encode(files.get(p)!),
  }
  const h = terminal({ ...o.ctx, ftp: () => ftp } as unknown as HostContext).handlers
  const stop = new AbortController()
  let text = ''
  const open = h['repl.open']({ vehicle: 'x' }, call(stop.signal, (t: string) => { text += t }))
  await vi.waitFor(() => expect(text).toBe('> '))
  await h['repl.write']({ text: '1+1\n' }, call())
  await h['repl.write']({ text: 'x=2\n' }, call())
  expect(files.get('repl/in')).toBe('1+1\nx=2\n')
  await vi.waitFor(() => expect(text).toBe('> 2\n> 2\n> '), 3000)
  stop.abort()
  expect(await open).toMatchObject({ outcome: 'accepted' })
  expect(told).toEqual([0, 1])
  result = 2 // MAV_RESULT_DENIED, as ArduPilot without it answers
  expect(await h['repl.open']({ vehicle: 'x' }, call())).toMatchObject({ outcome: 'rejected' })
})

it('sets up an ESP8266 by the parameters of its own component', async () => {
  const o = await vehicle()
  const UINT32 = 5, module = new Map<string, number>()
  for (const n of ['WIFI_SSID', 'WIFI_PASSWORD', 'WIFI_SSIDSTA', 'WIFI_PWDSTA']) for (const i of [1, 2, 3, 4]) module.set(n + i, 0)
  for (const n of ['UART_BAUDRATE', 'WIFI_CHANNEL', 'WIFI_IPSTA', 'WIFI_GATEWAYSTA', 'WIFI_SUBNET_STA', 'WIFI_MODE', 'WIFI_IPADDRESS', 'WIFI_UDP_HPORT', 'WIFI_UDP_CPORT', 'DEBUG_ENABLED']) module.set(n, 0)
  module.set('WIFI_SSID1', 0x75647241).set('WIFI_IPADDRESS', 0x0104a8c0).set('WIFI_UDP_HPORT', 14550)
  const commands: number[][] = []
  const tell = (name: string) => o.say('PARAM_VALUE', { param_id: name, param_value: paramToWire(module.get(name)!, UINT32, true), param_type: UINT32, param_count: module.size, param_index: 0 }, { compid: 240 })
  o.t.onSend = (f) => {
    const d = f.data as { target_component: number; param_id: string; param_value: number; command: number; param1: number; param2: number }
    if (d.target_component !== 240) return
    if (f.name === 'PARAM_REQUEST_LIST') [...module.keys()].forEach(tell)
    if (f.name === 'PARAM_SET') {
      module.set(d.param_id, paramFromWire(d.param_value, UINT32, true))
      tell(d.param_id)
    }
    if (f.name === 'COMMAND_LONG') {
      commands.push([d.command, d.param1, d.param2])
      o.say('COMMAND_ACK', { command: d.command, result: 0 }, { compid: 240 })
    }
  }
  const h = modules(o.ctx).handlers
  const now = await h['esp8266.read']({ vehicle: 'x' }, call())
  expect(now).toMatchObject({ ssid: 'Ardu', address: '192.168.4.1', hostPort: 14550, join: false })
  const settings = { ssid: 'Titan', password: 'long enough', channel: 6, baud: 921600, join: true, ip: '192.168.1.200', gateway: '192.168.1.1', subnet: '255.255.255.0' }
  await expect(h['esp8266.write']({ vehicle: 'x', settings: { ...settings, password: 'short' } }, call())).rejects.toThrow('8 to 16')
  expect(commands).toEqual([])
  await h['esp8266.write']({ vehicle: 'x', settings }, call())
  expect(commands).toEqual([[MAV_CMD.PREFLIGHT_STORAGE, 1, 0], [MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, 0, 1]])
  expect(await h['esp8266.read']({ vehicle: 'x' }, call())).toMatchObject(settings)
})

it('finds a Bluetooth module at its speed, and sets it up', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  stops.push(() => vi.useRealTimers())
  const tried: number[] = [], got: string[] = []
  const h = makeModules(async (spec, signal) => {
    const baud = (spec as { baud: number }).baud
    tried.push(baud)
    const port: BytePort = new BytePort({ label: '', baud, setBaud: async () => undefined, close: async () => undefined, write: (d) => {
      if (baud !== 9600) return
      const t = String.fromCharCode(...d)
      if (t !== '\r\n') got.push(t)
      port.received(new TextEncoder().encode('OK'))
    } }, signal)
    return port
  })({} as HostContext).handlers
  const done = h['bluetooth.program']({ path: 'COM7', name: 'Titan', baud: 57600, pin: '1234' }, call())
  let result: boolean | undefined
  void Promise.resolve(done).then((r) => { result = r })
  while (result === undefined) await vi.advanceTimersByTimeAsync(200)
  expect(result).toBe(true)
  expect(tried).toEqual([57600, 38400, 9600])
  expect(got.slice(1)).toEqual(['AT', 'AT+VERSION', 'AT+ROLE=0\r\n', 'AT+NAME=Titan\r\n', 'AT+NAMETitan', 'AT+BAUD=57600\r\n', 'AT+BAUD7', 'AT+PSWD=1234\r\n', 'AT+PIN1234', 'AT+RESET'])
})
