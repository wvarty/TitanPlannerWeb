// Serves what `build` made, with the relay, on this computer. `--host <address>` and `--port <n>` say where.
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { TileService } from '@tpn/services/tiles/tiles.ts'
import { pages, type TileSource } from './pages.ts'
import { dist } from './vite.ts'

export const serve = (folder: string, tile?: TileSource): Server => createServer(pages(folder, tile))
if (import.meta.main) {
  const { values: { host, port } } = parseArgs({ options: { host: { type: 'string', default: 'localhost' }, port: { type: 'string', default: process.env['PORT'] ?? '5180' } } })
  if (!(await stat(join(dist, 'index.html')).catch(() => undefined))) throw new Error('Nothing is built yet: run `corepack pnpm web:build` first')
  // a page that another device loads has no service worker, over http, and asks here for its map
  const tiles = new TileService(join(tmpdir(), 'titan-planner-web-tiles'), globalThis.fetch, new AbortController().signal)
  serve(dist, (...t) => tiles.tile(...t)).listen(Number(port), host, () => console.log(`Titan Planner Web: http://${host}:${port}/`))
}
