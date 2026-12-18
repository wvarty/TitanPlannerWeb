/** SETUP's CubeID Update. TP ConfigCubeID.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export const cubeidMethods = {
  /** Sends a firmware to the CubeID (the Remote ID component, `vehicle`) over MAVLink. `slow`: this link's serial port runs at 57600 baud from now on. */
  'cubeid.update': method(z.object({ vehicle: z.string(), data: z.custom<Uint8Array>((v) => v instanceof Uint8Array && v.length > 0), slow: z.boolean() })).returns<void, Progress>(),
} as const
