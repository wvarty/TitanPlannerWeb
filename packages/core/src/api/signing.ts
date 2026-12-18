/** MAVLink 2 signing: the keys, and which of them a vehicle uses. TP Controls/AuthKeys.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

const dataDir = z.string()
export interface SigningState {
  /** `key` as TP shows it: in base64 */
  keys: { name: string; key: string }[]
  /** why they couldn't be read; nothing is written over them then */
  problem?: string | undefined
}
export interface VehicleSigning {
  signing: boolean
  /** the name of the key in use; null when it isn't one of ours */
  key: string | null
  /** signed messages received */
  received: number
}
export const signingMethods = {
  /** Reads the keys from the app's folder, and tries them on signed links from then on. */
  'signing.load': method(z.object({ dataDir })).returns<SigningState>(),
  'signing.add': method(z.object({ name: z.string().trim().min(1), passphrase: z.string().min(1) })).returns<SigningState>(),
  'signing.remove': method(z.object({ name: z.string() })).returns<SigningState>(),
  /** Keeps a file that can't be read under another name, and starts again without keys. */
  'signing.setAside': method(z.object({})).returns<SigningState & { movedTo: string }>(),
  /** Titan Planner's authkeys.xml or authkeys.xml.v1 of this computer */
  'signing.import': method(z.object({ path: z.string() })).returns<SigningState & { added: number }>(),
  /** Sets the vehicle up to sign with a key; without one it stops signing. Resolves once it answers so. */
  'signing.use': method(z.object({ vehicle: z.string(), name: z.string().nullable() })).returns<void>(),
  'signing.vehicle': method(z.object({ vehicle: z.string() })).returns<VehicleSigning>(),
} as const
