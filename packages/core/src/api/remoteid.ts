/** Remote ID: the operator's identity and place, for a vehicle's transmitter. TP Plugins/OpenDroneID2. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import { endpoint, type OutputState, type Tone } from './outputs.ts'

const u8 = z.number().int().min(0).max(255)
export const remoteIdIdentity = z.object({ uasId: z.string(), uasIdType: u8, uaType: u8, operatorId: z.string(), operatorIdType: u8, selfIdType: u8, selfId: z.string() })
export interface RemoteIdState {
  /** a transmitter has been heard on a connected vehicle, and is told who flies it */
  found: boolean
  comms: { text: string; tone: Tone }
  arm: { text: string; tone: Tone }
  gps: { connected: boolean; text: string; tone: Tone; fix?: OutputState['gps']; altEllipsoid?: number }
  /** all of it in one word or so, for the map */
  status: { text: string; tone: Tone }
  emergency: boolean
}
export const remoteIdMethods = {
  'remoteid.identity': method(remoteIdIdentity).returns<void>(),
  'remoteid.gps': method(z.object({ from: endpoint.nullable() })).returns<void>(),
  'remoteid.emergency': method(z.object({ on: z.boolean() })).returns<void>(),
  'remoteid.state': method(z.object({})).returns<RemoteIdState>(),
  /** The last lines from the GPS, newest last: those with `used` gave the position. */
  'remoteid.lines': method(z.object({})).returns<{ time: number; text: string; used: boolean }[]>(),
} as const
export interface RemoteIdEvents { remoteid: RemoteIdState }
