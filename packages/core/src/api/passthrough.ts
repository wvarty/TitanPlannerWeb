import { z } from 'zod'
import { method } from '../rpc/index.ts'

export const passthroughMethods = {
  /**
   * Passes a TCP port of this computer on to the vehicle's GPS, for the GPS maker's own program, until it is canceled.
   * `everywhere`: other computers may connect too.
   */
  'passthrough.run': method(z.object({ vehicle: z.string(), port: z.number().int().min(1).max(65535), everywhere: z.boolean().default(false) })).returns<void, { port: number; clients: number; toGps: number; fromGps: number }>(),
} as const
