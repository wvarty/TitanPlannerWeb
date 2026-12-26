/** A log file, read a piece at a time. */
import type { ByteSource } from '@tgcs/core/logs/source.ts'
import { readSync } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'

export class FileSource implements ByteSource {
  readonly size: number
  readonly #file: FileHandle
  #open = true
  private constructor(file: FileHandle, size: number) {
    this.#file = file
    this.size = size
  }
  static async open(path: string): Promise<FileSource> {
    const file = await open(path, 'r')
    return new FileSource(file, (await file.stat()).size)
  }
  read(at: number, length: number): Uint8Array {
    if (!this.#open) throw new Error('The log is closed')
    const n = Math.max(0, Math.min(length, this.size - at))
    const b = Buffer.allocUnsafe(n)
    let have = 0
    while (have < n) {
      const got = readSync(this.#file.fd, b, have, n - have, at + have)
      if (got === 0) break
      have += got
    }
    return b.subarray(0, have)
  }
  async close(): Promise<void> {
    if (!this.#open) return
    this.#open = false
    await this.#file.close()
  }
}
