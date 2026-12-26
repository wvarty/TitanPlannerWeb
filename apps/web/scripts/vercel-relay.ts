/** The relay as a function of Vercel's, for the hosted page: scripts/vercel.ts builds it. docs/adr/0018-vercel.md */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { relayMark } from '../src/relay-hosts.ts'
import { answer } from './relay.ts'

/** The ground's heights don't change: Vercel's own cache may keep them, and ArduPilot's server is asked less. */
const kept = (target: URL, status: number): Record<string, string> =>
  target.hostname === 'terrain.ardupilot.org' && status === 200 ? { 'Vercel-CDN-Cache-Control': 'max-age=604800' } : {}

export default async function handler(q: IncomingMessage, r: ServerResponse): Promise<void> {
  // anybody can reach it here, so a request must say that it is of this site's own page; every browser the app runs in does
  if (q.headers['sec-fetch-site'] !== 'same-origin') return void r.writeHead(403, { [relayMark]: '1' }).end()
  try {
    await answer(q, r, fetch, kept)
  } catch (e) {
    console.error(q.url, e)
    if (r.headersSent) r.destroy()
    else r.writeHead(502, { [relayMark]: '1', 'Content-Type': 'text/plain' }).end('The server could not be reached')
  }
}
