import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { linkMethods, LinkEvents } from '@tgcs/core/api/link.ts'
import type { ShareState } from '@tgcs/core/api/share.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { createClient, serve, type Client, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { portPair } from '@tgcs/core/rpc/pair.ts'
import { answerTo } from '@tgcs/core/share/access.ts'
import { deviceKey, readJoinLink, type JoinCode, type Note, type Role } from '@tgcs/core/share/session.ts'
import { linkMethods as methods } from '@tgcs/core/api/link.ts'
import { dial, LaptopPort, Refused, type OpenSocket, type Session } from '../../ui/src/connection/laptop-link.ts'
import { shareWith, reachable } from '../src/share.ts'
import { host, rest, until } from './host.ts'

type LinkClient = Client<typeof linkMethods, LinkEvents>
const open: OpenSocket = (url) => new WebSocket(url) as unknown as ReturnType<OpenSocket>
const SILENT = 600

/** A device as the interface has it, against the real server. */
class Device {
  readonly port = new LaptopPort(() => 'The laptop can’t be reached.')
  readonly link: LinkClient = createClient(this.port)
  role: Role = 'view'
  controller: string | undefined
  gone = false
  dashboard: string | undefined
  readonly id: string
  session: Session | undefined
  constructor(id: string) { this.id = id.padEnd(16, '0') }
  async join(to: Parameters<typeof dial>[0], want: Role = 'view', socket = open) {
    this.gone = false
    this.session = await dial(to, { id: this.id, name: this.id.replace(/0+$/, '') }, want, {
      note: (n: Note) => {
        if ('r' in n) this.port.take(n.r)
        else if ('role' in n) [this.role, this.controller] = [n.role, n.controller]
        else if ('dashboard' in n) this.dashboard = n.dashboard
      },
      gone: () => {
        this.gone = true
        this.port.session = undefined
      },
    }, socket, SILENT)
    this.port.session = this.session
    return this.session.laptop
  }
}

describe('a phone joined to a laptop', () => {
  let file = '', sent: unknown[] = [], h: ReturnType<typeof host>, sharing: ReturnType<typeof shareWith>, f: ReturnType<ReturnType<typeof shareWith>['feature']>, servers: Set<Server<LinkEvents>>, answer: () => Promise<unknown>
  const devices: Device[] = []
  const device = (id: string) => { const d = new Device(id); devices.push(d); return d }
  const code = async (): Promise<JoinCode> => ({ ...readJoinLink((await f.handlers['share.state']({}, rest) as ShareState).link!)!, hosts: ['127.0.0.1'] })
  /** the laptop's link host, which records what gets to it */
  const attach = (port: Port) => {
    const say = (m: string) => async (p: unknown) => {
      sent.push([m, p])
      return m === 'vehicle.arm' ? answer() : m === 'vehicle.state' ? { big: 12345678901234567890n, nan: NaN, none: undefined, bytes: Uint8Array.of(0, 255), at: new Date(5) } : []
    }
    const s = serve<typeof linkMethods, LinkEvents>(port, methods, Object.fromEntries(Object.keys(methods).map((m) => [m, say(m)])) as never)
    servers.add(s)
    return () => {
      servers.delete(s)
      s.close()
    }
  }
  beforeEach(async () => {
    file = join(await mkdtemp(join(tmpdir(), 'share-')), 'joined-devices.json')
    sent = []
    servers = new Set()
    answer = async () => ({ ok: true })
    h = host()
    sharing = shareWith({ attach, file, port: 0, silent: SILENT })
    f = sharing.feature(h.ctx)
  })
  afterEach(async () => {
    for (const d of devices.splice(0)) d.session?.close()
    await f.stop!()
  })
  const start = () => f.handlers['share.start']({ name: 'Field laptop' }, rest)
  const arm = (l: LinkClient) => l.call('vehicle.arm', { vehicle: 'a/1/1', arm: true, force: false })
  const none = () => sent.filter(([m]) => m !== 'vehicle.state' && m !== 'vehicle.list')

  it('listens to nobody until it is turned on, and not after it is turned off', async () => {
    expect(await f.handlers['share.state']({}, rest)).toEqual({ on: false, devices: [] })
    await start()
    const c = await code()
    await f.handlers['share.stop']({}, rest)
    await expect(device('late').join(c)).rejects.toThrow()
  })
  it('joins by the code once, and by its own key after that', async () => {
    await start()
    const c = await code(), a = device('pixel')
    const kept = await a.join(c)
    expect(kept.name).toBe('Field laptop')
    await expect(device('other').join(c)).rejects.toBeInstanceOf(Refused)
    a.session!.close()
    await a.join(kept)
    // another device's id with a key that is not its own
    await expect(device('pixel').join({ ...kept, key: deviceKey(c.token, 'somebody') })).rejects.toBeInstanceOf(Refused)
    // for its owner alone, where a file has such rights: Windows has none of them to read back, and keeps the folder to its user
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o077).toBe(0)
    expect(await readFile(file, 'utf8')).not.toContain(Buffer.from(c.token).toString('hex'))
  })
  it('has to read a new code when it was removed', async () => {
    await start()
    const a = device('pixel'), kept = await a.join(await code())
    await f.handlers['share.remove']({ device: a.id }, rest)
    await until(() => a.gone)
    await expect(a.join(kept)).rejects.toBeInstanceOf(Refused)
  })
  it('passes every kind of value and the events, but not those that are the laptop’s own', async () => {
    await start()
    const a = device('pixel')
    await a.join(await code())
    expect(await a.link.call('vehicle.state', { vehicle: 'a/1/1' })).toEqual({ big: 12345678901234567890n, nan: NaN, none: undefined, bytes: Uint8Array.of(0, 255), at: new Date(5) })
    const got: unknown[] = []
    a.link.on('state', (d) => got.push(d))
    a.link.on('share', (d) => got.push(d))
    for (const s of servers) {
      s.emit('share', { on: true, devices: [], link: 'secret' })
      s.emit('state', { key: 'a/1/1', changed: { alt: Infinity } })
    }
    await until(() => got.length > 0)
    expect(got).toEqual([{ key: 'a/1/1', changed: { alt: Infinity } }])
  })
  it('shows the laptop’s dashboard, and each change to it, and can’t set it', async () => {
    await f.handlers['share.dashboard']({ tiles: '[1]' }, rest)
    await start()
    const a = device('pixel')
    await a.join(await code())
    await until(() => a.dashboard === '[1]')
    await f.handlers['share.dashboard']({ tiles: '[2]' }, rest)
    await until(() => a.dashboard === '[2]')
    await a.link.call('share.dashboard', { tiles: '[3]' })
    expect(sent.filter(([m]) => m === 'share.dashboard')).toEqual([])
  })
  it('sends nothing to the aircraft without control, whatever it asks', async () => {
    await start()
    const a = device('pixel')
    await a.join(await code(), 'control')
    expect(a.role).toBe('view')
    await expect(arm(a.link)).rejects.toThrow('The laptop has control')
    await expect(a.link.call('vehicle.setMode', { vehicle: 'a/1/1', mode: 'RTL' })).rejects.toThrow()
    expect(none()).toEqual([])
    // it asked with the code; only the laptop's person gives it
    expect(h.last<ShareState>('share').devices[0]).toMatchObject({ asks: true, role: 'view' })
    await f.handlers['share.handOver']({ device: a.id }, rest)
    await until(() => a.role === 'control')
    expect(await arm(a.link)).toEqual({ ok: true })
  })
  it('has one in control: the laptop’s own windows wait, and it takes back at once', async () => {
    await start()
    const a = device('pixel'), b = device('tablet')
    await a.join(await code())
    await b.join(await code())
    const [mine, theirs] = portPair()
    attach(sharing.local(theirs))
    const laptop: LinkClient = createClient(mine)
    await arm(laptop)
    await f.handlers['share.handOver']({ device: a.id }, rest)
    await expect(arm(laptop)).rejects.toThrow('pixel has control')
    await f.handlers['share.handOver']({ device: b.id }, rest)
    await until(() => a.role === 'view' && b.role === 'control')
    expect(a.controller).toBe('tablet')
    await expect(arm(a.link)).rejects.toThrow('tablet has control')
    await f.handlers['share.takeBack']({}, rest)
    await until(() => b.role === 'view')
    await expect(arm(b.link)).rejects.toThrow()
    await arm(laptop)
  })
  it('is not handed over while something of the laptop’s flies it', async () => {
    await start()
    const a = device('pixel')
    await a.join(await code())
    const [mine, theirs] = portPair(), done = Promise.withResolvers<unknown>()
    const close = sharing.local(theirs)
    serve(close, methods, { 'compassmot.run': () => done.promise } as never)
    const laptop: LinkClient = createClient(mine)
    const running = laptop.call('compassmot.run', { vehicle: 'a/1/1' })
    running.catch(() => undefined)
    await new Promise((r) => setTimeout(r, 20))
    await expect(async () => f.handlers['share.handOver']({ device: a.id }, rest)).rejects.toThrow('Stop the CompassMot test first')
    done.resolve({ ok: true, text: '' })
    await running.catch(() => undefined)
    await f.handlers['share.handOver']({ device: a.id }, rest)
    await until(() => a.role === 'control')
  })
  it('gives control back to the laptop when it goes silent, and sends nothing to the aircraft', async () => {
    await start()
    const a = device('pixel')
    let raw: WebSocket | undefined
    await a.join(await code(), 'control', (u) => (raw = new WebSocket(u)) as unknown as ReturnType<OpenSocket>)
    await f.handlers['share.handOver']({ device: a.id }, rest)
    await until(() => a.role === 'control')
    // the connection stays, and nothing comes through it
    raw!.send = () => undefined
    await until(() => h.last<ShareState>('share').controller === undefined, 3000)
    expect(none()).toEqual([])
    await until(() => a.gone, 3000)
  })
  it('fails what was asked when the laptop goes, and never sends it later', async () => {
    await start()
    const a = device('pixel'), kept = await a.join(await code())
    await f.handlers['share.handOver']({ device: a.id }, rest)
    await until(() => a.role === 'control')
    answer = () => new Promise(() => undefined)
    const pending = arm(a.link)
    pending.catch(() => undefined)
    await until(() => none().length === 1)
    a.port.session = undefined
    await expect(pending).rejects.toThrow('can’t be reached')
    await expect(arm(a.link)).rejects.toThrow('can’t be reached')
    a.session!.close()
    await a.join(kept)
    expect(a.role).toBe('view')
    await new Promise((r) => setTimeout(r, 100))
    expect(none()).toHaveLength(1)
  })
  it('ends a connection whose messages were changed or said twice', async () => {
    await start()
    const a = device('pixel')
    let raw: WebSocket | undefined
    const said: string[] = []
    await a.join(await code(), 'view', (u) => {
      raw = new WebSocket(u)
      const send = raw.send.bind(raw)
      raw.send = ((d: string) => { said.push(d); send(d) }) as typeof raw.send
      return raw as unknown as ReturnType<OpenSocket>
    })
    await a.link.call('vehicle.list', {})
    raw!.send(said.at(-1)!)
    await until(() => a.gone)
    expect(sent).toHaveLength(1)
  })
})

describe('what a device may ask', () => {
  it('is only what is listed: files, firmware, settings, scripts, programs and links are refused with control too', () => {
    for (const m of Object.keys(methods).filter((m) => /^(ftp|scripts|signing|share|link\.(connect|disconnect)|radio|sik|terminal|repl|bluetooth|esp8266|cubeid|dronecan|mirror|output\.(start|set|stop)|web\.(state|image)|swarm|tracker|playback|dataflash|passthrough|motor|joystick)/.test(m))) {
      expect(answerTo('control', '', m, {}), m).not.toHaveProperty('pass')
    }
    expect(answerTo('control', '', 'constructor', {})).toHaveProperty('refuse')
    expect(answerTo('control', '', 'files.write', {})).toHaveProperty('refuse')
  })
  it('stops a command that would put the autopilot in its bootloader', () => {
    const c = (command: number, params: number[] = []) => answerTo('control', '', 'vehicle.command', { vehicle: 'a', command, params })
    expect(c(MAV_CMD.FLASH_BOOTLOADER)).toHaveProperty('refuse')
    expect(c(MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [3])).toHaveProperty('refuse')
    expect(answerTo('control', '', 'vehicle.reboot', { bootloader: true })).toHaveProperty('refuse')
    expect(c(MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, [1])).toEqual({ pass: true })
  })
})

it('a browser’s link names a network that the phone can be on, not one of a virtual machine or a VPN', () => {
  const at = (address: string, mac: string, more = {}) => ({ address, mac, family: 'IPv4' as const, internal: false, ...more })
  expect(reachable([
    at('192.168.56.1', '0a:00:27:00:00:0b'), at('172.20.0.1', '00:15:5d:12:34:56'), at('10.8.0.2', '00:00:00:00:00:00'), at('169.254.3.4', '3c:22:fb:00:00:01'),
    at('127.0.0.1', '00:00:00:00:00:00', { internal: true }), at('192.168.4.84', '3c:22:fb:00:00:02'),
  ])).toEqual(['192.168.4.84', '192.168.56.1', '172.20.0.1', '10.8.0.2'])
  expect(reachable([at('192.168.56.1', '0a:00:27:00:00:0b')])).toEqual(['192.168.56.1'])
})
