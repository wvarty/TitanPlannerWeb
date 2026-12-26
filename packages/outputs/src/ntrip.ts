/** Corrections from an NTRIP service. TP ExtLibs/Comms/CommsNTRIP.cs. */
import { connect as connectTcp, type Socket } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { GGA_EVERY, ggaSentence, NtripRefused, ntripRequest, NtripResponse, parseNtripUrl, type GgaFix } from '@tgcs/core/rtcm/ntrip.ts'
import { BaseTransport, CONNECT_TIMEOUT, netError } from '@tgcs/transports/base.ts'

export interface NtripOptions {
  v1?: boolean
  /** where the vehicle is, for a service that makes up a station near it */
  position?: (() => GgaFix | undefined) | undefined
  /** ms between tries once the connection was lost */
  reconnectEvery?: number
  /** ms the service has to answer */
  answer?: number
  /** why it isn't connected for now; undefined when it is again */
  onTrouble?: (text: string | undefined) => void
}

/**
 * A stream of one mount point. It connects again by itself for as long as it is open, every 10 s; TP does so three times,
 * and only when it next has a position to send.
 */
export class NtripTransport extends BaseTransport {
  readonly kind = 'tcp'
  readonly id: string
  readonly label: string
  readonly #target: ReturnType<typeof parseNtripUrl>
  readonly #o: NtripOptions
  #socket: Socket | undefined
  #timer: NodeJS.Timeout | undefined
  #gga: NodeJS.Timeout | undefined
  #ggaAt = -Infinity

  constructor(url: string, o: NtripOptions = {}) {
    super()
    this.#target = parseNtripUrl(url)
    this.#o = o
    const { host, port, path } = this.#target
    this.id = `ntrip:${host}:${port}${path}`
    this.label = `NTRIP ${host}:${port}${path}`
  }

  protected start(): Promise<void> {
    return this.#connect()
  }
  #connect(): Promise<void> {
    const { host, port, tls } = this.#target
    const where = `${host}:${port}`
    return new Promise((resolve, reject) => {
      const s = (this.#socket = tls ? connectTls({ host, port, servername: host }) : connectTcp({ host, port, noDelay: true, autoSelectFamilyAttemptTimeout: 2000 }))
      const response = new NtripResponse(this.#target)
      let up = false
      let why: unknown
      const late = (ms: number) => s.setTimeout(ms, () => s.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
      late(CONNECT_TIMEOUT)
      s.on(tls ? 'secureConnect' : 'connect', () => {
        s.setKeepAlive(true, 30_000)
        late(this.#o.answer ?? 60_000)
        s.write(ntripRequest(this.#target, this.#o.v1 ?? false))
      })
      s.on('data', (d: Buffer) => {
        try {
          const data = response.push(d)
          if (!up && response.open) {
            up = true
            s.setTimeout(0)
            this.#ggaAt = -Infinity
            this.#gga = setInterval(() => this.#sendPosition(), 1000)
            resolve()
            // the first of it goes out once whoever opened this listens
            queueMicrotask(() => {
              this.#sendPosition()
              this.received(data)
            })
          } else this.received(data)
          if (response.ended) s.destroy()
        } catch (e) {
          s.destroy(e as Error)
        }
      })
      s.on('error', (e) => (why = e))
      s.on('close', () => {
        clearInterval(this.#gga)
        try {
          if (!up && !why) response.close()
        } catch (e) {
          why = e
        }
        const error = why instanceof NtripRefused ? why : netError(why ?? { code: 'ECONNRESET' }, where)
        if (!up) return reject(error)
        if (this.#socket !== s) return
        this.reconnecting()
        this.#again(error.message)
      })
    })
  }
  #again(trouble: string): void {
    this.#o.onTrouble?.(trouble)
    this.#timer = setTimeout(() => {
      this.#connect().then(() => {
        this.#o.onTrouble?.(undefined)
        this.connected()
      }, (e: Error) => {
        if (!this.#socket) return
        if (e instanceof NtripRefused && e.final) return this.lost(e.message)
        this.#again(e.message)
      })
    }, this.#o.reconnectEvery ?? 10_000)
  }
  #sendPosition(): void {
    const now = performance.now()
    if (now - this.#ggaAt < GGA_EVERY * 1000) return
    const fix = this.#o.position?.()
    if (!fix || !this.#socket?.writable) return
    this.#ggaAt = now
    this.send(Buffer.from(`${ggaSentence(fix, new Date())}\r\n`, 'latin1'))
  }

  protected async stop(): Promise<void> {
    clearTimeout(this.#timer)
    clearInterval(this.#gga)
    const s = this.#socket
    this.#socket = undefined
    if (!s || s.destroyed) return
    const closed = new Promise<void>((done) => void s.once('close', () => done()))
    s.destroy()
    await closed
  }
  protected send(data: Uint8Array): void {
    this.#socket?.write(data)
    this.sent(data.length)
  }
}
