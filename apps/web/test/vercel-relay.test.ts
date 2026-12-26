import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import relay from '../scripts/vercel-relay.ts'

const near = globalThis.fetch, asked: string[] = []
const server = createServer((q, r) => void relay(q, r))
let origin = ''
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  vi.stubGlobal('fetch', async (url: URL) => {
    asked.push(url.href)
    if (url.pathname === '/down') throw new Error('secret address')
    return new Response('<script>1</script>', { status: url.pathname === '/none' ? 404 : 200, headers: { 'Content-Type': 'text/html' } })
  })
})
afterAll(() => {
  vi.unstubAllGlobals()
  server.close()
})
const get = (path: string, site: string | undefined = 'same-origin') => near(`${origin}${path}`, { headers: site ? { 'Sec-Fetch-Site': site } : {} })

test('only this site\'s own page is answered', async () => {
  for (const site of ['cross-site', 'none', 'same-site', '']) expect((await get('/relay/github.com/a', site)).status).toBe(403)
  expect((await get('/relay/example.com/a')).status).toBe(404)
  expect(asked).toEqual([])
})
test('a relayed page can do nothing on this site', async () => {
  const r = await get('/relay/github.com/a.html')
  expect(r.status).toBe(200)
  expect(r.headers.get('content-security-policy')).toContain('sandbox')
  expect(r.headers.get('content-disposition')).toBe('attachment')
  expect(r.headers.get('vercel-cdn-cache-control')).toBeNull()
})
test('heights are kept, but not that there are none', async () => {
  expect((await get('/relay/terrain.ardupilot.org/SRTM1/x.zip')).headers.get('vercel-cdn-cache-control')).toBe('max-age=604800')
  expect((await get('/relay/terrain.ardupilot.org/none')).headers.get('vercel-cdn-cache-control')).toBeNull()
})
test('what went wrong inside is not told', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const r = await get('/relay/terrain.ardupilot.org/down')
  expect([r.status, await r.text()]).toEqual([502, 'The server could not be reached'])
})
