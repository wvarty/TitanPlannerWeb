/** Where the outputs go: the links' transports, a TCP server for several, and multicast. */
import { createSocket, type Socket as UdpSocket } from 'node:dgram'
import { createServer, type Server, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import type { Endpoint, Tone } from '@tgcs/core/api/outputs.ts'
import type { Transport, TransportState } from '@tgcs/core/link/transport.ts'
import { BaseTransport, netError } from '@tgcs/transports/base.ts'
import { RadioTransport, SerialTransport, TcpTransport, UdpClientTransport, UdpTransport } from '@tgcs/transports/index.ts'

/** A TCP server: everyone who connects gets all of it. It is open while there is somebody. */
export class TcpHost extends BaseTransport {
  readonly kind = 'tcp'
  readonly id: string
  readonly label: string
  readonly clients = new Set<Socket>()
  readonly #port: number
  readonly #local: boolean
  #server: Server | undefined
  onClient?: (address: string) => void

  constructor(port: number, local = false) {
    super()
    this.#port = port
    this.#local = local
    this.id = `tcphost:${port}`
    this.label = `TCP port ${port}`
  }
  protected start(signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = (this.#server = createServer({ noDelay: true }, (s) => {
        this.clients.add(s)
        s.on('data', (d) => this.received(d))
        s.on('error', () => {})
        s.on('close', () => {
          if (this.clients.delete(s) && this.clients.size === 0) this.reconnecting()
        })
        this.onClient?.(`${s.remoteAddress?.replace(/^::ffff:/, '')}:${s.remotePort}`)
        resolve()
        this.connected()
      }))
      server.on('error', (e: NodeJS.ErrnoException) => reject(new Error(e.code === 'EADDRINUSE' ? `port ${this.#port} is in use by another program` : netError(e, this.label).message)))
      signal.addEventListener('abort', () => reject(new Error('Canceled')), { once: true })
      server.listen(this.#port, this.#local ? '127.0.0.1' : undefined)
    })
  }
  protected async stop(): Promise<void> {
    const all = [...this.clients]
    this.clients.clear()
    const server = this.#server
    this.#server = undefined
    for (const s of all) s.destroySoon()
    if (server?.listening) await new Promise<void>((r) => { server.close(() => r()) })
  }
  protected send(data: Uint8Array): void {
    // one that doesn't read must not hold everything in memory
    for (const s of this.clients) if (s.writableLength > 4 << 20) s.destroy(); else s.write(data)
    this.sent(data.length)
  }
}

export const adapters = (): { name: string; address: string }[] =>
  Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })))
/** The address of the adapter that leads to the internet. Nothing is sent: a UDP socket's connect only looks up the way. */
const defaultAdapter = () => new Promise<string | undefined>((resolve) => {
  const s = createSocket('udp4')
  const done = (a: string | undefined) => {
    s.close()
    resolve(a)
  }
  s.on('error', () => done(undefined))
  s.connect(53, '192.0.2.1', () => done(s.address().address))
})

/** Sends to a multicast group out of one adapter or all, to this computer's programs too, and no further than the network. TP CotTransports.cs. */
export class MulticastTransport extends BaseTransport {
  readonly kind = 'udpcl'
  readonly id: string
  readonly label: string
  readonly #to: Extract<Endpoint, { kind: 'multicast' }>
  #sockets: UdpSocket[] = []
  constructor(to: Extract<Endpoint, { kind: 'multicast' }>) {
    super()
    this.#to = to
    this.id = `multicast:${to.group}:${to.port}`
    this.label = `${to.group}:${to.port}`
  }
  protected async start(): Promise<void> {
    const all = adapters(), { adapter } = this.#to
    const main = adapter === '' ? await defaultAdapter() : undefined
    const chosen = adapter === '*' ? all : adapter === '' ? [all.find((a) => a.address === main) ?? all[0]] : [all.find((a) => a.address === adapter)]
    const addresses = chosen.flatMap((a) => (a ? [a.address] : []))
    if (!addresses.length) throw new Error(all.length ? `The adapter ${adapter} is not there` : 'no network adapter is up')
    this.#sockets = await Promise.all(addresses.map((address) => new Promise<UdpSocket>((resolve, reject) => {
      const s = createSocket('udp4')
      s.once('error', reject)
      s.bind(0, address, () => {
        s.off('error', reject).on('error', () => {})
        s.setMulticastTTL(1)
        s.setMulticastLoopback(true)
        s.setMulticastInterface(address)
        resolve(s)
      })
    })))
  }
  protected async stop(): Promise<void> {
    for (const s of this.#sockets.splice(0)) s.close()
  }
  protected send(data: Uint8Array): void {
    for (const s of this.#sockets) s.send(data, this.#to.port, this.#to.group, () => {})
    this.sent(data.length)
  }
}

export function openEndpoint(to: Endpoint): Transport {
  switch (to.kind) {
    case 'serial': return new SerialTransport(to.path, to.baud)
    case 'tcp': return new TcpTransport(to.host, to.port, { autoReconnect: true })
    case 'tcplisten': return new TcpHost(to.port, to.local)
    case 'udp': return new UdpTransport(to.port)
    case 'udpcl': return new UdpClientTransport(to.host, to.port)
    case 'native': return new RadioTransport('native', to.id, to.label)
    case 'multicast': return new MulticastTransport(to)
  }
}
/** As TP's LinkWindow names them */
export function nameOf(to: Endpoint): string {
  switch (to.kind) {
    case 'serial': return to.path
    case 'tcplisten': return `TCP port ${to.port}`
    case 'udp': return `UDP port ${to.port}`
    case 'native': return to.label
    case 'multicast': return `${to.group}:${to.port}`
    default: return `${to.host}:${to.port}`
  }
}

/** One that is kept going: a lost serial port or address is tried again every 5 s, until it is closed. */
export class Endless {
  readonly transport: Transport
  readonly to: Endpoint
  state: TransportState = 'opening'
  #timer: NodeJS.Timeout | undefined
  #closed = false
  readonly #changed: () => void

  /** Rejects when the first try fails; one that waits for the other end doesn't count as failed. */
  static async open(to: Endpoint, changed: () => void, again = true): Promise<Endless> {
    const e = new Endless(to, changed)
    const waits = to.kind === 'tcplisten' || to.kind === 'udp' || to.kind === 'tcp'
    const opening = e.transport.open()
    if (waits) {
      // a port that is taken says so at once
      await Promise.race([opening, new Promise((r) => setTimeout(r, 150))]).catch((x: unknown) => {
        if (to.kind === 'tcp') return
        e.#closed = true
        throw x
      })
      opening.catch(() => {})
    } else await opening
    if (again) e.transport.onState((s) => { if (typeof s === 'object') e.#later() })
    if (again && typeof e.state === 'object') e.#later()
    return e
  }
  constructor(to: Endpoint, changed: () => void) {
    this.to = to
    this.#changed = changed
    this.transport = openEndpoint(to)
    this.transport.onState((s) => {
      this.state = s
      this.#changed()
    })
  }
  #later(): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => { if (!this.#closed) void this.transport.open().catch(() => {}) }, 5000)
  }
  get up(): boolean {
    return this.state === 'open'
  }
  write(data: Uint8Array | string): void {
    if (this.up) void this.transport.write(typeof data === 'string' ? new TextEncoder().encode(data) : data).catch(() => {})
  }
  async close(): Promise<void> {
    this.#closed = true
    clearTimeout(this.#timer)
    await this.transport.close()
  }
  /** How it stands, to follow a name. */
  get status(): { text: string; tone: Tone } {
    const name = nameOf(this.to), s = this.state
    if (typeof s === 'object') return { text: s.error, tone: 'bad' }
    if (s === 'open') return { text: this.transport instanceof TcpHost && this.transport.clients.size > 1 ? `${name}, ${this.transport.clients.size} clients` : name, tone: 'good' }
    if (s === 'closed') return { text: 'Closed', tone: 'off' }
    return { text: this.to.kind === 'tcplisten' || this.to.kind === 'udp' ? `Waiting for the other end of ${name}` : `Connecting to ${name}`, tone: 'caution' }
  }
}
