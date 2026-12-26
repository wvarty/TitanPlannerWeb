import type { Endpoint } from '@tgcs/core/api/outputs.ts'
import { defaultCotSettings, type CotRow, type CotSettings } from '@tgcs/core/outputs/cot.ts'
import type { readSetting } from '../../stores/index.ts'

type Read = typeof readSetting
export type CotMode = 'TakMulticast' | 'UdpClient' | 'TcpClient' | 'TcpHost'
export const cotModes: readonly { value: CotMode; label: string }[] = [{ value: 'TakMulticast', label: 'TAK Multicast' }, { value: 'UdpClient', label: 'UDP Client' }, { value: 'TcpClient', label: 'TCP Client' }, { value: 'TcpHost', label: 'TCP Host' }]

/** TP keeps the table as text: a JSON list with its column names. Anything else is no rows. */
export function readRows(text: string): CotRow[] {
  try {
    const list = JSON.parse(text) as Record<string, unknown>[]
    const s = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
    return list.map((r) => ({ sysid: s(r.sysid), uid: s(r.uid), takv: r.takv === true, callsign: s(r.callsign), endpoint: s(r.endpoint), vmf: s(r.vmf) })).filter((r) => r.sysid !== '')
  } catch { return [] }
}
export const cotSettingsOf = (read: Read): CotSettings => ({
  type: read('CoT_type', defaultCotSettings.type), details: read('CoT_CB_advancedMode', true), indent: read('CoT_chk_indent', true),
  interval: Math.min(3600, Math.max(1, read('CoT_updateRate', 10))), rows: readRows(read('CoTUID', '[]')),
})
/** Where to, or why that won't do, in TP's words. */
export function cotTarget(read: Read): Endpoint | string {
  const mode = read('CoT_mode', 'TakMulticast')
  const port = (key: string, first: number) => read(key, first)
  const good = (p: number) => Number.isInteger(p) && p >= 1 && p <= 65535
  const badPort = 'Enter a port from 1 to 65535.', noHost = 'Enter the address to send to.'
  if (mode === 'TakMulticast') {
    const group = read('CoT_mcast_group', '239.2.3.1').trim(), p = port('CoT_mcast_port', 6969), first = Number(group.split('.')[0])
    if (!/^\d+(\.\d+){3}$/.test(group) || first < 224 || first > 239 || group.split('.').some((n) => Number(n) > 255)) return 'Enter a multicast group, 224.0.0.0 to 239.255.255.255.'
    return good(p) ? { kind: 'multicast', group, port: p, adapter: read('CoT_mcast_adapter', '') } : badPort
  }
  if (mode === 'UdpClient' || mode === 'TcpClient') {
    const udp = mode === 'UdpClient', host = read(udp ? 'CoT_udp_host' : 'CoT_tcp_host', '').trim(), p = port(udp ? 'CoT_udp_port' : 'CoT_tcp_port', udp ? 4242 : 8087)
    return !host ? noHost : good(p) ? { kind: udp ? 'udpcl' : 'tcp', host, port: p } : badPort
  }
  if (mode === 'TcpHost') {
    const p = port('CoT_tcphost_port', 14551)
    return good(p) ? { kind: 'tcplisten', port: p, local: read('CoT_tcphost_local', false) } : badPort
  }
  return { kind: 'serial', path: mode, baud: read('CoT_baud', 57600) }
}
