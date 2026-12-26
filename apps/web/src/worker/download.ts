/** Where downloaded dataflash logs are written: a .part beside a .have with what is in it, until the log is whole. As the desktop app's linkhost/log-files.ts. */
import type { LogFile, LogFiles } from '@tgcs/core/host/logs.ts'
import path from 'path-browserify'
import { fileAt, list, makeFolder, openSync, remove, rename, write } from '../files.ts'

export const logFiles: LogFiles = {
  partial: async (dir) => (await list(dir)).flatMap((f) => (f.name.endsWith('.part') ? [f.name.slice(0, -5)] : [])),
  async open(dir, name) {
    await makeFolder(dir)
    const part = path.join(dir, `${name}.part`), state = path.join(dir, `${name}.have`)
    const have = await fileAt(state).then(async (f) => new Uint8Array(await f.arrayBuffer()), () => new Uint8Array(0))
    const file = await openSync(part)
    // without what says what is in it, it starts again
    if (!have.length) file.truncate(0)
    let open = true
    const close = () => {
      if (!open) return
      open = false
      file.flush()
      file.close()
    }
    const log: LogFile = {
      have,
      write: (at, bytes) => void file.write(bytes, { at }),
      source: () => ({
        size: file.getSize(),
        read(at, length) {
          const b = new Uint8Array(length)
          return b.subarray(0, file.read(b, { at }))
        },
      }),
      async finish(final, size) {
        file.truncate(size)
        close()
        const to = path.join(dir, final)
        await rename(part, to)
        await remove(state, { force: true })
        return to
      },
      async keep(bits) {
        close()
        if (bits.some((b) => b !== 0)) return write(state, bits)
        await remove(part, { force: true })
        await remove(state, { force: true })
      },
    }
    return log
  },
}
