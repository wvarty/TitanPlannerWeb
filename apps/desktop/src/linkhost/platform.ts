import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LinkPlatform, LogWriter } from '@tpn/core/host/link-host.ts'
import { logFiles } from './log-files.ts'
import { createTransport, listSerialPorts } from '@tpn/transports/index.ts'

const two = (n: number) => String(n).padStart(2, '0')

/** TP MainV2.doConnect: "yyyy-MM-dd HH-mm-ss", with -1, -2 and so on when there is one already. */
export function logName(dir: string, at: Date, exists: (path: string) => boolean = existsSync): string {
  const base = join(dir, `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`)
  let name = base
  for (let n = 1; exists(`${name}.tlog`) || exists(`${name}.rlog`); n++) name = `${base}-${n}`
  return name
}

/** Opens a .tlog and its .rlog. A disk that fails stops the log, not the link. */
export function createLog(dir: string | undefined, failed: (message: string) => void = () => {}): LogWriter | undefined {
  if (!dir) return undefined
  mkdirSync(dir, { recursive: true })
  const name = logName(dir, new Date())
  // wx: never over somebody's log
  const tlog = createWriteStream(`${name}.tlog`, { flags: 'wx' }), rlog = createWriteStream(`${name}.rlog`, { flags: 'wx' })
  for (const s of [tlog, rlog]) s.on('error', (e) => failed(`Cannot write the telemetry log: ${e.message}`))
  return {
    path: `${name}.tlog`,
    // copied: a transport may use its buffer again before the disk has it
    write: (b) => void (tlog.writable && tlog.write(Uint8Array.from(b))),
    writeRaw: (b) => void (rlog.writable && rlog.write(Uint8Array.from(b))),
    close: () => {
      tlog.end()
      rlog.end()
    },
  }
}

export const nodePlatform = (failed?: (message: string) => void): LinkPlatform => ({
  createTransport,
  listSerialPorts,
  createLog: (dir) => createLog(dir, failed),
  logFiles,
  readFile: async (path) => new Uint8Array(await readFile(path)),
})
