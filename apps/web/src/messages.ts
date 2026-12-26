import type { ServicesConfig } from '@tgcs/core/api/services-config.ts'
import type { LogLine } from '@tgcs/core/api/desktop.ts'
import type { Picked } from './files.ts'

/** The page to a worker. `port`: a window's, for the worker to serve; the port comes along with it. */
export type ToWorker =
  | { port: true }
  | { mount: string; entries: [string, Picked][] }
  /** the other worker writes to a board or radio, or no longer does */
  | { flashing: boolean }
  | { configure: ServicesConfig }
  /** answered by the port that comes along with it, with a TileAnswer */
  | { tile: { provider: string; z: number; x: number; y: number } }
export type FromWorker = { flashing: boolean } | { log: Omit<LogLine, 'time' | 'source'> } | { mounted: string } | { ready: true }
export type TileAnswer = { type: string; bytes: Uint8Array } | { status: 404 | 502; error?: string }
