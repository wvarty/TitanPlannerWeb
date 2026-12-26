import type { servicesMethods, ServicesEvents } from '@tgcs/core/api/services.ts'
import type { ServicesConfig } from '@tgcs/core/api/services-config.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { portPair } from '@tgcs/core/rpc/pair.ts'
import { ServicesHost } from '@tgcs/services/index.ts'
import type { Tile } from '../shared/ports.ts'

// main starts this process with the folders: TP's data and log directories
const [dataDir, logDir, resourcesDir] = process.argv.slice(2)
if (!dataDir || !logDir) throw new Error('The services need a data and a log folder')
const host = new ServicesHost({ dataDir, logDir, resourcesDir })

const [toHost, hostEnd] = portPair()
/** A client of the host in this process, for what main asks of it. */
const own = createClient<typeof servicesMethods, ServicesEvents>(toHost)
host.attach(hostEnd)
export const onFlashing = (cb: (busy: boolean) => void): (() => void) => own.on('firmwareBusy', cb)
let configured: Promise<unknown> = Promise.resolve()

/** Called once for each window, with that window's port. The services behind it are shared by all of them. */
export const startServices = (port: Port): { close(): void } => ({ close: host.attach(port) })

/** Main sends the settings first, and again when one changes. */
export function configure(config: ServicesConfig): void {
  configured = configured.then(() => own.call('services.configure', config)).catch((e: unknown) => console.error('The services were not configured', e))
}

/** What `tile://{provider}/{z}/{x}/{y}` answers with; null when the provider has no such tile. */
export async function getTile(provider: string, z: number, x: number, y: number): Promise<Tile | null> {
  await configured // CacheOnly holds from the first tile on
  const tile = await host.tile(provider, z, x, y)
  return tile && { type: tile.contentType, bytes: tile.data }
}

/** Ends the simulator and the downloads. */
export const stop = (): Promise<void> => host.stop()
