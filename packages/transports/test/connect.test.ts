/** Connections that make themselves, through the real LinkHost: USBAutoConnect.cs, AutoConnect.cs, CommsSerialScan.cs, ZeroConf.cs. */
import { createSocket } from 'node:dgram'
import { connect as tcpConnect, createServer, type Socket } from 'node:net'
import { Bonjour } from 'bonjour-service'
import { afterEach, describe, expect, it } from 'vitest'
import { linkMethods, type LinkEvents, type SerialPortInfo } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { autoDefaults, findFlightController, isFlightController, parseAutoList, type AutoEntry } from '@tgcs/core/link/auto-list.ts'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { connectFeature, createTransport, serialGate, type ConnectFeatureOptions } from '../src/index.ts'
import { BaseTransport } from '../src/base.ts'
import { scanSerialPorts } from '../src/scan.ts'
import { asNetworkService, Discovery } from '../src/zeroconf.ts'
import { bytes, freeTcpPort, freeUdpPort, until } from './util.ts'

const heartbeat = () => encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1 })
const portOf = (p: MessagePort): Port => ({
  postMessage: (m) => p.postMessage(m),
  onMessage(cb) {
    const on = (e: MessageEvent) => cb(e.data)
    p.addEventListener('message', on)
    p.start()
    return () => p.removeEventListener('message', on)
  },
})
const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const f of cleanup.splice(0).reverse()) await f()
})

const board: SerialPortInfo = { path: 'COM7', description: 'CubeOrange+ (COM7)', vendorId: '2DAE', productId: '1058' }
const radio: SerialPortInfo = { path: 'COM3', description: 'SiK radio (COM3)', vendorId: '0403', productId: '6015' }
/** A host on a computer with these serial ports, and what it tells its windows. */
function start(o: ConnectFeatureOptions = {}) {
  const ports: SerialPortInfo[] = []
  const said: { [K in keyof LinkEvents]?: LinkEvents[K][] } = {}
  const host = new LinkHost({ createTransport, listSerialPorts: async () => [...ports], createLog: () => undefined, readFile: async () => new Uint8Array() }, { connect: connectFeature({ every: 5, settle: 40, afterReboot: 400, again: 30, learn: 120, silent: 400, ...o }) })
  const { port1, port2 } = new MessageChannel()
  host.attach(portOf(port1))
  const client = createClient<typeof linkMethods, LinkEvents>(portOf(port2))
  for (const e of ['usbWaiting', 'connectFound', 'radioWrite', 'radioClose'] as const) client.on(e, (d) => void ((said[e] ??= []) as unknown[]).push(d))
  cleanup.push(() => port1.close(), () => client.close(), () => host.stop())
  return { ports, said, client }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const entry = (e: Partial<AutoEntry>): AutoEntry => ({ Label: 'test', Enabled: true, Port: 14550, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '', ...e })
/** Says it is there ten times a second, to whoever connects. */
async function tcpVehicle(): Promise<{ port: number; sockets: Set<Socket> }> {
  const sockets = new Set<Socket>()
  const server = createServer((s) => {
    sockets.add(s)
    s.on('error', () => {}).on('close', () => sockets.delete(s))
  })
  const timer = setInterval(() => sockets.forEach((s) => s.write(heartbeat())), 100)
  const port = await freeTcpPort()
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  cleanup.push(() => {
    clearInterval(timer)
    sockets.forEach((s) => s.destroy())
    server.close()
  })
  return { port, sockets }
}

describe('the AutoConnect list', () => {
  it('starts as TP\'s', () => {
    expect(autoDefaults.map((e) => [e.Label, e.Enabled, e.Port, e.Protocol, e.Format, e.Direction])).toEqual([
      ['Mavlink default port', true, 14550, 'Udp', 'MAVLink', 'Inbound'],
      ['Mavlink alt port', true, 14551, 'Udp', 'MAVLink', 'Inbound'],
      ['Mavlink sitl port', false, 5760, 'Tcp', 'MAVLink', 'Outbound'],
      ['Video udp 5000 h264', true, 5000, 'Udp', 'Video', 'Inbound'],
      ['Video udp 5100 h264', true, 5100, 'Udp', 'Video', 'Inbound'],
      ['Video udp 5600 h264', true, 5600, 'Udp', 'Video', 'Inbound'],
      ['Video udp 5601 h265', true, 5601, 'Udp', 'Video', 'Inbound'],
      ['SkyViper', false, 554, 'Tcp', 'Video', 'Outbound'],
      ['HereLink Wifi', false, 8554, 'Tcp', 'Video', 'Outbound'],
      ['HereLink GCS', false, 8554, 'Tcp', 'Video', 'Outbound'],
      ['Serial', false, 57600, 'Serial', 'MAVLink', 'Outbound'],
    ])
  })
  it('is read as TP writes it, and goes back to the defaults when it is spoiled', () => {
    const own = entry({ Label: 'mine', Port: 14600 })
    expect(parseAutoList(JSON.stringify([own]))).toEqual([own])
    expect(parseAutoList('[{"Label":"n","Enabled":true,"Port":1,"Protocol":0,"Format":1,"Direction":1,"ConfigString":"x"}]')).toEqual([entry({ Label: 'n', Port: 1, Protocol: 'Tcp', Format: 'Video', Direction: 'Outbound', ConfigString: 'x' })])
    expect(parseAutoList('[]')).toEqual([])
    for (const bad of ['', '{', '"text"']) expect(parseAutoList(bad)).toEqual(autoDefaults)
    expect(parseAutoList('[null,{"Label":"half"}]')).toEqual([])
  })
  it('connects to a vehicle that sends to a listened port, once, and gives the port up to the link', async () => {
    const port = await freeUdpPort()
    const { client, said } = start()
    await client.call('connect.configure', { list: [entry({ Port: port })] })
    await wait(50)
    const vehicle = createSocket('udp4')
    const timer = setInterval(() => vehicle.send(heartbeat(), port, '127.0.0.1', () => {}), 50)
    cleanup.push(() => clearInterval(timer), () => vehicle.close())
    await until(() => said.connectFound !== undefined)
    expect(said.connectFound![0]).toEqual({ transport: { kind: 'udp', port }, label: `UDP ${port}`, description: 'test', by: 'list' })
    const v = await client.call('link.connect', { transport: said.connectFound![0]!.transport, getParams: false, readOnly: false })
    await client.call('link.disconnect', { linkId: v.linkId })
    await wait(200)
    expect(said.connectFound).toHaveLength(1) // a link that was closed by hand stays closed
  })
  // TP's port is listened on once: after its link is closed nothing connects there by itself until TP is started again
  it('listens again once its link is closed: for another sender, and for the same one after it was silent', async () => {
    const port = await freeUdpPort()
    const { client, said } = start()
    await client.call('connect.configure', { list: [entry({ Port: port })] })
    await wait(50)
    const sender = () => {
      const s = createSocket('udp4')
      let on = true
      const timer = setInterval(() => on && s.send(heartbeat(), port, '127.0.0.1', () => {}), 40)
      cleanup.push(() => clearInterval(timer), () => s.close())
      return { stop: () => clearInterval(timer), pause: (off: boolean) => void (on = !off) }
    }
    const found = () => said.connectFound?.length ?? 0
    const openAndClose = async () => {
      const v = await client.call('link.connect', { transport: { kind: 'udp', port }, getParams: false, readOnly: false })
      await client.call('link.disconnect', { linkId: v.linkId })
    }
    const first = sender()
    await until(() => found() === 1)
    await openAndClose()
    // it goes on sending
    await wait(350)
    expect(found()).toBe(1)
    // a simulator that is stopped and started sends from another port
    first.stop()
    const second = sender()
    await until(() => found() === 2)
    expect(said.connectFound![1]!.transport).toEqual({ kind: 'udp', port })
    await openAndClose()
    await wait(350)
    expect(found()).toBe(2)
    // a radio that is switched off and on sends from the same one
    second.pause(true)
    await wait(600)
    second.pause(false)
    await until(() => found() === 3)
  })
  it('ignores what is not MAVLink, and lets a link opened by hand have the port', async () => {
    const port = await freeUdpPort()
    const { client, said } = start()
    await client.call('connect.configure', { list: [entry({ Port: port })] })
    await wait(50)
    const s = createSocket('udp4')
    cleanup.push(() => s.close())
    s.send('hello', port, '127.0.0.1')
    await wait(50)
    expect(said.connectFound).toBeUndefined()
    const timer = setInterval(() => s.send(heartbeat(), port, '127.0.0.1', () => {}), 50)
    cleanup.push(() => clearInterval(timer))
    // by hand, at the same moment as the list would
    const v = await client.call('link.connect', { transport: { kind: 'udp', port }, getParams: false, readOnly: false })
    expect(v.sysid).toBe(1)
  })
  it('connects to a TCP server only if it speaks MAVLink, and leaves no connection open', async () => {
    const { port, sockets } = await tcpVehicle()
    const { client, said } = start()
    const silent = createServer()
    const silentPort = await freeTcpPort()
    await new Promise<void>((done) => silent.listen(silentPort, '127.0.0.1', done))
    cleanup.push(() => silent.close())
    await client.call('connect.configure', { list: [entry({ Protocol: 'Tcp', Direction: 'Outbound', Port: port, ConfigString: '127.0.0.1' }), entry({ Protocol: 'Tcp', Direction: 'Outbound', Port: silentPort, ConfigString: '127.0.0.1' })] })
    await until(() => said.connectFound !== undefined)
    expect(said.connectFound).toEqual([{ transport: { kind: 'tcp', host: '127.0.0.1', port }, label: `TCP 127.0.0.1:${port}`, description: 'test', by: 'list' }])
    await until(() => sockets.size === 0)
  })
  it('does nothing that is switched off, nothing for video, and nothing at all when told to be quiet', async () => {
    const port = await freeUdpPort()
    const free = () => new Promise<boolean>((done) => {
      const s = createSocket('udp4').once('error', () => done(false)).bind(port, () => s.close(() => done(true)))
    })
    const a = start()
    await a.client.call('connect.configure', { list: [entry({ Port: port, Enabled: false }), entry({ Port: port, Format: 'Video' })] })
    await wait(30)
    expect(await free()).toBe(true)
    const b = start({ quiet: true })
    b.ports.push(board)
    await b.client.call('connect.configure', { list: [entry({ Port: port })], usb: true, discover: true })
    await wait(50)
    expect(await free()).toBe(true)
    expect(b.said).toEqual({})
  })
  it('waits for a vehicle that connects to this computer', async () => {
    const port = await freeTcpPort()
    const { client } = start()
    const connecting = client.call('link.connect', { transport: { kind: 'tcplisten', port }, getParams: false, readOnly: false })
    await wait(50)
    const s = tcpConnect(port, '127.0.0.1')
    const timer = setInterval(() => s.write(heartbeat()), 50)
    cleanup.push(() => clearInterval(timer), () => s.destroy())
    expect((await connecting).sysid).toBe(1)
  })
})

describe('flight controllers on USB', () => {
  it('are known by their vendor', () => {
    expect(isFlightController(board)).toBe(true)
    expect(isFlightController({ vendorId: '0483', productId: '5740' })).toBe(true)
    expect(isFlightController({ vendorId: '0483', productId: 'df11' })).toBe(false) // an STM32 in its bootloader
    expect(isFlightController(radio)).toBe(false)
  })
  it('are talked to on their first port, or the one that says MAVLink', () => {
    const second = { ...board, path: 'COM8', interface: 2 }
    expect(findFlightController([radio, second, { ...board, interface: 0 }])?.path).toBe('COM7')
    expect(findFlightController([second, { ...board, description: 'Cube Mavlink (COM7)' }])?.path).toBe('COM7')
    expect(findFlightController([second, board])?.path).toBe('COM8')
    expect(findFlightController([radio])).toBeUndefined()
  })
  it('that are there already are connected to at once', async () => {
    const { ports, client, said } = start()
    ports.push(radio, board)
    await client.call('connect.configure', { usb: true })
    await until(() => said.connectFound !== undefined)
    expect(said.connectFound).toEqual([{ transport: { kind: 'serial', path: 'COM7', baud: 115200 }, label: 'COM7', description: 'CubeOrange+ (COM7)', by: 'usb' }])
    expect(said.usbWaiting).toBeUndefined()
  })
  it('that are plugged in are given time to start, and not connected to if they have gone', async () => {
    const { ports, client, said } = start()
    await client.call('connect.configure', { usb: true })
    await wait(20)
    ports.push(board)
    await until(() => said.usbWaiting !== undefined)
    expect(said.connectFound).toBeUndefined()
    await until(() => said.connectFound !== undefined)
    ports.length = 0
    await wait(30)
    expect(said.connectFound).toHaveLength(1)
    ports.push(board)
    await until(() => said.usbWaiting!.length === 2)
    ports.length = 0
    await wait(100)
    expect(said.connectFound).toHaveLength(1)
  })
  it('are left alone while firmware is being installed, when it is off, and when something is connected', async () => {
    const { ports, client, said } = start()
    await client.call('connect.configure', { usb: true, blocked: true })
    await wait(20)
    ports.push(board)
    await wait(80)
    expect(said).toEqual({})
    // the board that came meanwhile is not a new one
    await client.call('connect.configure', { blocked: false })
    await wait(80)
    expect(said).toEqual({})
    await client.call('connect.configure', { usb: false })
    ports.length = 0
    await wait(20)
    ports.push(board)
    await wait(80)
    expect(said).toEqual({})
    ports.length = 0
    const { port } = await tcpVehicle()
    await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port }, getParams: false, readOnly: false })
    await client.call('connect.configure', { usb: true })
    await wait(20)
    ports.push(board)
    await wait(80)
    expect(said).toEqual({})
  })
  it('and every other serial port stay closed while a board or radio is written to, by hand too', async () => {
    const { ports, client, said } = start({ every: 5, settle: 20 })
    cleanup.push(() => serialGate.set('test', false))
    await client.call('connect.configure', { usb: true })
    await wait(20)
    // it has just been plugged in as the writing begins
    ports.push(board)
    await until(() => said.usbWaiting !== undefined)
    serialGate.set('test', true)
    await client.call('connect.configure', { list: [entry({ Protocol: 'Serial', Direction: 'Outbound', Port: 57600 })] })
    await wait(80)
    expect(said.connectFound).toBeUndefined()
    const busy = 'A board or radio is being flashed'
    await expect(client.call('connect.scan', {})).rejects.toThrow(busy)
    await expect(client.call('link.connect', { transport: { kind: 'serial', path: '/dev/tgcs-none', baud: 57600 }, getParams: false, readOnly: false })).rejects.toThrow(busy)
    serialGate.set('other', true)
    serialGate.set('test', false)
    expect(serialGate.closed).toBe(true)
    serialGate.set('other', false)
    await expect(client.call('link.connect', { transport: { kind: 'serial', path: '/dev/tgcs-none', baud: 57600 }, getParams: false, readOnly: false })).rejects.not.toThrow(busy)
  })
  it('that were told to restart are given longer', async () => {
    const { ports, client, said } = start()
    await client.call('connect.configure', { usb: true })
    const { port } = await tcpVehicle()
    const v = await client.call('link.connect', { transport: { kind: 'tcp', host: '127.0.0.1', port }, getParams: false, readOnly: false })
    void client.call('vehicle.reboot', { vehicle: v.key, bootloader: false }).catch(() => {})
    await wait(50)
    await client.call('link.disconnect', { linkId: v.linkId })
    ports.push(board)
    await until(() => said.usbWaiting !== undefined)
    const at = performance.now()
    await until(() => said.connectFound !== undefined)
    expect(performance.now() - at).toBeGreaterThan(380)
  })
})

/** A port on which something speaks at one speed only. */
class Speaks extends BaseTransport {
  static open = 0
  readonly kind = 'test'
  readonly id: string
  readonly label: string
  readonly #says: Uint8Array | undefined
  #timer: NodeJS.Timeout | undefined
  constructor(path: string, says: Uint8Array | undefined) {
    super()
    this.id = this.label = path
    this.#says = says
  }
  protected async start(): Promise<void> {
    Speaks.open++
    this.#timer = setInterval(() => this.#says && this.received(this.#says), 5)
  }
  protected async stop(): Promise<void> {
    Speaks.open--
    clearInterval(this.#timer)
  }
  protected send(): void {
    throw new Error('A scan sends nothing')
  }
}
describe('AUTO', () => {
  const ports = ['COM1', 'COM2', 'COM3'].map((path): SerialPortInfo => ({ path, description: '' }))
  it('finds the port and the speed at which MAVLink is spoken, and closes every port', async () => {
    const tried: string[] = []
    const found = await scanSerialPorts(ports, new AbortController().signal, () => {}, {
      listen: 30,
      create: (path, baud) => {
        tried.push(`${path} ${baud}`)
        return new Speaks(path, path === 'COM2' && baud === 57600 ? heartbeat() : path === 'COM3' ? bytes('NMEA\r\n') : undefined)
      },
    })
    expect(found).toEqual({ path: 'COM2', baud: 57600 })
    expect(tried.slice(0, 3)).toEqual(['COM1 115200', 'COM2 115200', 'COM3 115200'])
    expect(Speaks.open).toBe(0)
  })
  it('ends when nothing is found, and at once when it is canceled', async () => {
    const create = (path: string) => new Speaks(path, undefined)
    expect(await scanSerialPorts(ports, new AbortController().signal, () => {}, { listen: 5, create })).toBeUndefined()
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 20)
    const at = performance.now()
    await expect(scanSerialPorts(ports, stop.signal, () => {}, { listen: 5000, create })).rejects.toThrow()
    expect(performance.now() - at).toBeLessThan(1000)
    expect(Speaks.open).toBe(0)
  })
  it('says so when there is no vehicle', async () => {
    const { client } = start()
    await expect(client.call('connect.scan', {})).rejects.toThrow('Timeout waiting for autoscan/no mavlink device connected')
  })
})

describe('a radio a window has open', () => {
  it('carries a link, and the link ends when it is lost', async () => {
    const { client, said } = start()
    await expect(client.call('link.connect', { transport: { kind: 'ble', id: 'x', label: 'BLE' }, getParams: false, readOnly: false })).rejects.toThrow('BLE is not connected.')
    await client.call('radio.open', { id: 'x', label: 'BLE' })
    const timer = setInterval(() => void client.call('radio.data', { id: 'x', data: heartbeat() }), 50)
    cleanup.push(() => clearInterval(timer))
    const v = await client.call('link.connect', { transport: { kind: 'ble', id: 'x', label: 'BLE' }, getParams: false, readOnly: false })
    await until(() => said.radioWrite !== undefined)
    expect([0xfd, 0xfe]).toContain(said.radioWrite![0]!.data[0])
    await client.call('radio.closed', { id: 'x', error: 'out of range' })
    const [l] = await client.call('link.list', {})
    expect([l!.id, l!.state, l!.error]).toEqual([v.linkId, 'closed', 'out of range'])
    expect(said.radioClose).toBeUndefined()
  })
  it('is let go with its link', async () => {
    const { client, said } = start()
    await client.call('radio.open', { id: 'y', label: 'BLE' })
    const timer = setInterval(() => void client.call('radio.data', { id: 'y', data: heartbeat() }), 50)
    cleanup.push(() => clearInterval(timer))
    const v = await client.call('link.connect', { transport: { kind: 'winusb', id: 'y', label: 'USB' }, getParams: false, readOnly: false })
    await client.call('link.disconnect', { linkId: v.linkId })
    await until(() => said.radioClose !== undefined)
    expect(said.radioClose).toEqual([{ id: 'y' }])
  })
})

describe('what announces itself on the network', () => {
  const s = { name: 'Skynode', host: 'skynode.local', port: 14550, addresses: ['fe80::1', '192.168.1.20'], txt: {} }
  it('is connected to at the address it answered from', () => {
    expect(asNetworkService('mavlink', { ...s, referer: { address: '192.168.1.9', family: 'IPv4', port: 5353, size: 1 } })).toEqual({ kind: 'mavlink', id: 'mavlink:192.168.1.9:14550', name: 'Skynode', host: '192.168.1.9', port: 14550 })
    expect(asNetworkService('mavlink', s)?.host).toBe('192.168.1.20')
    expect(asNetworkService('rtsp', { ...s, port: 8554, txt: { path: '/main' } })).toMatchObject({ kind: 'rtsp', path: '/main' })
    expect(asNetworkService('mavlink', { ...s, addresses: ['fe80::1'] })).toBeUndefined()
  })
  it('is found, once', async () => {
    // only on this computer's own loopback network
    const there = new Bonjour({ interface: '127.0.0.1', bind: '0.0.0.0' } as object)
    there.publish({ name: 'tgcs-test', type: 'mavlink', protocol: 'udp', port: 14999, probe: false })
    const found: string[] = []
    const looking = new Discovery((n) => n.port === 14999 && found.push(n.name))
    cleanup.push(() => looking.stop(), () => new Promise<void>((done) => there.unpublishAll(() => there.destroy(() => done()))))
    await until(() => found.length > 0, 8000)
    await wait(300)
    expect(new Set(found)).toEqual(new Set(['tgcs-test']))
  }, 10_000)
})
