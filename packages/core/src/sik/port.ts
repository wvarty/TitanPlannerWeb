/** A serial port as a conversation: what was sent, then what came back within so long. TP ICommsSerial, as SikRadio and Radio use it. */

/** What carries the bytes: a serial port, a TCP connection, or the vehicle's own port over MAVLink. */
export interface RawPort {
  /** as the interface names it: "COM7" */
  readonly label: string
  readonly baud: number
  write(data: Uint8Array): void | Promise<void>
  /** does nothing where there is no speed to set */
  setBaud(baud: number): Promise<void>
  close(): Promise<void>
}

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0))

export class BytePort {
  readonly #raw: RawPort
  /** while it is aborted, every wait rejects */
  signal: AbortSignal | undefined
  #chunks: Uint8Array[] = []
  #at = 0
  #error: Error | undefined
  #wake: (() => void) | undefined
  /** what is sent and received, for a log */
  onTraffic: ((sent: boolean, data: Uint8Array) => void) | undefined

  constructor(raw: RawPort, signal?: AbortSignal) {
    this.#raw = raw
    this.signal = signal
  }
  get label(): string {
    return this.#raw.label
  }
  get baud(): number {
    return this.#raw.baud
  }

  // ---- for whoever made it

  received(data: Uint8Array): void {
    if (data.length === 0) return
    this.onTraffic?.(false, data)
    this.#chunks.push(data)
    this.#wake?.()
  }
  /** The port is gone: every read and write from now on says why. */
  failed(error: Error): void {
    this.#error ??= error
    this.#wake?.()
  }

  // ---- for whoever talks over it

  #check(): void {
    this.signal?.throwIfAborted()
    if (this.#error) throw this.#error
  }
  async write(data: Uint8Array | string): Promise<void> {
    this.#check()
    const bytes = typeof data === 'string' ? ascii(data) : data
    this.onTraffic?.(true, bytes)
    await this.#raw.write(bytes)
  }
  /** Drops what came and was not read. */
  discard(): void {
    this.#chunks = []
    this.#at = 0
  }
  get waiting(): boolean {
    return this.#chunks.length > 0
  }
  #next(): number | undefined {
    const c = this.#chunks[0]
    if (!c) return undefined
    const b = c[this.#at++]
    if (this.#at >= c.length) {
      this.#chunks.shift()
      this.#at = 0
    }
    return b
  }
  /** The next byte; undefined when none comes in `ms`. */
  async read(ms: number): Promise<number | undefined> {
    this.#check()
    const b = this.#next()
    if (b !== undefined || ms <= 0) return b
    await this.#pause(ms, true)
    return this.#next()
  }
  sleep(ms: number): Promise<void> {
    return this.#pause(ms, false)
  }
  /** Waits, until the port fails, the signal aborts, or, for a read, something comes. */
  async #pause(ms: number, data: boolean): Promise<void> {
    this.#check()
    const signal = this.signal
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        this.#wake = undefined
        resolve()
      }
      const timer = setTimeout(done, ms)
      signal?.addEventListener('abort', done, { once: true })
      this.#wake = () => {
        if (data || this.#error) done()
      }
    })
    this.#check()
  }
  /** Up to and with the next "\n", or what came of it in `ms`. */
  async readLine(ms: number): Promise<string> {
    let line = ''
    const until = performance.now() + ms
    for (;;) {
      const b = await this.read(until - performance.now())
      if (b === undefined) return line
      line += String.fromCharCode(b)
      if (b === 10) return line
    }
  }
  /** Which of these texts comes first within `ms`, and all that came up to its end. */
  async waitFor(tokens: string | readonly string[], ms: number): Promise<{ found: number; text: string }> {
    const list = typeof tokens === 'string' ? [tokens] : tokens
    let text = ''
    const until = performance.now() + ms
    for (;;) {
      const b = await this.read(until - performance.now())
      if (b === undefined) return { found: -1, text }
      text += String.fromCharCode(b)
      const found = list.findIndex((t) => text.endsWith(t))
      if (found >= 0) return { found, text }
    }
  }
  setBaud(baud: number): Promise<void> {
    return baud === this.baud ? Promise.resolve() : this.#raw.setBaud(baud)
  }
  close(): Promise<void> {
    return this.#raw.close()
  }
}
