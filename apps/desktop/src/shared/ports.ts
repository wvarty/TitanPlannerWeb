import type { MessagePortMain } from 'electron'
import type { ServicesConfig } from '@tgcs/core/api/services-config.ts'
import type { Port } from '@tgcs/core/rpc/index.ts'

/** Electron's port as the rpc's. Messages wait in it until somebody listens. */
export function portOf(port: MessagePortMain): Port {
  return {
    // an explicit undefined throws: Electron wants an array or no argument. It can transfer ports only; anything else is copied.
    postMessage: (message, transfer) => (transfer?.length ? port.postMessage(message, transfer as MessagePortMain[]) : port.postMessage(message)),
    onMessage(cb) {
      const listener = (e: { data: unknown }) => cb(e.data)
      port.on('message', listener)
      port.start()
      return () => port.off('message', listener)
    },
  }
}

/** A host process to main, and main to the link host: a board or radio is being written to, or is no longer */
export interface FlashingMessage { flashing: boolean }

/** Main to the link host, with a port to the services: their video is for joined devices too */
export interface ServicesPort { services: true }

/** Main to the services process, besides the ports of the windows */
export type ToServices = TileRequest | { configure: ServicesConfig } | { stop: true }
/** Main asks the services process for a map tile over the process's own channel: tiles come back through `tile://`, not rpc. */
export interface TileRequest { tile: number; provider: string; z: number; x: number; y: number }
export interface Tile { type: string; bytes: Uint8Array }
export interface TileReply { tile: number; found?: Tile | null; error?: string }
