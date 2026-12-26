/** TP ConfigHWOSD.cs: a board that draws telemetry over the video gets it at 2 Hz at least, on every port. */
import type { Param } from '@tgcs/core/params/param.ts'

export const RATE = 2
const STREAMS = /^((?:SR|MAV)\d+)_(EXT_STAT|EXTRA1|EXTRA2|EXTRA3|POSITION|RAW_CTRL|RAW_SENS|RC_CHAN)$/
export interface Port { port: string; slow: string[] }
/** Each port's streams that are slower than that; the faster ones stay as they are. */
export function osdPorts(params: Iterable<Pick<Param, 'name' | 'value'>>): Port[] {
  const ports = new Map<string, string[]>()
  for (const { name, value } of params) {
    const port = STREAMS.exec(name)?.[1]
    if (!port) continue
    const slow = ports.get(port) ?? []
    ports.set(port, slow)
    if (value < RATE) slow.push(name)
  }
  return [...ports].map(([port, slow]) => ({ port, slow: slow.sort() })).sort((a, b) => a.port.localeCompare(b.port, 'en', { numeric: true }))
}
