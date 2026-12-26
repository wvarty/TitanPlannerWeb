/** Answers for the built page: its files, the relay, and map tiles where they are given. Used by scripts/serve.ts and by the desktop app for joined devices. */
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import { extname, join, sep } from 'node:path'
import { relay } from './relay.ts'

// as the desktop app's main/protocols.ts, but for the maps and other servers that are asked directly, and vehicles by WebSocket
export const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' https: http: ws: wss:",
  "worker-src 'self' blob:", "media-src 'self' blob:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.stl': 'model/stl',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
}
export type TileSource = (provider: string, z: number, x: number, y: number) => Promise<{ data: Uint8Array; contentType: string } | null>
/** `tile`: for pages that have no service worker to ask, as those that came by http from another computer. */
export function pages(folder: string, tile?: TileSource, report?: (from: string, text: string) => void): RequestListener {
  // anybody on the network may send one: short, and only so many a minute
  let minute = 0, taken = 0
  const take = (q: IncomingMessage, r: ServerResponse) => {
    const now = Math.floor(Date.now() / 60_000)
    if (now !== minute) [minute, taken] = [now, 0]
    if (++taken > 60) return r.writeHead(429).end()
    let text = ''
    q.setEncoding('utf8').on('data', (d: string) => { if ((text += d).length > 4096) q.destroy() }).on('error', () => undefined).on('end', () => {
      // one line, and nothing that a terminal would obey
      report?.(q.socket.remoteAddress ?? '', text.replace(/\p{Cc}+/gu, ' ').slice(0, 2000))
      r.writeHead(204).end()
    })
  }
  return (q, r) => {
    if (relay(q, r)) return
    if (report && q.method === 'POST' && q.url === '/report') return take(q, r)
    void (async () => {
      const path = decodeURIComponent(new URL(q.url ?? '/', 'http://localhost').pathname)
      const [, provider, z, x, y] = /^\/tile\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(path) ?? []
      if (tile && provider) {
        const t = await tile(provider, Number(z), Number(x), Number(y)).catch(() => undefined)
        if (!t) return r.writeHead(t === null ? 404 : 502).end()
        return r.writeHead(200, { 'Content-Type': t.contentType, 'Cache-Control': 'max-age=86400' }).end(t.data)
      }
      const file = join(folder, path === '/' ? 'index.html' : path)
      const found = file.startsWith(folder + sep) ? await stat(file).catch(() => undefined) : undefined
      if (!found?.isFile()) return r.writeHead(404).end()
      r.writeHead(200, {
        'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': found.size, 'Content-Security-Policy': policy, 'X-Content-Type-Options': 'nosniff',
        // those names change with what is in them
        'Cache-Control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
      })
      if (q.method === 'HEAD') r.end()
      else createReadStream(file).on('error', () => r.destroy()).pipe(r)
    })().catch(() => r.headersSent ? r.destroy() : r.writeHead(400).end())
  }
}
