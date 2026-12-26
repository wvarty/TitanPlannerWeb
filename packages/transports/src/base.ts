import type { Transport, TransportState } from '@tgcs/core/link/transport.ts'
import { Emitter } from '@tgcs/core/util/event.ts'

/**
 * What the transports share. After `open` there is exactly one last state: 'closed' when `close` was called, or
 * `{ error }` in plain words when the connection failed or was lost; a failed open also rejects with that text.
 */
export abstract class BaseTransport implements Transport {
  abstract readonly id: string
  abstract readonly label: string
  abstract readonly kind: Transport['kind']
  readonly stats = { bytesIn: 0, bytesOut: 0 }
  readonly #data = new Emitter<Uint8Array>()
  readonly #states = new Emitter<TransportState>()
  readonly onData = this.#data.event
  readonly onState = this.#states.event
  #state: TransportState = 'closed'
  /** aborted, with the reason, when this opening or connection is over */
  #run = new AbortController()
  #starting: Promise<void> | undefined
  #stopping: Promise<void> | undefined

  get state(): TransportState {
    return this.#state
  }

  /** Connects; rejects with the reason in plain words. Must settle soon after `signal` aborts, with nothing left open. */
  protected abstract start(signal: AbortSignal): Promise<void>
  /** Lets go of everything. Called once for each `start`, whatever became of it. */
  protected abstract stop(): Promise<void>
  protected abstract send(data: Uint8Array): void

  async open(): Promise<void> {
    if (this.#live) return
    const { signal } = (this.#run = new AbortController())
    this.#set('opening')
    // the last connection may still be going
    await Promise.allSettled([this.#stopping, this.#starting])
    signal.throwIfAborted()
    try {
      await (this.#starting = this.start(signal))
    } catch (e) {
      if (!signal.aborted) this.lost(e instanceof Error ? e.message : String(e))
    }
    signal.throwIfAborted()
    this.connected()
  }

  async close(): Promise<void> {
    if (!this.#live) return this.#stopping
    this.#state = 'closed'
    this.#run.abort(new Error('Canceled'))
    await this.#stop()
    this.#states.emit('closed')
  }

  /** Until the connection is up there is nobody to send to, and the data is dropped, as TP does. */
  async write(data: Uint8Array): Promise<void> {
    if (this.#state === 'opening') return
    if (this.#state !== 'open') throw new Error(`${this.label} is not open`)
    this.send(data)
  }

  protected connected(): void {
    if (this.#state === 'opening') this.#set('open')
  }
  /** The connection went, and is being made again. */
  protected reconnecting(): void {
    if (this.#state === 'open') this.#set('opening')
  }
  protected lost(error: string): void {
    if (!this.#live) return
    this.#run.abort(new Error(error))
    void this.#stop()
    this.#set({ error })
  }
  protected received(data: Uint8Array): void {
    if (!this.#live || data.length === 0) return
    this.stats.bytesIn += data.length
    this.#data.emit(data)
  }
  protected sent(bytes: number): void {
    this.stats.bytesOut += bytes
  }

  get #live(): boolean {
    return this.#state === 'open' || this.#state === 'opening'
  }
  #set(s: TransportState): void {
    this.#state = s
    this.#states.emit(s)
  }
  #stop(): Promise<void> {
    const p = this.stop().catch(() => {}).finally(() => {
      if (this.#stopping === p) this.#stopping = undefined
    })
    return (this.#stopping = p)
  }
}

/** A network error in plain words. */
export function netError(e: unknown, where: string): Error {
  const code = (e as NodeJS.ErrnoException | undefined)?.code
  const text = NET_ERRORS[code ?? '']
  return new Error(text ? text.replace('%', where) : `The connection to ${where} failed: ${e instanceof Error ? e.message : String(e)}`)
}
const NET_ERRORS: Readonly<Record<string, string>> = {
  ECONNREFUSED: '% refused the connection. Check that the other end is started and the port is right.',
  ENOTFOUND: "Can't find %. Check the name or IP address.",
  EAI_AGAIN: "Can't look up %. Check the network connection.",
  ETIMEDOUT: "% didn't answer. Check the address and that it is on this network.",
  EHOSTUNREACH: "% can't be reached. Check the address and that it is on this network.",
  ENETUNREACH: "% can't be reached. Check the network connection.",
  ECONNRESET: 'The connection to % was closed by the other end.',
  EPIPE: 'The connection to % was closed by the other end.',
}
/** How long a connection may take: what Windows allows TP's TcpClient. */
export const CONNECT_TIMEOUT = 21_000
