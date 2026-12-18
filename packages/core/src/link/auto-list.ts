/** TP's list of connections that make themselves (its `AutoConnect` setting), and which USB devices are flight controllers. */
import { autoVideoDefaults } from '../camera/auto.ts'

/** AutoConnect.cs ConnectionInfo, under its names: the setting is its JSON, which TP reads too. */
export interface AutoEntry {
  Label: string
  Enabled: boolean
  Port: number
  Protocol: 'Tcp' | 'Udp' | 'Serial'
  Format: 'MAVLink' | 'Video'
  Direction: 'Inbound' | 'Outbound'
  /** a host, for an outbound link; a pipeline, for video */
  ConfigString: string
}

const mavlink = (Label: string, Enabled: boolean, Port: number, Protocol: AutoEntry['Protocol'], Direction: AutoEntry['Direction'], ConfigString = ''): AutoEntry =>
  ({ Label, Enabled, Port, Protocol, Format: 'MAVLink', Direction, ConfigString })
/** AutoConnect.cs connectionInfos */
export const autoDefaults: readonly AutoEntry[] = [
  mavlink('Mavlink default port', true, 14550, 'Udp', 'Inbound'),
  mavlink('Mavlink alt port', true, 14551, 'Udp', 'Inbound'),
  mavlink('Mavlink sitl port', false, 5760, 'Tcp', 'Outbound', '127.0.0.1'),
  ...autoVideoDefaults.map((v): AutoEntry => ({
    Label: v.label, Enabled: v.enabled, Port: v.port, Protocol: v.inbound ? 'Udp' : 'Tcp', Format: 'Video', Direction: v.inbound ? 'Inbound' : 'Outbound', ConfigString: v.pipeline,
  })),
  mavlink('Serial', false, 57600, 'Serial', 'Outbound'),
]

/** .NET's StringEnumConverter writes the name and reads the number too. */
function oneOf<T extends string>(value: unknown, names: readonly T[]): T | undefined {
  if (typeof value === 'number') return names[value]
  return typeof value === 'string' ? names.find((n) => n.toLowerCase() === value.toLowerCase()) : undefined
}
/** The setting's list; the defaults when there is none or it can't be read. An entry that makes no sense is left out. */
export function parseAutoList(json: string): AutoEntry[] {
  if (!json.trim()) return [...autoDefaults]
  let list: unknown
  try {
    list = JSON.parse(json)
  } catch {
    return [...autoDefaults]
  }
  if (!Array.isArray(list)) return [...autoDefaults]
  return list.flatMap((e: Record<string, unknown> | null): AutoEntry[] => {
    const Protocol = oneOf(e?.['Protocol'], ['Tcp', 'Udp', 'Serial'])
    const Format = oneOf(e?.['Format'], ['MAVLink', 'Video'])
    const Direction = oneOf(e?.['Direction'], ['Inbound', 'Outbound'])
    const Port = Number(e?.['Port'])
    if (!e || !Protocol || !Format || !Direction || !Number.isInteger(Port) || Port < 1) return []
    return [{ Label: String(e['Label'] ?? ''), Enabled: e['Enabled'] !== false, Port, Protocol, Format, Direction, ConfigString: String(e['ConfigString'] ?? '') }]
  })
}

/** TP USBAutoConnect.IsArduPilotUSBDevice. 1209 ArduPilot, 2DAE Hex, 3162 Holybro, 26AC 3DR, 27AC CubePilot, 1FC9 NXP, 2341 Arduino. */
export function isFlightController({ vendorId = '', productId = '' }: { vendorId?: string | undefined; productId?: string | undefined }): boolean {
  const vid = vendorId.toUpperCase()
  return (vid === '0483' && productId.toUpperCase() === '5740') || ['1209', '2DAE', '3162', '26AC', '27AC', '1FC9', '2341'].includes(vid)
}
/**
 * The port to talk MAVLink on, of a board that has two. TP USBAutoConnect.FindArduPilotDevice: its first interface, or one
 * that says it is MAVLink, or the first in the list.
 */
export function findFlightController<T extends { vendorId?: string | undefined; productId?: string | undefined; description: string; interface?: number | undefined }>(ports: readonly T[]): T | undefined {
  const boards = ports.filter(isFlightController)
  return boards.find((p) => p.interface === 0 || /mavlink/i.test(p.description)) ?? boards[0]
}
