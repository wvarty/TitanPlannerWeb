import { readFile } from 'node:fs/promises'
import { extname, join, relative, isAbsolute } from 'node:path'
import { protocol, session } from 'electron'
import type { Tile, TileReply, TileRequest } from '../shared/ports.ts'
import type { Host } from './hosts.ts'

export const devUrl = process.env['TGCS_DEV_URL']
/** Where the interface is served from: its own origin, so the pages share storage and nothing else is same-origin. */
export const origin = devUrl ? new URL(devUrl).origin : 'app://tgcs'

const policy = (dev: boolean) => [
  "default-src 'none'",
  `script-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
  `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
  "img-src 'self' data: blob: tile:",
  "font-src 'self'",
  // the statistics (packages/ui/src/analytics), which can be turned off
  `connect-src 'self' tile: https://us.i.posthog.com${dev ? ' ws://localhost:*' : ''}`,
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.stl': 'model/stl',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
}

/** Before the app is ready. `tile` is not a standard scheme: a standard one's host is lower-cased, and provider names are not. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
    { scheme: 'tile', privileges: { secure: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

/** `plugins`: the folder of the plugins, whose files a plugin's worker imports from /plugins/. */
export function serveApp(plugins: string): void {
  if (devUrl) {
    session.defaultSession.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, ({ responseHeaders }, done) =>
      done({ responseHeaders: { ...responseHeaders, 'Content-Security-Policy': [policy(true)] } }))
    return
  }
  const root = join(import.meta.dirname, 'renderer')
  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    const path = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)
    const from = path.startsWith('/plugins/') ? plugins : root
    const file = join(from, from === root ? path : path.slice('/plugins/'.length))
    const inside = relative(from, file)
    if (url.host !== 'tgcs' || inside.startsWith('..') || isAbsolute(inside)) return new Response(null, { status: 403 })
    try {
      return new Response(await readFile(file), {
        headers: {
          'Content-Type': types[extname(file)] ?? 'application/octet-stream',
          'Content-Security-Policy': policy(false),
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

/** `tile://{provider}/{z}/{x}/{y}`, answered by the services process. */
export function serveTiles(services: Host): { fail(): void } {
  const waiting = new Map<number, (r: Omit<TileReply, 'tile'>) => void>()
  let next = 1
  services.onMessage = (m) => {
    const { tile, ...reply } = m as TileReply
    waiting.get(tile)?.(reply)
    waiting.delete(tile)
  }
  const ask = (q: Omit<TileRequest, 'tile'>) => new Promise<Tile | null>((resolve, reject) => {
    if (!services.running) return reject(new Error('The services process is not running'))
    const tile = next++
    waiting.set(tile, ({ found, error }) => (error === undefined ? resolve(found ?? null) : reject(new Error(error))))
    services.send({ tile, ...q } satisfies TileRequest)
  })
  protocol.handle('tile', async (request) => {
    const headers = { 'Access-Control-Allow-Origin': origin }
    const [, provider, z, x, y] = /^tile:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(request.url) ?? []
    if (!provider) return new Response(null, { status: 400, headers })
    try {
      const tile = await ask({ provider: decodeURIComponent(provider), z: Number(z), x: Number(x), y: Number(y) })
      if (!tile) return new Response(null, { status: 404, headers })
      return new Response(new Uint8Array(tile.bytes), { headers: { ...headers, 'Content-Type': tile.type } })
    } catch (e) {
      return new Response(String(e), { status: 502, headers })
    }
  })
  return {
    /** the process died: what was asked of it will not be answered */
    fail() {
      for (const cb of waiting.values()) cb({ error: 'The services process stopped' })
      waiting.clear()
    },
  }
}
