/** The user's speech texts with the vehicle's values in them. TP Common.cs speechConversion. */
import { MAV_SEVERITY } from '../mavlink/generated/enums.ts'
import { unitMultiplier } from '../util/units.ts'
import type { CurrentState } from './current-state.ts'
import { fieldInfo } from './field-info.ts'

const fixed = (v: number, digits: number): string => v.toFixed(digits).replace(/^-(?=0(\.0*)?$)/, '')

/** TimeSpan.ToString: "01:02:03", "1.02:03:04" from a day on */
function timeSpan(seconds: number): string {
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0')
  const s = Math.trunc(seconds)
  const days = Math.trunc(s / 86400)
  return `${days ? `${days}.` : ''}${two((s % 86400) / 3600)}:${two((s % 3600) / 60)}:${two(s % 60)}`
}

/** "{mode}", "{alt}" and so on, and any other property by its name, in the display's units. */
export function speechConversion(cs: CurrentState, input: string): string {
  const { units } = cs.options
  const shown = (name: keyof CurrentState): number => (cs[name] as number) * unitMultiplier(units, fieldInfo[name]!.unit)
  const named: Record<string, () => string> = {
    wpn: () => (cs.wpno === 0 ? 'Home' : String(cs.wpno)),
    sysid: () => String(cs.vehicle.sysid),
    compid: () => String(cs.vehicle.compid),
    asp: () => fixed(shown('airspeed'), 0),
    alt: () => fixed(shown('alt'), 0),
    wpa: () => fixed(shown('targetalt'), 0),
    gsp: () => fixed(shown('groundspeed'), 0),
    mode: () => cs.mode,
    batv: () => fixed(cs.battery_voltage, 2),
    batp: () => fixed(cs.battery_remaining, 0),
    vsp: () => fixed(shown('verticalspeed'), 1),
    curr: () => fixed(cs.current, 1),
    hdop: () => fixed(cs.gpshdop, 2),
    satcount: () => fixed(cs.satcount, 0),
    rssi: () => fixed(cs.rssi, 0),
    disthome: () => fixed(shown('DistToHome'), 0),
    timeinair: () => timeSpan(cs.timeInAir),
    altunit: () => units.alt.name,
    speedunit: () => units.speed.name,
  }
  return input.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (Object.hasOwn(named, name)) return named[name]!()
    const info = Object.hasOwn(fieldInfo, name) ? fieldInfo[name]! : undefined
    if (!info) return whole
    const v = cs[name as keyof CurrentState] as unknown
    if (info.type === 'float') return fixed(shown(name as keyof CurrentState), 1)
    if (typeof v === 'boolean') return v ? 'True' : 'False'
    if (name === 'messageHighSeverity') return Object.entries(MAV_SEVERITY).find(([, n]) => n === v)?.[0] ?? String(v)
    if (info.type === 'date' || info.type === 'object') return whole
    return String(v)
  })
}
