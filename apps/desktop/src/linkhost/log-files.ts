/** Where downloaded dataflash logs are written: a .part beside a .have with what is in it, until the log is whole. */
import type { LogFile, LogFiles } from '@tgcs/core/host/logs.ts'
import { closeSync, fstatSync, ftruncateSync, openSync, readSync, writeSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'

const BUFFER = 64 * 1024

export const logFiles: LogFiles = {
  async partial(dir) {
    return (await readdir(normalize(dir))).filter((n) => n.endsWith('.part')).map((n) => n.slice(0, -5))
  },
  async open(folder, name) {
    const dir = normalize(folder)
    await mkdir(dir, { recursive: true })
    const part = join(dir, `${name}.part`)
    const state = join(dir, `${name}.have`)
    const have = await readFile(state).then((b) => new Uint8Array(b), () => new Uint8Array(0))
    // without what says what is in it, it starts again
    const fd = openSync(part, have.length > 0 ? 'a+' : 'w+')
    closeSync(fd)
    const file = openSync(part, 'r+')
    // packets are 90 bytes: they go to the disk 64 KB at a time
    const buffer = Buffer.alloc(BUFFER)
    let at = 0
    let n = 0
    let open = true
    const flush = () => {
      if (n > 0) writeSync(file, buffer, 0, n, at)
      n = 0
    }
    const close = () => {
      if (!open) return
      open = false
      closeSync(file)
    }
    const log: LogFile = {
      have,
      write(to, bytes) {
        if (to !== at + n || n + bytes.length > BUFFER) {
          flush()
          at = to
        }
        buffer.set(bytes, n)
        n += bytes.length
      },
      source() {
        flush()
        return {
          size: fstatSync(file).size,
          read(from, length) {
            const b = Buffer.alloc(length)
            return b.subarray(0, readSync(file, b, 0, length, from))
          },
        }
      },
      async finish(final, size) {
        flush()
        ftruncateSync(file, size)
        close()
        const path = join(dir, final)
        await rename(part, path)
        await rm(state, { force: true })
        return path
      },
      async keep(bits) {
        flush()
        close()
        if (bits.some((b) => b !== 0)) return writeFile(state, bits)
        await rm(part, { force: true })
        await rm(state, { force: true })
      },
    }
    return log
  },
}
