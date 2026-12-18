import { z } from 'zod'
import { method } from '../rpc/index.ts'

export interface UpdateCheck {
  /** "Running 0.2.0. This is the latest release." */
  running: string
  /** one that can be had */
  offered?: { version: string; dev: boolean; changes: string[]; page: string } | undefined
}
export interface ImportOffer { folder: string; settings: number; profiles: string[] }
export interface ImportResult { settings: number; profiles: string[]; files: number; failed: number }
export interface ImportProgress { text: string; percent: number }

export const platformMethods = {
  /** Asks the release host. Rejects when it can't be reached, or when the build has no address to ask. */
  'update.check': method(z.object({ dev: z.boolean() })).returns<UpdateCheck>(),
  /** Gets the one the last check offered, and checks it. `install` is false when this copy can't replace itself: its folder is shown. */
  'update.download': method(z.object({})).returns<{ install: boolean; file: string }, ImportProgress>(),
  /** Closes the app, puts the new one in its place and starts it. */
  'update.install': method(z.object({})).returns<void>(),
  /** Titan Planner's settings on this computer, until they were imported or declined. */
  'import.offer': method(z.object({})).returns<ImportOffer | null>(),
  /** What is in a folder the person chose. */
  'import.look': method(z.object({ folder: z.string() })).returns<ImportOffer>(),
  'import.run': method(z.object({ folder: z.string() })).returns<ImportResult, ImportProgress>(),
  'import.decline': method(z.object({})).returns<void>(),
  /** A vehicle is armed: the screen stays on. */
  'app.stayAwake': method(z.object({ on: z.boolean() })).returns<void>(),
} as const
