/** Telling several vehicles the same, and what each of them answered. */
import { create } from 'zustand'
import type { CommandResult, VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { link, readAboveHome, readField, vehicleName } from '../../stores/index.ts'

export interface Said { text: string; state: 'sending' | 'ok' | 'bad' }
export const useSaid = create<{ said: Readonly<Record<VehicleKey, Said>> }>(() => ({ said: {} }))
const say = (key: VehicleKey, text: string, state: Said['state']) => useSaid.setState(({ said }) => ({ said: { ...said, [key]: { text, state } } }))

/** the autopilots, as TP SwarmControl lists them */
export const inSwarm = (v: VehicleInfo): boolean => v.compid === 1 && !v.canNode
export const nameWithId = (v: VehicleInfo): string => `${vehicleName(v)} ${v.sysid}`
export const answer = (r: CommandResult): string | undefined => (r.outcome === 'accepted' || r.outcome === 'sent' ? undefined : r.outcome === 'timeout' ? 'No answer' : r.text || 'Refused')

/** One step for each vehicle, all at once; gives those that did it. Steps of a list run one after the other, and end at the first one refused. */
export async function each(vehicles: readonly VehicleInfo[], name: string, steps: readonly ((v: VehicleInfo) => Promise<CommandResult>)[]): Promise<VehicleKey[]> {
  const done = await Promise.all(vehicles.map(async (v) => {
    say(v.key, `${name}…`, 'sending')
    for (const step of steps) {
      const refused = await step(v).then(answer, (e: unknown) => (e instanceof Error ? e.message : String(e)))
      if (refused === undefined) continue
      say(v.key, `${name}: ${refused}`, 'bad')
      return undefined
    }
    say(v.key, name, 'ok')
    return v.key
  }))
  return done.filter((k) => k !== undefined)
}
export const mode = (name: string) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.setMode', { vehicle: v.key, mode: name })
export const arm = (on: boolean) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.arm', { vehicle: v.key, arm: on, force: false })
export const takeoff = (alt: number) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, alt], requireAck: true })
/** Those that fly, for the questions before something that ends that. */
export const flying = (vehicles: readonly VehicleInfo[]): VehicleInfo[] => vehicles.filter((v) => readField<boolean>('armed', v.key) && readAboveHome(v.key) > 2)
