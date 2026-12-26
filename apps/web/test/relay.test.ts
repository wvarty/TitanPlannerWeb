import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { relay, relayTarget } from '../scripts/relay.ts'
import { webFetch } from '../src/fetch.ts'

const asked: { url: string; method: string | undefined }[] = []
const far: typeof fetch = async (url, init) => {
  asked.push({ url: String(url), method: init?.method })
  return new Response('tile', { headers: { 'Content-Type': 'image/png', 'Last-Modified': 'today', 'Set-Cookie': 'a=b' } })
}
const server = createServer((q, r) => { if (!relay(q, r, far)) r.writeHead(200).end('<!doctype html>') })
let origin = ''
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => void server.close())

test('only the servers of the list are asked', () => {
  expect(relayTarget('/relay/firmware.ardupilot.org/manifest.json.gz?x=1')?.href).toBe('https://firmware.ardupilot.org/manifest.json.gz?x=1')
  expect(relayTarget('/relay/files.rfdesign.com.au/Files/')?.href).toBe('http://files.rfdesign.com.au/Files/')
  for (const p of ['/relay/example.com/', '/relay/localhost/', '/relay/firmware.ardupilot.org:8080/', '/relay/a@firmware.ardupilot.org/', '/relay/constructor/', '/relay/']) expect(relayTarget(p)).toBeUndefined()
  // a path can't lead to another server
  expect(relayTarget('/relay/github.com//example.com/a')?.hostname).toBe('github.com')
})
test('a relayed answer comes with its type and date, and without cookies', async () => {
  const r = await fetch(`${origin}/relay/terrain.ardupilot.org/SRTM1/`)
  expect([r.status, await r.text(), r.headers.get('content-type'), r.headers.get('last-modified'), r.headers.get('set-cookie')]).toEqual([200, 'tile', 'image/png', 'today', null])
  expect(asked.at(-1)?.url).toBe('https://terrain.ardupilot.org/SRTM1/')
})
test('other servers, other sites and other methods are refused', async () => {
  const n = asked.length
  expect((await fetch(`${origin}/relay/example.com/`)).status).toBe(404)
  expect((await fetch(`${origin}/relay/github.com/`, { method: 'POST' })).status).toBe(405)
  expect((await fetch(`${origin}/relay/github.com/`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403)
  expect(asked.length).toBe(n)
})
test('the app asks by the relay where it must, and else directly', async () => {
  const urls: string[] = []
  const of = (protocol: string) => webFetch(async (url, init) => {
    urls.push(String(url))
    expect(new Headers(init?.headers).has('user-agent')).toBe(false)
    return new Response('', { headers: String(url).startsWith('http://app') ? { 'X-TGCS-Relay': '1' } : {} })
  }, { origin: 'http://app', protocol })
  await of('http:')('https://firmware.ardupilot.org/a?b=1', { headers: { 'User-Agent': 'x' } })
  await of('http:')('http://mt1.google.com/vt')
  await of('https:')('http://mt1.google.com/vt')
  expect(urls).toEqual(['http://app/relay/firmware.ardupilot.org/a?b=1', 'http://mt1.google.com/vt', 'https://mt1.google.com/vt'])
})
test('a server without the relay is not taken for one that has no such file', async () => {
  const f = webFetch(async () => new Response('<!doctype html>', { status: 404 }), { origin: 'http://app', protocol: 'http:' })
  await expect(f('https://terrain.ardupilot.org/SRTM1/x.zip')).rejects.toThrow('has no relay')
})
