/** A shell on a companion computer, over SSH. TP Utilities/SSHTerminal.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

const size = { columns: z.number().int().min(2).max(1000), rows: z.number().int().min(1).max(1000) }
export const sshMethods = {
  /**
   * Opens a shell and stays until it ends or this is canceled. `key`: the computer's, before the password is sent; `data`: what it says.
   * With a `hostKey` another one is refused (KEY_CHANGED of services-ssh-logs.ts).
   */
  'ssh.open': method(z.object({ id: z.string().min(1), host: z.string().min(1), port: z.number().int().min(1).max(65_535), user: z.string().min(1), password: z.string(), hostKey: z.string().optional(), ...size }))
    .returns<void, { key: string } | { data: Uint8Array }>(),
  'ssh.write': method(z.object({ id: z.string(), data: z.string() })).returns<void>(),
  'ssh.size': method(z.object({ id: z.string(), ...size })).returns<void>(),
} as const
