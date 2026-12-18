/** What the parameter pages need of the link host beyond params.* in link.ts. */
import { z } from 'zod'
import type { WriteOutcome } from '../params/write-by-name.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export const paramsMethods = {
  /**
   * Writes parameters the vehicle doesn't list, by name, in passes, as one can bring others into being. Cancel stops the
   * sending, and the answer says what was written until then. Only ArduPilot takes them.
   */
  'params.writeByName': method(z.object({ vehicle: z.string(), values: z.array(z.object({ name: z.string().min(1), value: z.number() })) }))
    .returns<WriteOutcome, Progress>(),
  /** How many the vehicle last said it has, and how many of them are here: they differ once an enable brought more in. */
  'params.counts': method(z.object({ vehicle: z.string() })).returns<{ reported: number; received: number }>(),
} as const
