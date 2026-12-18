import type { MessagePortMain } from 'electron'
import type { servicesMethods } from '@tpn/core/api/services.ts'
import type { ParamsOf, Port } from '@tpn/core/rpc/index.ts'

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

/** Two ends in one process, for a client of the host it is in. */
export function portPair(): [Port, Port] {
  const [a, b] = [new Set<(m: unknown) => void>(), new Set<(m: unknown) => void>()]
  const end = (send: typeof a, receive: typeof a): Port => ({
    postMessage: (m) => {
      for (const cb of send) cb(m)
    },
    onMessage: (cb) => {
      receive.add(cb)
      return () => receive.delete(cb)
    },
  })
  return [end(a, b), end(b, a)]
}
/** A host process to main, and main to the link host: a board or radio is being written to, or is no longer */
export interface FlashingMessage { flashing: boolean }

export type ServicesConfig = ParamsOf<(typeof servicesMethods)['services.configure']>
/** Main to the services process, besides the ports of the windows */
export type ToServices = TileRequest | { configure: ServicesConfig } | { stop: true }
/** Main asks the services process for a map tile over the process's own channel: tiles come back through `tile://`, not rpc. */
export interface TileRequest { tile: number; provider: string; z: number; x: number; y: number }
export interface Tile { type: string; bytes: Uint8Array }
export interface TileReply { tile: number; found?: Tile | null; error?: string }
