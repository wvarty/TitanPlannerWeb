import { WebSocket, type RawData } from 'ws'
import { BaseTransport, CONNECT_TIMEOUT, netError } from './base.ts'

/**
 * MAVLink in binary frames. TP CommsWebSocket.cs, with what it does for a socket.io server: it probes for one, and once
 * it has been given a session puts engine.io's "message" byte before each packet.
 */
export class WebSocketTransport extends BaseTransport {
  readonly kind = 'ws'
  readonly id: string
  readonly label: string
  readonly #url: string
  readonly #where: string
  #socket: WebSocket | undefined
  #timer: NodeJS.Timeout | undefined
  #sid = ''

  constructor(url: string) {
    super()
    this.#url = url.trim()
    // without the user name and password it may have
    const u = URL.canParse(this.#url) ? new URL(this.#url) : undefined
    this.#where = u ? `${u.host}${u.pathname === '/' ? '' : u.pathname}` : this.#url
    this.id = `ws:${u?.protocol === 'wss:' ? 'wss' : 'ws'}://${this.#where}`
    this.label = `WS ${this.#where}`
  }

  protected start(): Promise<void> {
    this.#sid = ''
    return this.#connect()
  }
  #connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      let s: WebSocket
      try {
        s = new WebSocket(this.#url + (this.#sid && `&sid=${this.#sid}`), { perMessageDeflate: false, handshakeTimeout: CONNECT_TIMEOUT })
      } catch {
        return reject(new Error(`"${this.#where}" isn't a WebSocket address. It looks like ws://host:port/path`))
      }
      this.#socket = s
      let up = false
      let why: unknown
      s.on('open', () => {
        up = true
        s.send('2probe')
        resolve()
      })
      s.on('message', (d: RawData, binary) => {
        const data = d as Buffer // the default binaryType, 'nodebuffer'
        if (binary) this.received(data)
        else this.#text(s, data.toString('latin1'))
      })
      s.on('error', (e) => (why = e))
      s.on('close', (code) => {
        const timedOut = why instanceof Error && why.message.includes('handshake has timed out')
        const error = netError(timedOut ? { code: 'ETIMEDOUT' } : (why ?? { code: 'ECONNRESET' }), this.#where)
        if (!up) return reject(error)
        if (this.#socket !== s) return
        // closed properly by the server, it is closed; cut off, TP tries once more
        if (code !== 1006) return this.lost(error.message)
        this.reconnecting()
        this.#timer = setTimeout(() => {
          this.#connect().then(() => this.connected(), () => this.lost(error.message))
        }, 100)
      })
    })
  }
  #text(s: WebSocket, text: string): void {
    if (text[0] === '0') this.#sid = /"sid":"([^"]+)"/.exec(text)?.[1] ?? this.#sid
    else if (text[0] === '3') {
      s.send('40/MAVControl,')
      s.send('5')
    }
  }

  protected async stop(): Promise<void> {
    clearTimeout(this.#timer)
    const s = this.#socket
    this.#socket = undefined
    if (!s || s.readyState === WebSocket.CLOSED) return
    const closed = new Promise<void>((done) => void s.once('close', () => done()))
    if (s.readyState === WebSocket.CONNECTING) s.terminate()
    else s.close()
    const late = setTimeout(() => s.terminate(), 500)
    await closed
    clearTimeout(late)
  }

  protected send(data: Uint8Array): void {
    this.#socket!.send(this.#sid ? Buffer.concat([Uint8Array.of(4), data]) : data, { binary: true }, () => {})
    this.sent(data.length)
  }
}
