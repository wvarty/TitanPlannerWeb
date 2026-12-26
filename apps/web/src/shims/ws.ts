/** The ws package's client over the browser's own WebSocket. */
import { Buffer } from 'buffer'
import { EventEmitter } from './events.ts'

export { WebSocketServer } from './unavailable.ts'
const Native = globalThis.WebSocket

export class WebSocket extends EventEmitter {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly #socket: globalThis.WebSocket
  #late: ReturnType<typeof setTimeout> | undefined
  #ended = false

  constructor(url: string, { handshakeTimeout }: { handshakeTimeout?: number } = {}) {
    super()
    const s = (this.#socket = new Native(url))
    s.binaryType = 'arraybuffer'
    if (handshakeTimeout) this.#late = setTimeout(() => {
      this.emit('error', new Error('Opening handshake has timed out'))
      this.#end(1006)
    }, handshakeTimeout)
    s.onopen = () => {
      clearTimeout(this.#late)
      this.emit('open')
    }
    s.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data === 'string') this.emit('message', Buffer.from(data), false)
      else this.emit('message', Buffer.from(data), true)
    }
    // the browser keeps the reason to itself, for the console
    s.onerror = () => {
      if (!this.#ended && s.readyState !== Native.OPEN) this.emit('error', new Error('it could not be reached, or refused the connection'))
    }
    s.onclose = ({ code }) => this.#end(code)
  }
  #end(code: number): void {
    if (this.#ended) return
    this.#ended = true
    clearTimeout(this.#late)
    this.#socket.close()
    this.emit('close', code)
  }
  get readyState(): number { return this.#ended ? WebSocket.CLOSED : this.#socket.readyState }
  send(data: string | Uint8Array, o?: unknown, done?: (e?: Error) => void): void {
    const answer = typeof o === 'function' ? (o as typeof done) : done
    if (this.readyState !== WebSocket.OPEN) return answer?.(new Error('WebSocket is not open'))
    this.#socket.send(data as Uint8Array<ArrayBuffer> | string)
    answer?.()
  }
  close(): void { this.#socket.close() }
  terminate(): void { this.#end(1006) }
}
export default WebSocket
