/** Where a log's bytes come from: memory, or a file the services read a piece at a time. */
export interface ByteSource {
  readonly size: number
  /** `length` bytes from `at`, fewer at the end. They stay as they are when more is read. */
  read(at: number, length: number): Uint8Array
}

export const bytesSource = (bytes: Uint8Array): ByteSource => ({
  size: bytes.length,
  read: (at, length) => bytes.subarray(at, at + length),
})

const WINDOW = 256 * 1024
const SMALL = 4096
/** A read this near the last one is taken to be going on through the file. */
const NEAR = 32 * 1024

/**
 * Reads messages through a window on the file: a big one while going through it, a small one when jumping about.
 * TP DFLogBuffer.FillWindow.
 */
export class Window {
  readonly source: ByteSource
  #bytes: Uint8Array = new Uint8Array(0)
  #start = -1
  #last = -1
  view: DataView = new DataView(new ArrayBuffer(0))
  bytes: Uint8Array = this.#bytes

  constructor(source: ByteSource) {
    this.source = source
  }

  /** Where in `bytes` and `view` the file's `at` is now; -1 when it has no `length` bytes there. */
  fill(at: number, length: number): number {
    const last = this.#last
    this.#last = at
    if (this.#start >= 0 && at >= this.#start && at + length <= this.#start + this.#bytes.length) return at - this.#start
    const want = Math.max(length, last < 0 || Math.abs(at - last) <= NEAR ? WINDOW : SMALL)
    this.#bytes = this.source.read(at, want)
    this.#start = at
    this.bytes = this.#bytes
    this.view = new DataView(this.#bytes.buffer, this.#bytes.byteOffset, this.#bytes.length)
    return this.#bytes.length >= length ? 0 : -1
  }
}
