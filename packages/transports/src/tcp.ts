import { connect, createServer, type Server, type Socket } from 'node:net'
import { BaseTransport, CONNECT_TIMEOUT, netError } from './base.ts'

export interface TcpOptions {
  /** Once connected, connect again whenever the connection drops, at most every 5 s. Off for a vehicle's link, as in TP. */
  autoReconnect?: boolean
  /** ms between tries */
  reconnectEvery?: number
}

/** TP CommsTCPSerial.cs. */
export class TcpTransport extends BaseTransport {
  readonly kind = 'tcp'
  readonly id: string
  readonly label: string
  readonly #host: string
  readonly #port: number
  readonly #auto: boolean
  readonly #every: number
  #socket: Socket | undefined
  #timer: NodeJS.Timeout | undefined
  #lastTry = -Infinity

  constructor(host: string, port = 5760, o: TcpOptions = {}) {
    super()
    this.#host = host.trim()
    this.#port = port
    this.id = `tcp:${this.#host}:${port}`
    this.label = `TCP ${this.#host}:${port}`
    this.#auto = o.autoReconnect ?? false
    this.#every = o.reconnectEvery ?? 5000
  }

  protected start(): Promise<void> {
    return this.#connect()
  }
  #connect(): Promise<void> {
    const where = `${this.#host}:${this.#port}`
    return new Promise((resolve, reject) => {
      const s = (this.#socket = connect({ host: this.#host, port: this.#port, noDelay: true, autoSelectFamilyAttemptTimeout: 2000 }))
      let up = false
      let why: unknown
      s.setTimeout(CONNECT_TIMEOUT, () => s.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
      s.on('connect', () => {
        up = true
        s.setTimeout(0)
        resolve()
      })
      s.on('data', (d) => this.received(d))
      s.on('error', (e) => (why = e))
      s.on('close', () => {
        const error = netError(why ?? { code: 'ECONNRESET' }, where)
        if (!up) return reject(error)
        if (this.#socket !== s) return
        if (!this.#auto) return this.lost(error.message)
        this.reconnecting()
        this.#again()
      })
    })
  }
  /** TP doAutoReconnect. */
  #again(): void {
    this.#timer = setTimeout(() => {
      this.#lastTry = performance.now()
      this.#connect().then(() => this.connected(), () => {
        if (this.#socket) this.#again()
      })
    }, Math.max(0, this.#lastTry + this.#every - performance.now()))
  }

  protected async stop(): Promise<void> {
    clearTimeout(this.#timer)
    this.#lastTry = -Infinity
    const s = this.#socket
    this.#socket = undefined
    if (!s || s.destroyed) return
    const closed = new Promise<void>((done) => void s.once('close', () => done()))
    if (s.connecting) s.destroy()
    else s.destroySoon() // what was written goes out first
    const late = setTimeout(() => s.destroy(), 500)
    await closed
    clearTimeout(late)
  }

  protected send(data: Uint8Array): void {
    // an error closes the socket, and is told of there
    this.#socket!.write(data)
    this.sent(data.length)
  }
}

/** Waits for one to connect to this computer, and talks to it. TP AutoConnect.cs's inbound TCP. */
export class TcpListenTransport extends BaseTransport {
  readonly kind = 'tcp'
  readonly id: string
  readonly label: string
  readonly #port: number
  #server: Server | undefined
  #socket: Socket | undefined

  constructor(port = 5760) {
    super()
    this.#port = port
    this.id = `tcplisten:${port}`
    this.label = `TCP listening on ${port}`
  }
  protected start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = (this.#server = createServer({ noDelay: true }, (s) => {
        // the first is the vehicle; TP takes no second one either
        if (this.#socket) return void s.destroy()
        this.#socket = s
        server.close()
        s.on('data', (d) => this.received(d))
        s.on('error', () => {})
        s.on('close', () => {
          if (this.#socket === s) this.lost(netError({ code: 'ECONNRESET' }, this.label).message)
        })
        resolve()
      }))
      server.on('error', (e: NodeJS.ErrnoException) => reject(new Error(e.code === 'EADDRINUSE' ? `TCP port ${this.#port} is already in use, by another link or another program.` : `Couldn't listen on TCP port ${this.#port}: ${e.message}`)))
      server.on('close', () => reject(new Error('Canceled')))
      server.listen(this.#port)
    })
  }
  protected async stop(): Promise<void> {
    const s = this.#socket
    this.#socket = undefined
    this.#server?.close()
    this.#server = undefined
    s?.destroySoon()
  }
  protected send(data: Uint8Array): void {
    this.#socket!.write(data)
    this.sent(data.length)
  }
}
