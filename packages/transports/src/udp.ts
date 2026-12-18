import { createSocket, type RemoteInfo, type Socket } from 'node:dgram'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { BaseTransport, netError } from './base.ts'

function bind(s: Socket, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    s.once('error', (e: NodeJS.ErrnoException) => {
      reject(new Error(
        e.code === 'EADDRINUSE' ? `UDP port ${port} is already in use, by another link or another program.`
        : e.code === 'EACCES' ? `The system doesn't allow listening on UDP port ${port}.`
        : `Couldn't listen on UDP port ${port}: ${e.message}`))
    })
    s.once('close', () => reject(new Error('Canceled')))
    s.bind(port, () => {
      s.setBroadcast(true)
      resolve()
    })
  })
}
/** Ports something here only listens on until a link wants them: how to make it let go. connect.ts */
export const lentPorts = new Map<number, () => Promise<void>>()
export const close = (s: Socket | undefined): Promise<void> => new Promise((done) => {
  if (!s) return done()
  try {
    s.close(() => done())
  } catch {
    done() // it already was
  }
})
// something on the way wasn't there for one packet; the next may get through
const PASSING = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENETDOWN', 'EMSGSIZE'])

abstract class UdpBase extends BaseTransport {
  protected socket: Socket | undefined
  protected listen(s: Socket, port: number, onMessage: (data: Uint8Array, from: RemoteInfo) => void): Promise<void> {
    this.socket = s
    s.on('message', onMessage)
    const bound = bind(s, port)
    void bound.then(() => s.on('error', (e: NodeJS.ErrnoException) => {
      if (this.socket === s && !PASSING.has(e.code ?? '')) this.lost(netError(e, this.label).message)
    }), () => {})
    return bound
  }
  protected async stop(): Promise<void> {
    const s = this.socket
    this.socket = undefined
    await close(s)
  }
}

/**
 * Listens on a port and answers everyone who has sent something. TP CommsUdpSerial.cs. `open` waits, for as long as it
 * takes, for the first packet: until then there is nobody to talk to.
 */
export class UdpTransport extends UdpBase {
  readonly kind = 'udp'
  readonly id: string
  readonly label: string
  readonly #port: number
  readonly #endpoints = new Map<string, RemoteInfo>()

  constructor(port = 14550) {
    super()
    this.#port = port
    this.id = `udp:${port}`
    this.label = `UDP ${port}`
  }
  /** "address:port" of each sender so far */
  get endpoints(): string[] {
    return [...this.#endpoints.keys()]
  }

  protected async start(signal: AbortSignal): Promise<void> {
    this.#endpoints.clear()
    await lentPorts.get(this.#port)?.()
    signal.throwIfAborted()
    const s = createSocket('udp4')
    const first = new Promise<void>((resolve, reject) => {
      s.once('message', () => resolve())
      s.once('close', () => reject(new Error('Canceled')))
    })
    first.catch(() => {})
    await this.listen(s, this.#port, (data, from) => {
      this.#endpoints.set(`${from.address}:${from.port}`, from)
      this.connected()
      this.received(data)
    })
    await first
  }
  protected send(data: Uint8Array): void {
    // one that has gone must not stop the others
    for (const e of this.#endpoints.values()) this.socket!.send(data, e.port, e.address, () => {})
    this.sent(data.length)
  }
}

/** Sends to one address, which may be a broadcast or multicast one; takes packets from anyone. TP CommsUDPSerialConnect.cs. */
export class UdpClientTransport extends UdpBase {
  readonly kind = 'udpcl'
  readonly id: string
  readonly label: string
  readonly #host: string
  readonly #port: number
  #address = ''
  #timer: NodeJS.Timeout | undefined

  constructor(host: string, port = 14550) {
    super()
    this.#host = host.trim()
    this.#port = port
    this.id = `udpcl:${this.#host}:${port}`
    this.label = `UDPCl ${this.#host}:${port}`
  }

  protected async start(signal: AbortSignal): Promise<void> {
    let family = isIP(this.#host)
    this.#address = this.#host
    if (!family) {
      const all = await lookup(this.#host, { all: true }).catch((e: unknown) => {
        throw netError(e, this.#host)
      })
      const a = all.find((x) => x.family === 4) ?? all[0]!
      this.#address = a.address
      family = a.family
    }
    signal.throwIfAborted()
    const multicast = family === 4 && isMulticast(this.#address)
    const s = createSocket(family === 6 ? 'udp6' : 'udp4')
    await this.listen(s, multicast ? this.#port : 0, (data) => this.received(data))
    if (!multicast) return
    try {
      s.addMembership(this.#address)
    } catch (e) {
      throw new Error(`Couldn't join the multicast group ${this.#address}: ${(e as Error).message}`, { cause: e })
    }
    this.#timer = setInterval(() => {
      try {
        s.addMembership(this.#address)
      } catch {
        // still a member
      }
    }, 30_000)
  }
  protected override async stop(): Promise<void> {
    clearInterval(this.#timer)
    await super.stop()
  }
  protected send(data: Uint8Array): void {
    this.socket!.send(data, this.#port, this.#address, () => {})
    this.sent(data.length)
  }
}

/** 224.0.0.0 to 239.255.255.255. TP UdpSerialConnect.IsInRange. */
export function isMulticast(address: string): boolean {
  const first = Number(address.split('.')[0])
  return first >= 224 && first <= 239
}
