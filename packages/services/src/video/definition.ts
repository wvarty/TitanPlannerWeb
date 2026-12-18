/** Camera definition files over HTTP. TP Utilities/CameraDefinitionLoader.cs: 4 MB at most, five redirects, 15 s. */
import { USER_AGENT, type Fetch } from '../http.ts'

const LIMIT = 4 * 1024 * 1024, REDIRECTS = 5
/** TP RedirectAddress: from https never to something open, and only ever to HTTP. */
export function redirectAddress(source: string, location: string): string {
  const to = new URL(location, source)
  if (to.protocol !== 'https:' && (to.protocol !== 'http:' || source.startsWith('https:'))) throw new Error('The camera definition is redirected to an address that is not safe')
  return to.href
}
export async function downloadDefinition(fetch: Fetch, url: string, signal: AbortSignal): Promise<Uint8Array> {
  if (!/^https?:\/\//i.test(url)) throw new Error('The camera definition is not at an HTTP address')
  const limited = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  for (let i = 0, at = url; i <= REDIRECTS; i++) {
    const r = await fetch(at, { redirect: 'manual', signal: limited, headers: { 'User-Agent': USER_AGENT } })
    const location = r.headers.get('location')
    if (r.status >= 300 && r.status < 400 && location) { await r.body?.cancel(); at = redirectAddress(at, location); continue }
    if (!r.ok || !r.body) throw new Error(`The camera definition's server answered ${r.status}`)
    if (Number(r.headers.get('content-length') ?? 0) > LIMIT) throw new Error('The camera definition is too large')
    const parts: Uint8Array[] = []
    let size = 0
    for await (const d of r.body as unknown as AsyncIterable<Uint8Array>) { size += d.length; if (size > LIMIT) throw new Error('The camera definition is too large'); parts.push(d) }
    return new Uint8Array(Buffer.concat(parts))
  }
  throw new Error('The camera definition is redirected too often')
}
