/** Dataflash logs from a companion computer (APSync) over SSH's file transfer. TP Log/LogDownloadscp.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

const place = z.object({
  host: z.string().min(1), port: z.number().int().min(1).max(65_535), user: z.string().min(1), password: z.string(), folder: z.string().min(1),
  /** what the computer's key was the last time; another one is refused, before the password is sent */
  hostKey: z.string().optional(),
})
export type SshPlace = z.infer<typeof place>
export interface SshLog { name: string; size: number; /** ms since 1970 */ modified: number }
export const sshLogsMethods = {
  /** The .bin files of the folder, newest first, and the key to expect from now on ("SHA256:..."). */
  'sshLogs.list': method(place).returns<{ hostKey: string; logs: SshLog[] }, Progress>(),
  /** Into the log folder, each named after its first GPS fix as TP does. Stopped, the one that was coming goes and those before it stay. */
  'sshLogs.download': method(place.extend({ logs: z.array(z.object({ name: z.string().min(1), size: z.number() })).min(1) })).returns<{ files: string[] }, Progress>(),
  /** Deletes these on the computer, only from a press that was asked about. It stops at the first that can't be. */
  'sshLogs.erase': method(place.extend({ names: z.array(z.string().min(1)).min(1) })).returns<void, Progress>(),
} as const
/** What the host's key is refused with: the interface asks then. */
export const KEY_CHANGED = 'The key of this computer is not the one it had before'
