import { readFile } from 'node:fs/promises'
import type { LinkPlatform } from '@tgcs/core/host/link-host.ts'
import { createLog } from '@tgcs/outputs/telemetry-log.ts'
import { createTransport, listSerialPorts } from '@tgcs/transports/index.ts'
import { logFiles } from './log-files.ts'

export const nodePlatform = (failed?: (message: string) => void): LinkPlatform => ({
  createTransport,
  listSerialPorts,
  createLog: (dir) => createLog(dir, failed),
  logFiles,
  readFile: async (path) => new Uint8Array(await readFile(path)),
})
