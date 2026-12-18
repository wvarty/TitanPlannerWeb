/** The battery monitors. TP ConfigBatteryMonitoring.cs, BatteryCard.cs. */
import type { ParamValues, Write } from './types.ts'

const VOLTAGE_ONLY = 3, VOLTAGE_AND_CURRENT = 4, DRONECAN = 8, FUEL_LEVEL = 24, SYNTHETIC_CURRENT = 25, CURRENT_ONLY = 31
export const MOST_BATTERIES = 9
export interface PowerModule { name: string; divider: number; amps: number }
export const powerModules: readonly PowerModule[] = ([
  ['Other', 0, 0], ['AttoPilot 45A', 4.127115, 13.6612], ['AttoPilot 90A', 15.70105, 27.3224], ['AttoPilot 180A', 15.70105, 54.64481], ['3DR Power Module', 10.10101, 18.0018], ['3DR 4 in 1 ESC', 12.02, 17],
  ['3DR HV Power Module APM', 12.02, 24], ['Cube HV Power Module', 12.02, 39.877], ['CUAV HV PM', 18, 24], ['Holybro Power Module', 18.182, 36.364],
] as const).map(([name, divider, amps]) => ({ name, divider, amps }))
/** Each autopilot's first power port. */
export const powerPorts: readonly { name: string; voltage: number; current: number }[] = ([
  ['CUAV V5/Pixhawk4 or APM1', 0, 1], ['APM2 - 2.5 non 3DR', 1, 2], ['APM2.5+/ZealotF427 - 3DR Power Module', 13, 12], ['PX4', 100, 101], ['The Cube or Pixhawk', 2, 3], ['VR Brain 4.5 - 5', 10, 11], ['VR Micro Brain 5', 10, -1],
  ['VR Brain 4', 6, 7], ['Cube Orange', 14, 15], ['Durandal/ZealotH743', 16, 17], ['Pixhawk 6C/Pix32 v6', 8, 4],
] as const).map(([name, voltage, current]) => ({ name, voltage, current }))

export const prefixOf = (n: number): string => (n === 1 ? 'BATT_' : `BATT${n}_`)
export const monitorOf = (n: number): string => `${prefixOf(n)}MONITOR`
export const isOn = (p: ParamValues, n: number): boolean => (p.get(monitorOf(n))?.value ?? 0) !== 0
/** The first two, the others in use, and one more to turn on. */
export function batteriesOf(p: ParamValues): number[] {
  const all = Array.from({ length: MOST_BATTERIES }, (_, i) => i + 1)
  const last = all.findLast((n) => isOn(p, n)) ?? 0
  return all.slice(0, Math.max(2, last + 1)).filter((n) => p.has(monitorOf(n)))
}
/** The vehicle's names for a battery's settings: older firmware has others, and a monitor's own are only there while it is the one it started with. */
export interface BatteryNames { monitor: string; voltagePin?: string | undefined; currentPin?: string | undefined; divider?: string | undefined; amps?: string | undefined; multiplier?: string | undefined; capacity?: string | undefined; bus?: string | undefined; address?: string | undefined; maxAmps?: string | undefined; shunt?: string | undefined }
export function batteryNames(p: ParamValues, n: number): BatteryNames {
  const of = (...names: string[]) => names.map((s) => prefixOf(n) + s).find((s) => p.has(s))
  return {
    monitor: monitorOf(n), voltagePin: of('VOLT_PIN'), currentPin: of('CURR_PIN'),
    divider: n === 1 && p.has('VOLT_DIVIDER') ? 'VOLT_DIVIDER' : of('VOLT_MULT'), amps: n === 1 && p.has('AMP_PER_VOLT') ? 'AMP_PER_VOLT' : of('AMP_PERVOLT', 'AMP_PERVOL', 'AMP_PERVLT'),
    multiplier: of('CURR_MULT'), capacity: of('CAPACITY'), bus: of('I2C_BUS'), address: of('I2C_ADDR'), maxAmps: of('MAX_AMPS'), shunt: of('SHUNT'),
  }
}
export const readsVoltage = (monitor: number): boolean => [VOLTAGE_ONLY, VOLTAGE_AND_CURRENT, SYNTHETIC_CURRENT].includes(monitor)
export const readsCurrent = (monitor: number): boolean => [VOLTAGE_AND_CURRENT, CURRENT_ONLY].includes(monitor)
export const hasModule = (monitor: number): boolean => monitor === VOLTAGE_AND_CURRENT
export const hasAmps = (monitor: number): boolean => readsCurrent(monitor) || monitor === SYNTHETIC_CURRENT
export const isDroneCan = (monitor: number): boolean => monitor === DRONECAN
export const sendsItself = (monitor: number): boolean => monitor !== 0 && !readsVoltage(monitor) && !readsCurrent(monitor) && monitor !== FUEL_LEVEL

/** What an autopilot only takes as it starts. */
export const startNames = (p: ParamValues): string[] => Array.from({ length: MOST_BATTERIES }, (_, i) => batteryNames(p, i + 1)).flatMap((n) => [n.monitor, n.bus, n.address]).filter((n) => n !== undefined && p.has(n)) as string[]
/** The settings of a monitor come as the autopilot starts with it. */
export function missesSettings(p: ParamValues, n: number): boolean {
  const names = batteryNames(p, n), m = p.get(names.monitor)?.value ?? 0
  return m !== 0 && ((readsVoltage(m) && !names.voltagePin) || (readsCurrent(m) && !names.currentPin) || !names.capacity)
}
export const needsReboot = (p: ParamValues, n: number, started: ReadonlyMap<string, number>): boolean => isOn(p, n) &&
  (missesSettings(p, n) || [...started].some(([name, was]) => name.startsWith(prefixOf(n)) && (p.get(name)?.value ?? was) !== was))

/** Battery 1 lets go of its pins as it is turned off. */
export function setMonitor(p: ParamValues, n: number, monitor: number): Write[] {
  const { voltagePin, currentPin, monitor: name } = batteryNames(p, n)
  return [...(monitor === 0 && n === 1 ? [voltagePin, currentPin].flatMap((pin) => (pin ? [{ name: pin, value: -1 }] : [])) : []), { name, value: monitor }]
}
const same = (a: number, b: number) => Math.abs(a - b) < 1e-4
export const moduleOf = (divider: number, amps: number): number => Math.max(0, powerModules.findIndex((m, i) => i > 0 && same(m.divider, divider) && same(m.amps, amps)))
export const portOf = (voltage: number, current: number, monitor: number): number => powerPorts.findIndex((a) => a.voltage === voltage && (a.current === current || !readsCurrent(monitor)))
/** The factor goes up or down by as much as the reading is off. */
export const calibrated = (factor: number, measured: number, reading: number): number => (factor * measured) / reading

/** MAVLink has a hundredth under none for a current that isn't measured. `was`: whether it was unknown before; 0 tells nothing, as battery 1 has it by turns. */
export const isUnknownCurrent = (current: number, was: boolean): boolean => Math.abs(current + 0.01) < 1e-6 || (current === 0 && was)
export const currentText = (current: number, unknown: boolean): string => (unknown ? '–' : current.toFixed(Math.abs(current) < 10 ? 2 : 1))
/** None left is also what there is where the vehicle can't tell. */
export const remainingText = (left: number, usedMah: number): string => (left > 0 || (left === 0 && usedMah > 0) ? left.toFixed(0) : '–')
