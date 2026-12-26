import { linkMethods, type LinkEvents } from '@tgcs/core/api/link.ts'
import { LinkHost } from '@tgcs/core/host/link-host.ts'
import { createClient, type Port } from '@tgcs/core/rpc/index.ts'
import { portPair } from '@tgcs/core/rpc/pair.ts'
import { nodeFeatures } from '@tgcs/outputs'
import { debug } from '@tgcs/outputs/debug.ts'
import { shareWith } from '@tgcs/outputs/share.ts'
import { relayVideo, type VideoClient } from '@tgcs/outputs/share-video.ts'
import { terrainWith } from '@tgcs/outputs/terrain.ts'
import { Elevation } from '@tgcs/services/elevation/elevation.ts'
import { TileService } from '@tgcs/services/tiles/tiles.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pages } from '../../../web/scripts/pages.ts'
import { connectFeature, serialGate } from '@tgcs/transports/index.ts'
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

/** The app's page for a phone's browser: built into the package, or by `web:build` in a checkout. */
function page() {
  const folder = [join(import.meta.dirname, 'web'), join(import.meta.dirname, '../../web/dist')].slice(process.env['TGCS_DEV_URL'] ? 1 : 0).find((f) => existsSync(join(f, 'index.html')))
  const [dataDir, mode] = process.argv.slice(2)
  if (!folder || !dataDir) return undefined
  // the same folder as the services', so that what was downloaded for offline use is there for a phone
  const tiles = new TileService(join(dataDir, 'tiles'), globalThis.fetch, new AbortController().signal)
  if (mode === 'offline') tiles.settings.offline = true
  return pages(folder, (...t) => tiles.tile(...t), (from, text) => console.warn(`Joined device ${from}: ${text}`))
}
/** The services process, for its video. Main gives a port to each one that starts. */
let services: VideoClient | undefined
const following = new Set<(c: VideoClient) => void>()
export function videoFrom(port: Port): void {
  const old = services, c: VideoClient = createClient(port)
  services = c
  old?.close()
  for (const cb of following) cb(c)
}
const sharing = shareWith({
  video: (port, busy) => relayVideo(port, {
    now: () => services,
    follow: (cb) => {
      following.add(cb)
      if (services) cb(services)
      return () => following.delete(cb)
    },
  }, busy),
  page,
  attach: (port) => host!.attach(port),
  file: process.argv[2] && join(process.argv[2], 'joined-devices.json'),
  // the tests run beside the real app
  ...(process.env['TGCS_TEST'] === '1' && { port: 0 }),
})

function start(): LinkHost {
  const heights = ground()
  const h = new LinkHost(nodePlatform((message) => { console.error(message) }), {
    ...nodeFeatures, debug, share: sharing.feature,
    ...(heights && { terrain: terrainWith(heights) }),
    // the tests must not find the real aircraft beside them
    connect: connectFeature({ quiet: process.env['TGCS_TEST'] === '1', discover: process.env['TGCS_DISCOVER'] === '1' }),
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
  return { close: host.attach(sharing.local(port)) }
}

/** Closes the links and their logs. */
export const stopLinkHost = async (): Promise<void> => host?.stop()
