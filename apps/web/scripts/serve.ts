// Serves what `build` made, with the relay, on this computer. `--host <address>` and `--port <n>` say where.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { extname, join, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { relay } from './relay.ts'
import { dist } from './vite.ts'

// as the desktop app's main/protocols.ts, but for the maps and other servers that are asked directly, and vehicles by WebSocket
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' https: http: ws: wss:",
  "worker-src 'self' blob:", "media-src 'self' blob:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.stl': 'model/stl',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
}
export function serve(folder: string): Server {
  return createServer((q, r) => {
    if (relay(q, r)) return
    void (async () => {
      const path = decodeURIComponent(new URL(q.url ?? '/', 'http://localhost').pathname)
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
  })
}
if (import.meta.main) {
  const { values: { host, port } } = parseArgs({ options: { host: { type: 'string', default: 'localhost' }, port: { type: 'string', default: process.env['PORT'] ?? '5180' } } })
  if (!(await stat(join(dist, 'index.html')).catch(() => undefined))) throw new Error('Nothing is built yet: run `corepack pnpm web:build` first')
  serve(dist).listen(Number(port), host, () => console.log(`Titan Planner Web: http://${host}:${port}/`))
}
