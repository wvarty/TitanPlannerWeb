/** What the DroneCAN page and its inspector share. */
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import type { CanLogLine, CanNodeState, CanState } from '@tgcs/core/api/dronecan.ts'
import { useEffect } from 'react'
import { create } from 'zustand'
import { link, services, useVehicles, vehicleName } from '../../../stores/index.ts'

/** a node says how it is once a second: one that hasn't for this long has gone, or doesn't get through */
export const SILENT = 5000
const closed: CanState = { state: 'closed', text: '', own: 127, nodes: [], filter: null, gps: null, log: '' }
export const useCan = create<{ can: CanState; log: CanLogLine[]; picked: number | undefined; newer: Record<number, string>; /** whose bus it is, by MAVLink */ of: VehicleKey | undefined }>(() => ({ can: closed, log: [], picked: undefined, newer: {}, of: undefined }))

/** The vehicle the nodes are on, when it isn't the one that is selected. */
export function elsewhere(of = useCan.getState().of, selected = useVehicles.getState().selected): string | undefined {
  const v = of === undefined || of === selected ? undefined : useVehicles.getState().vehicles[of]
  return v && `${vehicleName(v)} ${v.sysid}`
}
export const nodeText = (node: number): string => `node ${node}${elsewhere() ? ` of ${elsewhere()}` : ''}`

let users = 0, off: (() => void) | undefined
export function useCanState(): CanState {
  useEffect(() => {
    if (users++ === 0) {
      const offs = [link.on('dronecan', (can) => useCan.setState({ can })), link.on('dronecanLog', (l) => useCan.setState((s) => ({ log: [l, ...s.log].slice(0, 100) })))]
      off = () => offs.forEach((f) => f())
    }
    link.call('dronecan.status', {}).then((can) => useCan.setState({ can }), () => undefined)
    return () => {
      if (--users === 0) off?.()
    }
  }, [])
  return useCan((s) => s.can)
}
export const health = (n: CanNodeState): [string, string] => (['OK', 'Warning', 'Error', 'Critical'] as const).map((t, i): [string, string] => [t, ['gn', 'yl', 'rd', 'rd'][i]!])[n.health] ?? ['Critical', 'rd']
export function mode(n: CanNodeState): [string, string] {
  if (n.silent > SILENT) return [`Silent for ${lasting(n.silent / 1000)}`, 'yl']
  return ({ 0: ['Operational', 'gn'], 1: ['Starting', 'yl'], 2: ['Maintenance', 'yl'], 3: ['Updating', 'ac'], 7: ['Offline', 'rd'] } as Record<number, [string, string]>)[n.mode] ?? [`Mode ${n.mode}`, 'yl']
}
export function lasting(seconds: number): string {
  const s = Math.floor(seconds), two = (n: number) => String(n).padStart(2, '0')
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60
  return `${d ? `${d} d ` : ''}${d || h ? `${h}:${two(m)}` : m}:${two(s % 60)}`
}
/** What it has, for the search for firmware. */
export const firmwareOf = (n: CanNodeState) => ({ name: n.info!.name, major: n.info!.softwareMajor, minor: n.info!.softwareMinor, ...(n.info!.commit && { commit: n.info!.commit }) })
export async function checkForUpdate(n: CanNodeState): Promise<void> {
  const r = await services.call('firmware.canNewer', firmwareOf(n)).catch(() => null)
  if (r) useCan.setState((s) => ({ newer: { ...s.newer, [n.id]: r.version } }))
}
