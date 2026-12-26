/** Phones and tablets joined to this laptop: they see its vehicles, and one of them at a time may command them. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Role } from '../share/session.ts'

export interface SharedDevice { id: string; name: string; connected: boolean; role: Role; /** it asks for control */ asks: boolean }
export interface ShareState {
  on: boolean
  /** what the code on the screen says, for one device: it works once */
  link?: string
  /** the same on both screens */
  words?: string
  devices: SharedDevice[]
  /** the device that has control; without one the laptop has it */
  controller?: string
}
const device = z.object({ device: z.string() })
export const shareMethods = {
  'share.state': method(z.object({})).returns<ShareState>(),
  /** off until a person turns it on, and again after a restart */
  'share.start': method(z.object({ name: z.string().max(60) })).returns<ShareState>(),
  'share.stop': method(z.object({})).returns<void>(),
  /** ends its key: it has to read a new code */
  'share.remove': method(device).returns<void>(),
  'share.handOver': method(device).returns<void>(),
  'share.refuse': method(device).returns<void>(),
  /** what a joined device shows for a dashboard, from now on */
  'share.dashboard': method(z.object({ tiles: z.string().max(200_000) })).returns<void>(),
  'share.takeBack': method(z.object({})).returns<void>(),
} as const
export interface ShareEvents { share: ShareState }
