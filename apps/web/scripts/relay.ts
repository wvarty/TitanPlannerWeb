/** /relay/<host>/<path>: src/relay-hosts.ts */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { relayHosts, relayMark } from '../src/relay-hosts.ts'

const passed = ['content-type', 'content-length', 'last-modified', 'etag', 'cache-control', 'date']

/** The address a path stands for; undefined when it is for none of the servers that are relayed. */
export function relayTarget(path: string): URL | undefined {
  const [, host = '', rest = ''] = /^\/relay\/([^/?#]+)(\/[^#]*)$/.exec(path) ?? []
  return Object.hasOwn(relayHosts, host) ? new URL(`${relayHosts[host]}://${host}${rest}`) : undefined
}
/** True when it was a request for the relay, which has then been answered. */
export function relay(q: IncomingMessage, r: ServerResponse, fetch: typeof globalThis.fetch = globalThis.fetch): boolean {
  if (!q.url?.startsWith('/relay/')) return false
  void answer(q, r, fetch).catch((e: unknown) => {
    if (!r.headersSent) r.writeHead(502, { [relayMark]: '1', 'Content-Type': 'text/plain' }).end(e instanceof Error ? e.message : String(e))
    else r.destroy()
  })
  return true
}
async function answer(q: IncomingMessage, r: ServerResponse, fetch: typeof globalThis.fetch): Promise<void> {
  const target = relayTarget(q.url!)
  const refuse = (status: number) => void r.writeHead(status, { [relayMark]: '1' }).end()
  if (!target) return refuse(404)
  if (q.method !== 'GET' && q.method !== 'HEAD') return refuse(405)
  // only for this app's own pages, not for another site's in the same browser
  if (q.headers['sec-fetch-site'] !== undefined && q.headers['sec-fetch-site'] !== 'same-origin') return refuse(403)
  const gone = new AbortController()
  r.on('close', () => gone.abort())
  const from = await fetch(target, { method: q.method, signal: gone.signal, headers: { 'User-Agent': 'TitanPlanner/0.1', Accept: '*/*', 'Accept-Encoding': 'identity' } })
  const encoded = from.headers.has('content-encoding')
  const headers: Record<string, string> = { [relayMark]: '1' }
  for (const h of passed) {
    const v = from.headers.get(h)
    if (v !== null && !(encoded && h === 'content-length')) headers[h] = v
  }
  r.writeHead(from.status, headers)
  if (q.method === 'HEAD' || !from.body) return void r.end()
  await pipeline(Readable.fromWeb(from.body as Parameters<typeof Readable.fromWeb>[0]), r)
}
