import { linkMethods, type LinkEvents } from '@tpn/core/api/link.ts'
import { LinkHost } from '@tpn/core/host/link-host.ts'
import { createClient, type Port } from '@tpn/core/rpc/index.ts'
import { portPair } from '@tpn/core/rpc/pair.ts'
import { nodeFeatures } from '@tpn/outputs'
import { debug } from '@tpn/outputs/debug.ts'
import { terrainWith } from '@tpn/outputs/terrain.ts'
import { Elevation } from '@tpn/services/elevation/elevation.ts'
import { join } from 'node:path'
import { connectFeature, serialGate } from '@tpn/transports/index.ts'
import { nodePlatform } from './platform.ts'

export type { LinkEvents }
let host: LinkHost | undefined
/** This process began or ended writing to a radio. */
export const own: { onFlashing?: (busy: boolean) => void } = {}
/** The services process did. */
export const servicesFlash = (busy: boolean): void => serialGate.set('services', busy)

/** The ground for vehicles that ask for it: the same folder as the services', so a cell either downloads is there for both. */
function ground(): ((lat: number, lng: number) => Promise<number | null>) | undefined {
  const [dataDir, mode] = process.argv.slice(2)
  if (!dataDir) return undefined
  const elevation = new Elevation(join(dataDir, 'srtm'), globalThis.fetch, new AbortController().signal, { memory: 64 * 1024 * 1024 })
  elevation.cacheOnly = mode === 'offline'
  // TP srtm.getAltitude: a cell that is not here yet is fetched meanwhile, and the vehicle asks again
  return async (lat, lng) => (await elevation.altitude(lat, lng, 'later'))?.alt ?? null
}

function start(): LinkHost {
  const heights = ground()
  const h = new LinkHost(nodePlatform((message) => { console.error(message) }), {
    ...nodeFeatures, debug,
    ...(heights && { terrain: terrainWith(heights) }),
    // the tests must not find the real aircraft beside them
    connect: connectFeature({ quiet: process.env['TPN_TEST'] === '1', discover: process.env['TPN_DISCOVER'] === '1' }),
  })
  const [toHost, hostEnd] = portPair()
  h.attach(hostEnd)
  createClient<typeof linkMethods, LinkEvents>(toHost).on('firmwareBusy', (busy) => {
    serialGate.set('link', busy)
    own.onFlashing?.(busy)
  })
  return h
}

/** Called once for each window, with that window's port. The links and vehicles are shared by all of them. */
export function startLinkHost(port: Port): { close(): void } {
  host ??= start()
  return { close: host.attach(port) }
}

/** Closes the links and their logs. */
export const stopLinkHost = async (): Promise<void> => host?.stop()
