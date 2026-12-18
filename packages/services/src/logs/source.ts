/** A log file, read a piece at a time. */
import type { ByteSource } from '@tpn/core/logs/source.ts'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

export class FileSource implements ByteSource {
  readonly size: number
  readonly #fd: number
  #open = true
  constructor(path: string) {
    this.#fd = openSync(path, 'r')
    this.size = fstatSync(this.#fd).size
  }
  read(at: number, length: number): Uint8Array {
    if (!this.#open) throw new Error('The log is closed')
    const n = Math.max(0, Math.min(length, this.size - at))
    const b = Buffer.allocUnsafe(n)
    let have = 0
    while (have < n) {
      const got = readSync(this.#fd, b, have, n - have, at + have)
      if (got === 0) break
      have += got
    }
    return b.subarray(0, have)
  }
  close(): void {
    if (this.#open) closeSync(this.#fd)
    this.#open = false
  }
}
