import { MAV_GENERATOR_STATUS_FLAG } from '@tgcs/core/mavlink/generated/enums.ts'
import type { Control, Plugin } from '../api.ts'

export interface GeneratorStatus { status: bigint | number; generator_speed: number; load_current: number; bus_voltage: number; runtime: number; time_until_maintenance: number }
/** GENERATOR_STATUS, https://mavlink.io/en/messages/common.html#GENERATOR_STATUS: NaN, 65535 and INT32_MAX stand for "not known", which TP shows as numbers. */
export function generatorPanel(g: GeneratorStatus): Control[] {
  const bits = BigInt(g.status)
  const flags = Object.entries(MAV_GENERATOR_STATUS_FLAG).filter(([, bit]) => (bits & BigInt(bit)) !== 0n).map(([name]) => name.toLowerCase().replaceAll('_', ' '))
  const number = (v: number, text: (v: number) => string) => (Number.isFinite(v) ? text(v) : '---')
  const two = (n: number) => String(n).padStart(2, '0')
  return [
    { type: 'gauge', label: 'Rate', value: g.generator_speed === 65535 ? 0 : g.generator_speed / 1000, min: 0, max: 15, unit: 'krpm' },
    { type: 'value', label: 'Run Status', value: flags.join(', ') || '---', tone: flags.some((f) => /fault|overtemp|inhibited/.test(f)) ? 'bad' : flags.some((f) => /warning|maintenance/.test(f)) ? 'caution' : undefined },
    { type: 'value', label: 'Voltage', value: number(g.bus_voltage, (v) => `${v.toFixed(1)} V`) },
    { type: 'value', label: 'Power', value: number(g.load_current * g.bus_voltage, (v) => `${v.toFixed(0)} W`) },
    { type: 'value', label: 'Run Time', value: g.runtime === 0xffffffff ? '---' : `${Math.floor(g.runtime / 3600)}:${two(Math.floor(g.runtime / 60) % 60)}` },
    { type: 'value', label: 'Next Maint', value: g.time_until_maintenance === 0x7fffffff ? '---' : `${Math.trunc(g.time_until_maintenance / 3600)} h`, tone: g.time_until_maintenance < 0 ? 'bad' : undefined },
  ]
}
/** TP Plugins/generator.cs. The tab comes with the first GENERATOR_STATUS, as TP's panel does. */
export const manifest = { name: 'generator', version: '0.11', author: 'Michael Oborne', permissions: ['vehicle.read' as const], settings: [] }
export const plugin: Plugin = {
  loaded(host) {
    let panel: ReturnType<typeof host.ui.addTab> | undefined
    let last = 0
    host.mavlink.subscribe(['GENERATOR_STATUS'], ({ data, vehicle }) => {
      if (vehicle.key !== host.vehicle?.key || Date.now() - last < 200) return
      last = Date.now()
      panel ??= host.ui.addTab('generator', 'Generator')
      panel.set(generatorPanel(data as unknown as GeneratorStatus))
    })
    host.onVehicle(() => {
      panel?.remove()
      panel = undefined
    })
  },
}
