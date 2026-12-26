import type { Progress, SerialPortInfo } from '@tgcs/core/api/link.ts'
import type { Transport } from '@tgcs/core/link/transport.ts'
import { hears } from './listen.ts'
import { SerialTransport } from './serial.ts'

/** CommsSerialScan.cs. Its first try is at the port's own speed, which for a USB board is any. */
const BAUDS = [115200, 57600, 38400, 19200, 9600]
export interface ScanOptions {
  create?: (path: string, baud: number) => Transport
  /** ms listened at each speed */
  listen?: number
}
/**
 * TP's AUTO: every port at once, each speed in turn, until one is heard speaking MAVLink. Undefined when none was.
 * Nothing is sent.
 */
export async function scanSerialPorts(ports: readonly SerialPortInfo[], signal: AbortSignal, progress: (p: Progress) => void, o: ScanOptions = {}): Promise<{ path: string; baud: number } | undefined> {
  const create = o.create ?? ((path, baud) => new SerialTransport(path, baud, { settle: 0 }))
  const found = new AbortController()
  const stop = AbortSignal.any([signal, found.signal])
  let result: { path: string; baud: number } | undefined
  let tried = 0
  await Promise.all(ports.map(async ({ path }) => {
    for (const baud of BAUDS) {
      if (stop.aborted) return
      progress({ percent: Math.floor((100 * tried) / (ports.length * BAUDS.length)), text: `Listening on ${ports.length === 1 ? path : `${ports.length} ports`} at ${baud}` })
      if (await hears(create(path, baud), o.listen ?? 2000, undefined, stop) && !result) {
        result = { path, baud }
        found.abort()
      }
      tried++
    }
  }))
  signal.throwIfAborted()
  return result
}
