/** The serial ports. TP ConfigSerial.cs. */
import type { ParamValues, Write } from './types.ts'

export interface SerialRule { PresetBaudRate: number; PresetOptionsByte: number; Comment: string }
export type SerialRules = Readonly<Record<string, SerialRule>>
/** The numbers of the ports that can be set; TP reads one digit, so it has none over 9. SERIAL0 is USB. */
export function portsOf(names: Iterable<string>): number[] {
  return [...names].flatMap((n) => { const m = /^SERIAL(\d+)_BAUD$/.exec(n); return m && m[1] !== '0' ? [Number(m[1])] : [] }).sort((a, b) => a - b)
}
/** A line for each port, such as "SERIAL1 UART2 TX*= ...", or "SERIAL1 TX= ..." on a simulated vehicle, which has no UARTs. */
export function parseUarts(text: string): Map<number, string> {
  return new Map(text.split('\n').flatMap((line): [number, string][] => {
    const [port, name] = line.trim().split(/\s+/)
    const n = /^SERIAL(\d+)$/.exec(port ?? '')
    return n && n[1] !== '0' && name && !name.startsWith('TX') ? [[Number(n[1]), name]] : []
  }))
}
/** A speed that isn't in the list, as ArduPilot takes it: in thousands up to 2000. */
export const speedText = (baud: number): string => `${baud > 2000 ? baud : baud * 1000}`
/** What a protocol that was just chosen wants the port's speed and options to be. */
export function applyRule(rules: SerialRules, p: ParamValues, port: number, protocol: number, speeds: readonly number[]): { writes: Write[]; changed: string[]; comment: string } {
  const rule = rules[`${protocol}`]
  const writes: Write[] = [], changed: string[] = []
  const set = (what: string, name: string, value: number) => {
    if (p.has(name) && p.get(name)!.value !== value) {
      writes.push({ name, value })
      changed.push(what)
    }
  }
  if (rule && rule.PresetBaudRate > -1 && speeds.includes(rule.PresetBaudRate)) set('speed', `SERIAL${port}_BAUD`, rule.PresetBaudRate)
  if (rule && rule.PresetOptionsByte > -1) set('options', `SERIAL${port}_OPTIONS`, rule.PresetOptionsByte)
  return { writes, changed, comment: rule?.Comment ?? '' }
}
/** MAVLink1, MAVLink2 and MAVLink High Latency */
export const mavlinkPorts = (p: ParamValues, ports: readonly number[]): number => ports.filter((n) => [1, 2, 43].includes(p.get(`SERIAL${n}_PROTOCOL`)?.value ?? 0)).length
export const crowded = (count: number): string | undefined => count < 4 ? undefined
  : `${count + 1} ports are set to MAVLink, counting USB. Boards with 1 MB of flash can have 5 at most, and larger ones 8 from ArduPilot 4.6 on.`
