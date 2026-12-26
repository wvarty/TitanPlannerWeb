/** The link host in a worker: connections, vehicles, commands. apps/desktop/src/linkhost is the same for the desktop app. */
import '../shims/globals.ts'
import { listen, tell } from './scope.ts'
import { linkMethods, type LinkEvents } from '@tpn/core/api/link.ts'
import { LinkHost } from '@tpn/core/host/link-host.ts'
import { createClient } from '@tpn/core/rpc/index.ts'
import { portPair } from '@tpn/core/rpc/pair.ts'
import { nodeFeatures } from '@tpn/outputs'
import { debug } from '@tpn/outputs/debug.ts'
import { createLog } from '@tpn/outputs/telemetry-log.ts'
import { terrainWith } from '@tpn/outputs/terrain.ts'
import { Elevation } from '@tpn/services/elevation/elevation.ts'
import { connectFeature, createTransport, listSerialPorts, serialGate } from '@tpn/transports/index.ts'
import { dataDir, fileAt } from '../files.ts'
import { logFiles } from './download.ts'

const elevation = new Elevation(`${dataDir}/srtm`, fetch, new AbortController().signal, { memory: 64 * 1024 * 1024 })
const host = new LinkHost({
  createTransport, listSerialPorts, logFiles,
  createLog: (dir) => createLog(dir, (message) => console.error(message)),
  readFile: async (path) => new Uint8Array(await (await fileAt(path)).arrayBuffer()),
}, {
  ...nodeFeatures, debug,
  // a cell that is not here yet is fetched meanwhile, and the vehicle asks again
  terrain: terrainWith(async (lat, lng) => (await elevation.altitude(lat, lng, 'later'))?.alt ?? null),
  connect: connectFeature({ // the name src/host.ts gave this worker
  quiet: (globalThis as { name?: string }).name === 'link quiet' }),
})
const [toHost, hostEnd] = portPair()
host.attach(hostEnd)
createClient<typeof linkMethods, LinkEvents>(toHost).on('firmwareBusy', (flashing) => {
  serialGate.set('link', flashing)
  tell({ flashing })
})
listen((port) => void host.attach(port), (m) => {
  if ('flashing' in m) serialGate.set('services', m.flashing)
  else if ('configure' in m) elevation.cacheOnly = m.configure.offline === true
})
