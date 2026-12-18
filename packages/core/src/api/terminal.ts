/** SETUP's Terminal and Script REPL. TP ConfigTerminal.cs, ConfigREPL.cs, ExtLibs/ArduPilot/AP_REPL.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import { transportSpec, type CommandResult } from './link.ts'

export const terminalMethods = {
  /** `shell`: the vehicle's own (NSH), over its link. `port`: what is on a port. What comes is progress, until it is canceled; it rejects when the port is lost. */
  'terminal.open': method(z.object({ way: z.discriminatedUnion('kind', [z.object({ kind: z.literal('shell'), vehicle: z.string() }), z.object({ kind: z.literal('port'), transport: z.lazy(() => transportSpec) })]) })).returns<void, string>(),
  'terminal.write': method(z.object({ text: z.string() })).returns<void>(),
  /** Has the vehicle's scripting start its prompt. What it says is progress, until it is canceled. */
  'repl.open': method(z.object({ vehicle: z.string() })).returns<CommandResult, string>(),
  'repl.write': method(z.object({ text: z.string() })).returns<void>(),
} as const
