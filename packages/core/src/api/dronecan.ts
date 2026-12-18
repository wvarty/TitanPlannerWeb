/** DroneCAN/UAVCAN: the nodes on a CAN bus. */
import { z } from 'zod'
import type { CanFile } from '../dronecan/files.ts'
import type { NodeInfo } from '../dronecan/node.ts'
import type { CanParam, CanParams } from '../dronecan/params.ts'
import { method } from '../rpc/index.ts'
import { transportSpec, type Progress, type TransportSpec } from './link.ts'

const node = z.number().int().min(1).max(127)
const bus = z.union([z.literal(1), z.literal(2)])
export const canWay = z.discriminatedUnion('kind', [
  /** the vehicle passes its bus on, beside everything else */
  z.object({ kind: z.literal('mavlink'), vehicle: z.string(), bus }),
  z.object({ kind: z.literal('slcan'), transport: z.lazy(() => transportSpec) }),
  /** AP_HAL's CAN over the network: 239.65.82.0 and .1. `adapter`: the address of the one to use here */
  z.object({ kind: z.literal('multicast'), bus, adapter: z.string() }),
])
export type CanWay = z.infer<typeof canWay>

export interface CanNodeState {
  id: number
  health: number
  mode: number
  /** s */
  uptime: number
  vendorStatus: number
  /** ms since it was heard */
  silent: number
  info: NodeInfo | null
  /** its own counts, where it sends them: for each CAN interface, and for its transfers */
  can: Record<number, Record<string, number>>
  transfers: Record<string, number> | null
}
export interface CanState {
  state: 'closed' | 'connecting' | 'open'
  /** why it closed, when it wasn't asked to */
  text: string
  /** this computer's id on the bus */
  own: number
  nodes: CanNodeState[]
  /** data type ids the vehicle passes on; null for all */
  filter: number[] | null
  /** a GPS that is reached over TCP */
  gps: { node: number | null; port: number; connected: boolean } | null
  log: string
}
export interface CanLogLine { at: number; node: number; level: number; source: string; text: string }
/** The last of its kind from a node, and how often it comes. */
export interface CanMessage { node: number; type: string; kind: 'message' | 'request' | 'response'; count: number; /** Hz */ rate: number; /** bytes */ size: number; data: unknown }

export const dronecanMethods = {
  'dronecan.status': method(z.object({})).returns<CanState>(),
  'dronecan.adapters': method(z.object({})).returns<{ name: string; address: string }[]>(),
  /** Sets an autopilot up for SLCAN on its USB port. Then its link has to be closed and `transport` opened with SLCAN; null when it has to be rebooted first. */
  'dronecan.prepareSlcan': method(z.object({ vehicle: z.string(), bus })).returns<{ transport: TransportSpec | null }>(),
  'dronecan.connect': method(z.object({ way: canWay, logDir: z.string().optional() })).returns<void, Progress>(),
  /** `exit`: an SLCAN port goes back to what it was */
  'dronecan.disconnect': method(z.object({ exit: z.boolean() })).returns<void>(),
  'dronecan.filter': method(z.object({ ids: z.array(z.number().int().min(0).max(65535)).nullable() })).returns<void>(),
  'dronecan.params': method(z.object({ node })).returns<CanParams, Progress>(),
  'dronecan.setParam': method(z.object({ node, name: z.string(), type: z.enum(['integer', 'real', 'boolean', 'string']), value: z.union([z.number(), z.string()]) })).returns<CanParam>(),
  /** Has the node keep its parameters over a restart. False when it says it couldn't. */
  'dronecan.saveParams': method(z.object({ node })).returns<boolean>(),
  'dronecan.restart': method(z.object({ node })).returns<boolean>(),
  'dronecan.update': method(z.object({ node, image: z.custom<Uint8Array>((v) => v instanceof Uint8Array && v.length > 0) })).returns<'sent' | 'same' | 'no answer', Progress>(),
  'dronecan.files': method(z.object({ node, directory: z.string() })).returns<CanFile[]>(),
  'dronecan.readFile': method(z.object({ node, path: z.string(), to: z.string() })).returns<{ size: number }, Progress>(),
  'dronecan.writeFile': method(z.object({ node, path: z.string(), from: z.string() })).returns<void, Progress>(),
  /** Has a program reach a GPS in a node through a TCP port of this computer. With `node` through its tunnel, as for a Here3+ or Here4; without, by RTCM messages. */
  'dronecan.gps': method(z.object({ port: z.number().int().min(1).max(65535), node: node.nullable(), baud: z.number().int().positive(), lock: z.boolean() })).returns<void>(),
  'dronecan.gpsStop': method(z.object({})).returns<void>(),
  /** Every kind of message on the bus, three times a second until it is canceled. */
  'dronecan.inspect': method(z.object({})).returns<void, CanMessage[]>(),
} as const
export interface DroneCanEvents {
  /** every second while it is open, and when it changes */
  dronecan: CanState
  dronecanLog: CanLogLine
}
