import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { WebState } from '@tgcs/core/api/outputs.ts'
import { freeTcpPort } from '../../transports/test/util.ts'
import { georefImage, mayControl, webWith } from '../src/web.ts'
import { host, rest, until } from './host.ts'

// TP MissionPlannerTests/HttpServerGeoRefPathTests.cs
describe('HttpServerGeoRefPathTests', () => {
  let dir = '', folder = ''
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'georef-'))
    folder = join(dir, 'images')
    await mkdir(folder)
    await writeFile(join(folder, 'img one.jpg'), 'x')
    await writeFile(join(folder, 'notes.txt'), 'x')
    await writeFile(join(dir, 'secret.jpg'), 'x')
  })
  it('ServesImageInGeoRefDirectory', async () => { expect(await georefImage('/img%20one.jpg', folder)).toMatch(/img one\.jpg$/) })
  it('IgnoresQueryString', async () => { expect(await georefImage('/img%20one.jpg?x=1', folder)).toBeDefined() })
  it('RejectsDotDotTraversal', async () => { for (const u of ['/../secret.jpg', '/..\\secret.jpg', '/%2e%2e/secret.jpg', '/%2e%2e%5csecret.jpg']) expect(await georefImage(u, folder)).toBeUndefined() })
  it('RejectsAbsolutePaths', async () => { for (const u of [join(dir, 'secret.jpg'), `/${join(dir, 'secret.jpg')}`, '//server/share/a.jpg', `C:${sep}a.jpg`]) expect(await georefImage(u, folder)).toBeUndefined() })
  it('RejectsWhenNoGeoRefDirectorySet', async () => { for (const f of ['', null]) expect(await georefImage('/img%20one.jpg', f)).toBeUndefined() })
  it('RejectsNonJpegAndMissingFiles', async () => { for (const u of ['/notes.txt', '/none.jpg', '/']) expect(await georefImage(u, folder)).toBeUndefined() })
})

describe('the web server', () => {
  let h: ReturnType<typeof host>, f: ReturnType<ReturnType<typeof webWith>>, port = 0, dataDir = ''
  beforeEach(async () => {
    h = host()
    f = webWith({ adsb: () => [{ id: 'ABC123' }] })(h.ctx)
    port = await freeTcpPort()
    dataDir = await mkdtemp(join(tmpdir(), 'web-'))
    await mkdir(join(dataDir, 'mavelous_web'))
    await writeFile(join(dataDir, 'mavelous_web', 'index.html'), '<p>mine')
    await writeFile(join(dataDir, 'secret.txt'), 'secret')
    expect(await f.handlers['web.configure']({ on: true, port, lan: false, dataDir }, rest)).toMatchObject({ running: true, status: `On port ${port}, for this computer` } satisfies Partial<WebState>)
  })
  afterEach(() => f.stop!())
  const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${port}${path}`, init)
  /** what fetch would tidy up */
  const raw = (text: string) => new Promise<string>((resolve) => {
    let got = ''
    const s = connect(port, '127.0.0.1', () => s.write(text))
    s.on('data', (d) => { got += d.toString() }).on('close', () => { resolve(got) }).on('error', () => {})
  })

  it('shows the photos that were geotagged', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'photos-'))
    await writeFile(join(folder, 'a.jpg'), 'picture')
    await writeFile(join(folder, 'location.kml'), '<kml>a.jpg</kml>')
    expect((await get('/a.jpg')).status).toBe(404)
    await f.handlers['web.georef']({ folder }, rest)
    expect(await (await get('/georefnetwork.kml')).text()).toBe('<kml>a.jpg</kml>')
    expect(await (await get('/a.jpg')).text()).toBe('picture')
  })
  it('answers every address TP has', async () => {
    const types: Record<string, string> = { '/': 'text/html', '/hud.html': 'text/html', '/network.kml': 'application/vnd.google-earth.kml+xml', '/location.kml': 'application/vnd.google-earth.kml+xml', '/wps.kml': 'application/vnd.google-earth.kml+xml', '/georefnetwork.kml': 'application/vnd.google-earth.kml+xml', '/block_plane_0.dae': 'text/plain', '/adsb': 'application/json', '/mavlink/': 'application/json', '/mav/': 'text/html' }
    for (const [path, type] of Object.entries(types)) {
      const r = await get(path)
      expect([path, r.status, r.headers.get('content-type')]).toEqual([path, 200, type])
      expect((await r.text()).length).toBeGreaterThan(2)
    }
    for (const path of ['/command_long', '/rcoverride', '/get_mission', '/nothing']) expect((await get(path)).status).toBe(404)
    expect(await (await get('/network.kml')).text()).toContain(`<href>http://127.0.0.1:${port}/wps.kml</href>`)
    const at = await (await get('/location.kml')).text()
    expect(at).toContain('<Location><longitude>149.16</longitude><latitude>-35.36</latitude><altitude>594</altitude></Location><Orientation><heading>0</heading><tilt>-2</tilt><roll>-1</roll>')
    await f.handlers['web.plan']({ points: [{ lat: 1, lng: 2, alt: 3, tag: 'H<' }, { lat: 4, lng: 5, alt: 6, tag: '1' }] }, rest)
    expect(await (await get('/wps.kml')).text()).toMatch(/<name>WP H&lt; Alt: 3<\/name>.*<coordinates>2,1,3 5,4,6<\/coordinates>/)
    const { headers } = await get('/mav/index.html')
    expect((await get('/mav/index.html', { headers: { 'If-Modified-Since': headers.get('last-modified')! } })).status).toBe(304)
  })
  it('gives nothing from outside its folders', async () => {
    for (const p of ['/mav/../secret.txt', '/mav/%2e%2e/secret.txt', '/mav/..%5csecret.txt', '/mav/%00', '/../secret.txt']) {
      const r = await raw(`GET ${p} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)
      expect([p, /^HTTP\/1.1 (403|404)/.test(r), r.includes('secret\r\n') || r.endsWith('secret')]).toEqual([p, true, false])
    }
  })
  it('flies the vehicle only for this computer, and says how it went', async () => {
    expect(await (await get('/guided?lat=-35.3&lng=149.1&alt=20')).text()).toBe('Sent Guide Mode Wp')
    expect(h.last('SET_POSITION_TARGET_GLOBAL_INT')).toMatchObject({ lat_int: -353000000, lon_int: 1491000000, alt: 20 })
    expect(await (await get('/guide', { method: 'POST', body: '{"lat":-35.4,"lon":149.2,"alt":30}' })).text()).toBe('Sent Guide Mode Wp')
    expect(await (await get('/guided?lat=-35.3&lng=149.1&alt=0')).text()).toMatch(/^Failed Guide Mode Wp: /)
    const n = h.events.length
    for (const headers of [{ Origin: 'https://evil.example' }, { Referer: 'https://evil.example/x' }, { Origin: 'null' }]) expect((await get('/guided?lat=1&lng=1&alt=1', { headers })).status).toBe(403)
    expect(await raw('GET /guided?lat=1&lng=1&alt=1 HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n')).toContain('403')
    expect(h.events).toHaveLength(n)
    const q = (remoteAddress: string, hostName = '127.0.0.1:1') => mayControl({ socket: { remoteAddress } as never, headers: { host: hostName } })
    expect([q('127.0.0.1'), q('::ffff:127.0.0.1'), q('::1'), q('192.168.1.5'), q('::ffff:10.0.0.1'), q('127.0.0.1', 'name')]).toEqual([true, true, true, false, false, false])
  })
  it('talks over WebSockets, and not to another site’s page', async () => {
    const open = (path: string, origin?: string) => new Promise<WebSocket>((resolve, reject) => {
      const s = new WebSocket(`ws://127.0.0.1:${port}${path}`, ['binary'], origin ? { origin } : {})
      s.on('open', () => resolve(s)).on('error', reject)
    })
    const got: string[] = []
    const s = await open('/websocket/raw')
    expect(s.protocol).toBe('binary')
    s.on('message', (d: Buffer) => got.push(d.toString()))
    h.fromVehicle('frame')
    s.send(Buffer.from('reply'))
    await until(() => got[0] === 'frame' && h.toVehicle[0] === 'reply')
    s.close()
    const big = 'x'.repeat(70_000)
    Object.assign(h.v.state, { big })
    const t = await open('/websocket/server')
    const first = await new Promise<string>((r) => t.once('message', (d: Buffer) => r(d.toString())))
    expect(JSON.parse(first)).toMatchObject({ lat: -35.36 })
    t.close()
    await expect(open('/websocket/raw', 'https://evil.example')).rejects.toThrow('403')
    await expect(open('/other')).rejects.toThrow('403')
  })
  it('has the HUD and the map as moving pictures, asked for only while somebody looks', async () => {
    const stop = new AbortController()
    const r = await get('/hud.jpg', { signal: stop.signal })
    expect(r.headers.get('content-type')).toBe('multipart/x-mixed-replace;boundary=PLANNER')
    await until(() => h.last<{ wanted: string[] }>('webImages')?.wanted[0] === 'hud')
    const reader = r.body!.getReader()
    await f.handlers['web.image']({ which: 'hud', jpeg: new TextEncoder().encode('JPEG') }, rest)
    let text = ''
    while (!text.includes('JPEG\r\n--PLANNER')) text += Buffer.from((await reader.read()).value!).toString()
    expect(text).toContain('--PLANNER\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\nJPEG')
    stop.abort()
    await until(() => h.last<{ wanted: string[] }>('webImages').wanted.length === 0)
  })
  it('limits what one computer may open, and how long it may take', async () => {
    const socks = await Promise.all(Array.from({ length: 25 }, () => new Promise<{ closed: boolean; end: () => void }>((resolve) => {
      const s = connect(port, '127.0.0.1'), o = { closed: false, end: () => { s.destroy() } }
      // read, or the server's end of it is never seen and it never closes
      s.resume()
      s.on('close', () => { o.closed = true }).on('error', () => {}).on('connect', () => { setTimeout(() => resolve(o), 200) })
    })))
    expect(socks.filter((s) => s.closed).length).toBe(5)
    // the rest never ask anything, and are let go
    await until(() => socks.every((s) => s.closed), 20_000)
    expect(await raw(`GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nX: ${'a'.repeat(9000)}\r\n\r\n`)).toContain('431')
  }, 30_000)
  it('is off until it is turned on, and says when its port is taken', async () => {
    const g = webWith()(h.ctx)
    expect(g.handlers['web.state']({}, rest)).toMatchObject({ running: false, status: 'Off' })
    expect(await g.handlers['web.configure']({ on: true, port, lan: false, dataDir }, rest)).toMatchObject({ running: false, tone: 'bad', status: `Port ${port} is in use by another program` })
    await f.handlers['web.configure']({ on: false, port, lan: false, dataDir }, rest)
    await expect(get('/')).rejects.toThrow()
  })
})
