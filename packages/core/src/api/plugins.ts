import { z } from 'zod'
import { method } from '../rpc/index.ts'

/** What plugins send to a vehicle beside its commands. host/plugins.ts */
export const pluginLinkMethods = {
  /** One message by its name, its fields as in the definition; one left out is 0 */
  'vehicle.sendMessage': method(z.object({ vehicle: z.string(), name: z.string(), fields: z.record(z.string(), z.unknown()) })).returns<void>(),
} as const
/** A folder of {data}/plugins. */
export interface PluginFolder {
  folder: string
  /** plugin.json as it was read, or why it could not be */
  manifest?: unknown
  error?: string | undefined
}
export const pluginServicesMethods = {
  'plugins.list': method(z.object({})).returns<{ path: string; folders: PluginFolder[] }>(),
} as const
