import { z } from 'zod'
import { method } from '../rpc/index.ts'

export const debugMethods = {
  /** Writes every message received to the link process's console, for the Console window and the debug log. */
  'debug.mavlink': method(z.object({ on: z.boolean() })).returns<void>(),
} as const
