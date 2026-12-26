/** The services in a worker: tiles, elevation, logs, firmware. apps/desktop/src/services is the same for the desktop app. */
import '../shims/globals.ts'
import { listen, tell } from './scope.ts'
import type { servicesMethods, ServicesEvents } from '@tgcs/core/api/services.ts'
import { createClient } from '@tgcs/core/rpc/index.ts'
import { portPair } from '@tgcs/core/rpc/pair.ts'
import { ServicesHost } from '@tgcs/services/index.ts'
import { dataDir } from '../files.ts'
import type { TileAnswer } from '../messages.ts'

// a page that came by http is a joined phone's, whose files are in memory as well: it keeps less of the ground's heights
const host = new ServicesHost({ dataDir, logDir: `${dataDir}/logs`, ...(!isSecureContext && { gridMemory: 64 * 1024 * 1024 }) })
const [toHost, hostEnd] = portPair()
const own = createClient<typeof servicesMethods, ServicesEvents>(toHost)
host.attach(hostEnd)
own.on('firmwareBusy', (flashing) => tell({ flashing }))
let configured: Promise<unknown> = Promise.resolve()

listen((port) => void host.attach(port), (m, port) => {
  if ('configure' in m) configured = configured.then(() => own.call('services.configure', m.configure)).catch((e: unknown) => console.error('The services were not configured', e))
  else if ('tile' in m) {
    const { provider, z, x, y } = m.tile
    const answer = (a: TileAnswer) => port?.postMessage(a)
    // CacheOnly holds from the first tile on
    configured.then(() => host.tile(provider, z, x, y)).then(
      (t) => answer(t ? { type: t.contentType, bytes: t.data } : { status: 404 }),
      (e: unknown) => answer({ status: 502, error: String(e) }),
    )
  }
})
