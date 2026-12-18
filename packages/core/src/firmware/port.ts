/** A serial port as the flashing protocols use one: they ask and wait, where a link listens. */
export interface BytePort {
  write(data: Uint8Array): Promise<void>
  /** Exactly this many bytes. Rejects with a TimeoutError when they haven't come in time, or when the port goes. */
  read(count: number, timeout: number): Promise<Uint8Array>
  /** Forgets what has come and not been read. */
  discard(): void
}
export class TimeoutError extends Error {
  constructor(message = "The board didn't answer.") {
    super(message)
    this.name = 'TimeoutError'
  }
}

/** The reading half, for whatever brings the bytes. */
export class ByteQueue {
  #chunks: Uint8Array[] = []
  #have = 0
  #waiting: { count: number; done: (d: Uint8Array) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> } | undefined
  #lost: Error | undefined

  push(data: Uint8Array): void {
    this.#chunks.push(data)
    this.#have += data.length
    const w = this.#waiting
    if (w && this.#have >= w.count) {
      this.#end()
      w.done(this.#take(w.count))
    }
  }
  /** The port has gone: every read from now on fails. */
  close(e: Error): void {
    this.#lost = e
    const w = this.#waiting
    this.#end()
    w?.fail(e)
  }
  discard(): void {
    this.#chunks = []
    this.#have = 0
  }
  read(count: number, timeout: number): Promise<Uint8Array> {
    if (this.#have >= count) return Promise.resolve(this.#take(count))
    if (this.#lost) return Promise.reject(this.#lost)
    if (this.#waiting) return Promise.reject(new Error('Two reads at once'))
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.#waiting = undefined
        fail(new TimeoutError())
      }, timeout)
      this.#waiting = { count, done, fail, timer }
    })
  }
  #end(): void {
    if (this.#waiting) clearTimeout(this.#waiting.timer)
    this.#waiting = undefined
  }
  #take(count: number): Uint8Array {
    const out = new Uint8Array(count)
    let at = 0
    while (at < count) {
      const c = this.#chunks[0]!
      const n = Math.min(c.length, count - at)
      out.set(c.subarray(0, n), at)
      at += n
      if (n === c.length) this.#chunks.shift()
      else this.#chunks[0] = c.subarray(n)
    }
    this.#have -= count
    return out
  }
}
