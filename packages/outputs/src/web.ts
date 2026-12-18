/**
 * The web server: what the vehicle does, for browsers, Google Earth and other programs. TP Utilities/httpserver.cs, which is always on and for
 * every computer of the network. This one is off until it is turned on, answers this computer only unless told otherwise, and takes anything
 * that moves the vehicle from this computer alone.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile, realpath, stat } from 'node:fs/promises'
import type { Socket } from 'node:net'
import { hostname } from 'node:os'
import { basename, extname, join, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { WebSocket, WebSocketServer } from 'ws'
import type { outputsMethods, WebImage, WebState } from '@tpn/core/api/outputs.ts'
import type { FeatureFactory, HostContext } from '@tpn/core/host/feature.ts'
import { guidedTo } from '@tpn/core/link/commands.ts'
import { MAV_FRAME } from '@tpn/core/mavlink/generated/enums.ts'
import { messageByName } from '@tpn/core/mavlink/payload.ts'
import { snapshot } from '@tpn/core/state/current-state.ts'
import { hudPage } from './hud-page.ts'

const MAX_CONNECTIONS = 200, MAX_EACH = 20, READ_TIMEOUT = 5000, MAX_HEADER = 8192
const KML = 'application/vnd.google-earth.kml+xml'
const json = (v: unknown) => JSON.stringify(v, (_, x: unknown) => (typeof x === 'bigint' ? Number(x) : x))
const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const isLoopback = (address: string | undefined): boolean => /^(::ffff:)?127\.|^::1$/.test(address ?? '')
const loopbackName = (name: string) => /^(localhost|127(\.\d+){3}|\[::1\])$/i.test(name)
const nameIn = (host: string) => host.replace(/:\d+$/, '')

/** A page of another site, opened in a browser here, must not reach it by a name that leads to this computer. */
export function trustedHost(host: string | undefined): boolean {
  const name = nameIn(host ?? '')
  const own = hostname().toLowerCase()
  return loopbackName(name) || /^\d+(\.\d+){3}$/.test(name) || name.startsWith('[') || [own, `${own}.local`, own.replace(/\.local$/, '')].includes(name.toLowerCase())
}
/** A request that may move the vehicle: from this computer, and not from some site's page. */
export function mayControl(q: Pick<IncomingMessage, 'socket' | 'headers'>): boolean {
  if (!isLoopback(q.socket.remoteAddress) || !loopbackName(nameIn(q.headers.host ?? ''))) return false
  return [q.headers.origin, q.headers.referer].every((v) => {
    if (v === undefined) return true
    try {
      return loopbackName(new URL(v).hostname)
    } catch { return false }
  })
}

/** The picture a path asks for, only a .jpg right in the folder. TP ResolveGeoRefImagePath. */
export async function georefImage(url: string, folder: string | null | undefined): Promise<string | undefined> {
  if (!folder) return undefined
  let name: string
  try {
    name = decodeURIComponent(url.split('?')[0]!.replace(/^\//, ''))
  } catch { return undefined }
  if (!/\.jpg$/i.test(name) || /[\\/\0:]/.test(name) || name !== basename(name)) return undefined
  return inside(folder, name)
}
/** A file in a folder, its links followed; undefined when it is elsewhere or isn't there. */
async function inside(folder: string, name: string): Promise<string | undefined> {
  if (!folder) return undefined
  try {
    const root = await realpath(folder), file = await realpath(join(root, name))
    return file.startsWith(root.endsWith(sep) ? root : root + sep) && (await stat(file)).isFile() ? file : undefined
  } catch { return undefined }
}

interface PlanPoint { lat: number; lng: number; alt: number; tag: string }
const kml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${body}</Document></kml>\n`
export function networkKml(port: number): string {
  const link = (file: string, fly: number, refresh: string) => `<NetworkLink><name>View Centered Placemark</name><open>1</open><refreshVisibility>0</refreshVisibility><flyToView>${fly}</flyToView><Link><href>http://127.0.0.1:${port}/${file}</href>${refresh}</Link></NetworkLink>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Folder><name>Network Links</name><open>1</open>${
    link('location.kml', 1, '<refreshMode>onInterval</refreshMode><refreshInterval>1</refreshInterval><viewRefreshTime>1</viewRefreshTime>')}${link('wps.kml', 0, '')}</Folder></kml>\n`
}
export function wpsKml(points: readonly PlanPoint[]): string {
  const line = points.map((p) => `${p.lng},${p.lat},${p.alt}`).join(' ')
  const path = (color: string, mode: string, name: string) =>
    `<Placemark><name>${name}</name><Style><LineStyle><color>${color}</color><width>4</width></LineStyle></Style><LineString><extrude>0</extrude><tessellate>1</tessellate><altitudeMode>${mode}</altitudeMode><coordinates>${line}</coordinates></LineString></Placemark>`
  return kml(points.map((p) => `<Placemark><name>${xml(`WP ${p.tag} Alt: ${p.alt}`)}</name><Point><altitudeMode>absolute</altitudeMode><coordinates>${p.lng},${p.lat},${p.alt}</coordinates></Point></Placemark>`).join('')
    + (points.length > 1 ? path('ff00ffff', 'absolute', 'WPs') + path('7f00ffff', 'clampToGround', 'onground') : ''))
}
export function locationKml(ctx: Pick<HostContext, 'links' | 'selected'>): string {
  const view = ctx.selected()?.[1].state
  const look = view && (view.lat !== 0 || view.lng !== 0)
    ? `<LookAt><longitude>${view.lng}</longitude><latitude>${view.lat}</latitude><altitude>${view.altasl}</altitude><heading>${view.yaw}</heading><tilt>80</tilt><range>50</range><altitudeMode>absolute</altitudeMode></LookAt>` : ''
  return kml(look + ctx.links().flatMap((l) => l.visibleVehicles).map(({ state: s }) =>
    `<Placemark><name>P/Q ${s.altasl}</name><visibility>1</visibility><Model><altitudeMode>absolute</altitudeMode><Location><longitude>${s.lng}</longitude><latitude>${s.lat}</latitude><altitude>${s.altasl < 0 ? 0.01 : s.altasl}</altitude></Location><Orientation><heading>${s.yaw}</heading><tilt>${-s.pitch}</tilt><roll>${-s.roll}</roll></Orientation><Scale><x>2</x><y>2</y><z>2</z></Scale><Link><href>block_plane_0.dae</href></Link></Model></Placemark>`).join(''))
}

const index = `<!doctype html><meta charset="utf-8"><title>Titan Planner</title><h1>Titan Planner</h1><ul>${[
  ['hud.html', 'The vehicle, live'], ['hud.jpg', 'The HUD, as a moving picture'], ['map.jpg', 'The map, as a moving picture'], ['both.jpg', 'The map and the HUD'], ['network.kml', 'For Google Earth: the vehicles and the plan'],
  ['location.kml', 'The vehicles, as KML'], ['wps.kml', 'The plan, as KML'], ['georefnetwork.kml', 'The geotagged pictures, as KML'], ['mavlink/', 'The latest messages, as JSON'], ['adsb', 'The aircraft around, as JSON'],
].map(([a, t]) => `<li><a href="/${a}">/${a}</a> ${t}</li>`).join('')}</ul><p>WebSockets: /websocket/server (the vehicle’s state, as JSON), /websocket/raw (MAVLink)</p>`
const messages = ['ATTITUDE', 'VFR_HUD', 'NAV_CONTROLLER_OUTPUT', 'GPS_RAW_INT', 'HEARTBEAT', 'GPS_STATUS', 'STATUSTEXT', 'SYS_STATUS'] as const
const types: Record<string, string> = { '.htm': 'text/html', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' }

export interface WebOptions { adsb?: () => unknown }
type Keys = 'web.configure' | 'web.state' | 'web.image' | 'web.plan' | 'web.georef'
export const webWith = (o: WebOptions = {}): FeatureFactory<Pick<typeof outputsMethods, Keys>> => (ctx) => {
  let server: Server | undefined, sockets: WebSocketServer | undefined
  let config = { on: false, port: 56781, lan: false, dataDir: '' }
  let problem = '', plan: PlanPoint[] = [], georef: { kml: string; folder: string } = { kml: '', folder: '' }, wanted = ''
  const images = new Map<WebImage, Uint8Array>()
  const watching = new Map<ServerResponse, WebImage>()
  const open = new Map<Socket, string>()

  const address = () => `http://127.0.0.1:${config.port}/`
  const state = (): WebState => server?.listening
    ? { running: true, status: config.lan ? `On port ${config.port}, for every computer of the network` : `On port ${config.port}, for this computer`, tone: config.lan ? 'caution' : 'good', address: address(), clients: open.size }
    : { running: false, status: problem || 'Off', tone: problem ? 'bad' : 'off', address: address(), clients: 0 }
  const tell = () => { ctx.emit('web', state()) }
  const want = () => {
    const now = [...new Set(watching.values())].sort()
    if (wanted !== (wanted = now.join()) || now.length) ctx.emit('webImages', { wanted: now })
  }
  // again and again, for a window that was opened or reloaded meanwhile
  const wish = setInterval(() => { if (watching.size) want() }, 2000)

  async function guided(lat: number, lng: number, alt: number): Promise<string> {
    const at = ctx.selected()
    if (!at) return 'Failed Guide Mode Wp: no vehicle is connected'
    if (![lat, lng, alt].every(Number.isFinite)) return 'Failed Guide Mode Wp: a number is missing'
    try {
      await guidedTo(at[0], at[1], { lat, lng, alt, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT })
      return 'Sent Guide Mode Wp'
    } catch (e) {
      return `Failed Guide Mode Wp: ${e instanceof Error ? e.message : String(e)}`
    }
  }
  const mavlink = () => {
    const v = ctx.selected()?.[1]
    const of = (name: (typeof messages)[number]) => {
      const f = v?.lastFrames.get(messageByName(name)!.id)
      return f ? [[name, { msg: { mavpackettype: name, ...f.data }, index: f.seq, time_usec: f.time * 1000 }] as [string, object]] : []
    }
    const got = messages.flatMap(of)
    const quality = v && ['META_LINKQUALITY', { msg: { mavpackettype: 'META_LINKQUALITY', master_in: v.packetsReceived, master_out: ctx.selected()![0].packetsOut, packet_loss: 100 - v.state.linkqualitygcs, mav_loss: 0 }, index: 1, time_usec: Date.now() * 1000 }] as [string, object]
    return json(Object.fromEntries(quality ? [...got, quality] : got))
  }
  function stream(r: ServerResponse, which: 'hud' | 'map' | 'both'): void {
    r.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace;boundary=PLANNER', 'Cache-Control': 'no-cache' })
    r.write('--PLANNER\r\n')
    watching.set(r, which)
    r.on('close', () => {
      watching.delete(r)
      want()
    })
    want()
  }
  function show(which: WebImage): void {
    for (const [r, w] of watching) {
      // one that reads slowly misses some
      if (w !== which || r.writableLength > 1 << 20) continue
      const jpeg = images.get(which)!
      r.write(`Content-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`)
      r.write(jpeg)
      r.write('\r\n--PLANNER\r\n')
    }
  }

  async function answer(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const url = q.url ?? '/'
    const path = url.split('?')[0]!
    const send = (type: string, body: string | Uint8Array, headers: Record<string, string> = {}) => {
      r.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...headers }).end(q.method === 'HEAD' ? undefined : body)
    }
    const refuse = (code: number, text: string) => { r.writeHead(code, { 'Content-Type': 'text/plain' }).end(text) }
    if (!trustedHost(q.headers.host)) return refuse(403, 'Forbidden')
    if (path === '/guided' || path === '/guide') {
      if (!mayControl(q)) return refuse(403, 'Forbidden')
      if (path === '/guided' && q.method === 'GET') {
        const p = new URLSearchParams(url.split('?')[1])
        const n = (k: string) => (p.get(k) ? Number(p.get(k)) : NaN)
        return send('text/plain', await guided(n('lat'), n('lng'), n('alt')))
      }
      if (path === '/guide' && q.method === 'POST') {
        let text = ''
        for await (const part of q) if ((text += String(part)).length > 4096) return refuse(413, 'Too large')
        const n = (k: string) => Number(new RegExp(`"${k}"\\s*:\\s*"?(-?[\\d.]+)`).exec(text)?.[1] ?? NaN)
        return send('text/plain', await guided(n('lat'), n('lon'), n('alt')))
      }
      return refuse(405, 'Not allowed')
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return refuse(405, 'Not allowed')
    switch (path) {
      case '/': return send('text/html', index)
      case '/hud.html': return send('text/html', hudPage)
      case '/hud.jpg': return stream(r, 'hud')
      case '/map.jpg': return stream(r, 'map')
      case '/both.jpg': return stream(r, 'both')
      case '/network.kml': return send(KML, networkKml(config.port))
      case '/location.kml': return send(KML, locationKml(ctx))
      case '/wps.kml': return send(KML, wpsKml(plan))
      case '/georefnetwork.kml': {
        // Geotag Photos writes its KML beside the photos, whose names in it are what this server answers to
        const file = georef.kml ? undefined : await inside(georef.folder, 'location.kml')
        return send(KML, georef.kml || (file ? await readFile(file) : kml('')))
      }
      case '/block_plane_0.dae': return send('text/plain', inflateRawSync(Buffer.from((await import('./data/plane.json', { with: { type: 'json' } })).default.packed, 'base64')))
      case '/adsb': return send('application/json', json(o.adsb?.() ?? []), { 'Access-Control-Allow-Origin': '*' })
    }
    if (path === '/mavlink' || path.startsWith('/mavlink/')) return send('application/json', mavlink())
    if (path.startsWith('/mav/')) {
      let name: string
      try {
        name = decodeURIComponent(path.slice(5)) || 'index.html'
      } catch { return refuse(400, 'Bad request') }
      if (name.includes('\0') || /(^|[\\/])\.\.([\\/]|$)/.test(name)) return refuse(403, 'Forbidden')
      const file = await inside(join(config.dataDir, 'mavelous_web'), name)
      if (!file) return refuse(404, 'Not found')
      const changed = Math.floor((await stat(file)).mtimeMs / 1000) * 1000
      const since = Date.parse(q.headers['if-modified-since'] ?? '')
      if (since >= changed) return void r.writeHead(304).end()
      return send(types[extname(file).toLowerCase()] ?? 'text/plain', await readFile(file), { 'Last-Modified': new Date(changed).toUTCString() })
    }
    const image = await georefImage(path, georef.folder)
    if (image) return send('image/jpeg', await readFile(image))
    refuse(404, 'Not found')
  }

  function websocket(s: WebSocket, q: IncomingMessage): void {
    s.on('error', () => {})
    const path = (q.url ?? '/').split('?')[0]
    if (path === '/websocket/server') {
      let time = 0
      const timer = setInterval(() => {
        const v = ctx.selected()?.[1]
        if (!v || s.bufferedAmount > 1 << 20) return
        s.send(json(snapshot(v.state)))
        if (Date.now() - time < 2000) return
        time = Date.now()
        s.send(json(v.mission.size ? [...v.mission.values()] : plan))
      }, 200)
      s.on('close', () => { clearInterval(timer) })
      return
    }
    const control = mayControl(q)
    const offs = ctx.links().map((l) => l.onRaw((b) => { if (s.bufferedAmount < 1 << 20) s.send(b) }))
    s.on('message', (d, binary) => {
      if (control && binary) ctx.selected()?.[0].sendRaw(d instanceof ArrayBuffer ? new Uint8Array(d) : Array.isArray(d) ? Buffer.concat(d) : d)
    })
    s.on('close', () => { for (const off of offs) off() })
  }

  async function stop(): Promise<void> {
    const s = server
    server = undefined
    for (const c of sockets?.clients ?? []) c.terminate()
    for (const c of open.keys()) c.destroy()
    open.clear()
    if (s) await new Promise<void>((done) => { s.close(() => done()) })
  }
  async function start(): Promise<void> {
    const s = createServer({ maxHeaderSize: MAX_HEADER, headersTimeout: READ_TIMEOUT, requestTimeout: READ_TIMEOUT, keepAliveTimeout: 15_000, connectionsCheckingInterval: 1000 }, (q, r) => {
      answer(q, r).catch((e: unknown) => {
        console.error('Web server', e)
        if (!r.headersSent) r.writeHead(500)
        r.end()
      })
    })
    s.maxConnections = MAX_CONNECTIONS
    s.on('connection', (c) => {
      const from = c.remoteAddress ?? ''
      if ([...open.values()].filter((a) => a === from).length >= MAX_EACH) return void c.destroy()
      open.set(c, from)
      // Node's own limits begin with the first byte
      const silent = setTimeout(() => { if (c.bytesRead === 0) c.destroy() }, READ_TIMEOUT)
      c.on('close', () => {
        clearTimeout(silent)
        open.delete(c)
      })
    })
    sockets = new WebSocketServer({ noServer: true, maxPayload: 65_536, handleProtocols: (p) => (p.has('binary') ? 'binary' : false) })
    s.on('upgrade', (q, c, head) => {
      c.on('error', () => {})
      const path = (q.url ?? '/').split('?')[0]!
      const { origin } = q.headers
      // a site's page may not listen in either
      const own = origin === undefined || (URL.canParse(origin) && trustedHost(new URL(origin).host))
      if (!trustedHost(q.headers.host) || !own || !['/', '/websocket/raw', '/websocket/server'].includes(path)) return void c.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      sockets!.handleUpgrade(q, c, head, websocket)
    })
    await new Promise<void>((done, failed) => {
      s.once('error', (e: NodeJS.ErrnoException) => { failed(new Error(e.code === 'EADDRINUSE' ? `Port ${config.port} is in use by another program` : e.message)) })
      s.listen(config.port, config.lan ? undefined : '127.0.0.1', done)
    })
    server = s
  }
  let turn = Promise.resolve()
  return {
    handlers: {
      'web.configure': (c) => {
        const run = turn.then(async () => {
          const same = server && c.on && c.port === config.port && c.lan === config.lan
          config = c
          if (same) return state()
          await stop()
          problem = ''
          if (c.on) await start().catch((e: unknown) => { problem = e instanceof Error ? e.message : String(e) })
          tell()
          return state()
        })
        turn = run.then(() => {}, () => {})
        return run
      },
      'web.state': () => state(),
      'web.image': ({ which, jpeg }) => {
        images.set(which, jpeg)
        show(which)
      },
      'web.plan': ({ points }) => { plan = points },
      'web.georef': (g) => { georef = { kml: g.kml ?? georef.kml, folder: g.folder ?? georef.folder } },
    },
    stop: () => {
      clearInterval(wish)
      return stop()
    },
  }
}
