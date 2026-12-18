/**
 * What a browser has no way to do: sockets, programs, threads of Node. Each fails as it would for a computer with no network, so
 * that what asks for it says so and goes on; the interface doesn't offer what depends on it.
 */
import { EventEmitter } from './events.ts'

const text = (what: string) => `${what} not available in a browser. Use the desktop app.`
class Unavailable extends Error {
  readonly code = 'ENOTSUP'
  constructor(what: string) { super(text(what)) }
}
const network = () => new Unavailable('Network connections are')

/** Ends with an error as soon as somebody listens. */
class Socket extends EventEmitter {
  destroyed = false
  readonly writable = false
  constructor() {
    super()
    setTimeout(() => {
      if (this.destroyed) return
      this.emit('error', network())
      this.#end()
    })
  }
  #end(): void {
    this.destroyed = true
    this.emit('close', true)
  }
  connect(): this { return this }
  bind(): this { return this }
  listen(): this { return this }
  write(): boolean { return false }
  send(): void {}
  end(): this { return this.destroy() }
  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true
      setTimeout(() => this.emit('close', false))
    }
    return this
  }
  close(done?: () => void): this {
    if (done) setTimeout(done)
    this.destroyed = true
    return this
  }
  address(): { address: string; port: number } { return { address: '', port: 0 } }
  setTimeout(): this { return this }
  setNoDelay(): this { return this }
  setKeepAlive(): this { return this }
  setBroadcast(): void {}
  addMembership(): void {}
  dropMembership(): void {}
  setMulticastInterface(): void {}
  setMulticastTTL(): void {}
  ref(): this { return this }
  unref(): this { return this }
}
const socket = (): Socket => new Socket()
export { Socket }
// node:net, node:tls, node:dgram, node:http, node:https
export { socket as connect, socket as createServer, socket as createSocket, socket as get, socket as request }
export const isIPv4 = (s: string): boolean => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => Number(n) < 256)
export const isIPv6 = (s: string): boolean => s.includes(':') && URL.canParse(`http://[${s}]/`)
export const isIP = (s: string): 0 | 4 | 6 => (isIPv4(s) ? 4 : isIPv6(s) ? 6 : 0)
// node:dns/promises
export const lookup = (): Promise<never> => Promise.reject(network())

// node:child_process
export function execFile(_program: string, _args: unknown, o: unknown, done?: unknown): void {
  const answer = (typeof o === 'function' ? o : done) as (e: Error, out: string, err: string) => void
  setTimeout(() => answer(new Unavailable('Programs of the computer are'), '', ''))
}
export function spawn(): never { throw new Unavailable('Programs of the computer are') }

// node:worker_threads, for the Scripts tab's Python
export class Worker {
  constructor() { throw new Unavailable('Python scripts are') }
}
export const MessageChannel = globalThis.MessageChannel
export const parentPort = null
export const workerData = undefined
export const receiveMessageOnPort = (): undefined => undefined

// node:module and node:url
export const createRequire = () => ({ resolve: (id: string) => id })
export const pathToFileURL = (p: string): URL => new URL(`file://${p}`)
export const fileURLToPath = (u: string | URL): string => new URL(u).pathname

/** ssh2 */
class Client {
  constructor() { throw new Unavailable('SSH is') }
}
/** bonjour-service: never made, as there is no network to ask */
export class Bonjour {
  find(): never { throw network() }
  destroy(): void {}
}
/** ws, the part that serves */
export class WebSocketServer {
  constructor() { throw network() }
}
export default { Client }
