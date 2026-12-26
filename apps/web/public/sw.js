// Map tiles at /tile/<provider>/<z>/<x>/<y>, and the files of plugins at /plugins/: the desktop app's tile: scheme and its
// folder of plugins. A page has them; everything else goes to the server as if this were not here.
const WAIT = 60_000

addEventListener('install', () => skipWaiting())
addEventListener('activate', (e) => e.waitUntil(clients.claim()))
// a page that was reloaded past its cache has no worker until it is claimed
addEventListener('message', (e) => e.waitUntil(clients.claim()))

addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url)
  if (origin !== location.origin) return
  const [, provider, z, x, y] = /^\/tile\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname) ?? []
  if (provider) return e.respondWith(answer(e.clientId, { tile: { provider: decodeURIComponent(provider), z: +z, x: +x, y: +y } }))
  if (pathname.startsWith('/plugins/')) e.respondWith(answer(e.clientId, { plugin: decodeURIComponent(pathname.slice('/plugins/'.length)) }))
})

async function answer(clientId, question) {
  const page = await pageFor(clientId)
  if (!page) return new Response(null, { status: 503 })
  const { port1, port2 } = new MessageChannel()
  const a = await new Promise((resolve) => {
    const late = setTimeout(() => resolve({ status: 504 }), WAIT)
    port1.onmessage = ({ data }) => {
      clearTimeout(late)
      resolve(data)
    }
    page.postMessage(question, [port2])
  })
  port1.close()
  if (a.bytes) return new Response(a.bytes, { headers: { 'Content-Type': a.type } })
  if (a.file) return new Response(a.file, { headers: { 'Content-Type': types[/\.\w+$/.exec(a.file.name)?.[0]] ?? 'application/octet-stream' } })
  return new Response(a.error ?? null, { status: a.status })
}
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' }

/** The page that asks, or, for a worker or a popped-out window, a main one: those have the services. */
async function pageFor(clientId) {
  const main = (c) => c?.type === 'window' && !new URL(c.url).searchParams.has('view')
  const own = clientId ? await clients.get(clientId) : undefined
  return main(own) ? own : (await clients.matchAll({ type: 'window' })).find(main)
}
