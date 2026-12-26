import { readFile } from 'node:fs/promises'
import type { LinkPlatform } from '@tpn/core/host/link-host.ts'
import { createLog } from '@tpn/outputs/telemetry-log.ts'
import { createTransport, listSerialPorts } from '@tpn/transports/index.ts'
import { logFiles } from './log-files.ts'

export const nodePlatform = (failed?: (message: string) => void): LinkPlatform => ({
  createTransport,
  listSerialPorts,
  createLog: (dir) => createLog(dir, failed),
  logFiles,
  readFile: async (path) => new Uint8Array(await readFile(path)),
})
