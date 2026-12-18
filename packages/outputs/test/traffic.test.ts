import { mkdtemp, readFile } from 'node:fs/promises'
import { createServer as httpServer } from 'node:http'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HostContext } from '@tpn/core/host/feature.ts'
import type { TrafficState } from '@tpn/core/api/traffic.ts'
import { places, Tfrs } from '../src/places.ts'
import { trafficWith } from '../src/traffic.ts'

const closers: (() => void)[] = []
afterEach(() => { for (const c of closers.splice(0)) c() })
const signal = new AbortController().signal, rest = { signal, progress: () => {} }
/** A host with a vehicle at a place, or none */
function host(vehicle?: { lat: number; lng: number }) {
  const events: TrafficState[] = [], sent: [string, Record<string, unknown>][] = []
  const link = { playback: undefined, readOnly: false, send: (n: string, v: Record<string, unknown>) => { sent.push([n, v]) } }
  const ctx = { onLink() {}, selected: () => vehicle && [link, { state: vehicle }], emit: (_: string, d: TrafficState) => { events.push(d) } } as unknown as HostContext
  return { ctx, events, sent }
}
const until = async (f: () => boolean) => {
  for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 25))
  expect(f()).toBe(true)
}

describe('ADS-B feeds', () => {
  it('asks a web service around the vehicle, says who it is, and waits when it is told to', async () => {
    const asked: { url: string; agent: string | undefined; at: number }[] = []
    const server = httpServer((q, r) => {
      asked.push({ url: q.url!, agent: q.headers['user-agent'], at: Date.now() })
      if (asked.length === 1) r.writeHead(429, { 'Retry-After': '1' }).end()
      else r.end(JSON.stringify({ now: Date.now(), ac: [{ hex: 'abc123', lat: 51.01, lon: 7, alt_baro: 1000, gs: 100, track: 90, flight: 'TEST1' }] }))
    }).listen(0, '127.0.0.1')
    await new Promise((r) => server.once('listening', r))
    const { ctx, events, sent } = host({ lat: 51, lng: 7 })
    const f = trafficWith({ localPorts: [], every: 50 })(ctx)
    closers.push(() => server.close(), () => void f.stop!())
    await f.handlers['traffic.configure']({ on: true, server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, port: 30003 }, rest)
    await until(() => sent.length > 0)
    expect(asked[0]).toMatchObject({ url: '/v2/point/51/7/100', agent: 'TitanPlannerNext' })
    // adsb.lol's pace is one in 3 s, doubled after the refusal
    expect(asked[1]!.at - asked[0]!.at).toBeGreaterThan(5900)
    expect(events.some((e) => e.failed && e.status.includes('too often'))).toBe(true)
    expect(events.at(-1)).toMatchObject({ on: true, failed: false, planes: [{ id: 'ABC123', callsign: 'TEST1', source: 'api' }] })
    expect(sent[0]).toMatchObject(['ADSB_VEHICLE', { ICAO_address: 0xabc123, callsign: 'TEST1' }])
  }, 15_000)

  it('reads a receiver over TCP and one on this computer at the same time', async () => {
    const line = (id: string) => `MSG,3,1,1,${id},1,,,,,,1000,,,51.2,7.2,,,0,0,0,0\r\n`
    const servers = await Promise.all(['4CA2D6', '4CA2D7'].map((id) => new Promise<number>((r) => {
      const s = createServer((c) => { c.on('error', () => {}).write(line(id)) }).listen(0, '127.0.0.1', () => { r((s.address() as AddressInfo).port) })
      closers.push(() => s.close())
    })))
    const { ctx, events } = host()
    const f = trafficWith({ localPorts: [servers[1]!], every: 50 })(ctx)
    closers.push(() => void f.stop!())
    await f.handlers['traffic.configure']({ on: true, server: '127.0.0.1', port: servers[0]! }, rest)
    await until(() => events.at(-1)?.planes.length === 2)
    expect(events.at(-1)!.status).toContain(`Connected to the receiver at 127.0.0.1 port ${servers[0]}`)
    await f.handlers['traffic.configure']({ on: false, server: '', port: 30003 }, rest)
    expect(f.handlers['traffic.state']({}, rest)).toMatchObject({ on: false, status: '' })
  })
})

describe('airspace', () => {
  it('keeps the FAA’s notices, and asks for each one’s times once', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tfr-'))
    const asked: string[] = []
    let now = Date.UTC(2026, 11, 17), down = false
    const outline = '{"features":[{"geometry":{"type":"Polygon","coordinates":[[[-80,28],[-79,28],[-79,29]]]},"properties":{"NOTAM_KEY":"6/3494-1-FDC-F","LAST_MODIFICATION_DATETIME":"1"}}]}'
    const corner = (a: string, b: string) => `<Avx><geoLat>${a}</geoLat><geoLong>${b}</geoLong></Avx>`
    const get = (url: string) => {
      asked.push(url)
      if (down) return Promise.reject(new Error('down'))
      return Promise.resolve(url.includes('geoserver') ? outline : `<X><TFRAreaGroup><abdMergedArea>${corner('28.0N', '080.0W')}${corner('28.0N', '079.0W')}${corner('29.0N', '079.0W')}</abdMergedArea><ScheduleGroup><dateExpire>2026-12-20T00:00:00</dateExpire></ScheduleGroup></TFRAreaGroup></X>`)
    }
    const t = new Tfrs(get, () => now)
    expect((await t.notices(51, 0, dir)).status).toContain('while the map is over the US')
    expect(asked).toEqual([])
    const notices = async (at = t) => {
      await at.notices(28, -80, dir)
      await new Promise((r) => setTimeout(r, 50))
      return at.notices(28, -80, dir)
    }
    expect((await notices()).notices[0]).toMatchObject({ id: '6/3494', detailed: true, areas: [{ windows: [{ end: Date.UTC(2026, 11, 20) }] }] })
    expect(asked[1]).toBe('https://tfr.faa.gov/download/detail_6_3494.xml')
    expect(asked).toHaveLength(2)
    now += 16 * 60_000
    await notices()
    expect(asked).toHaveLength(3)
    expect(await readFile(join(dir, 'ustfr.json'), 'utf8')).toContain('6/3494')
    // another start, without internet: the last ones, for a day
    down = true
    now += 3_600_000
    const later = new Tfrs(get, () => now)
    expect(await notices(later)).toMatchObject({ notices: [{ id: '6/3494' }], status: expect.stringContaining('can’t be reached') as string })
    now += 86_400_000
    expect((await notices(later)).notices).toEqual([])
  })
  it('has the zones and airports that come with the app', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nofly-'))
    const { handlers: h } = places({} as HostContext)
    const zones = await h['nofly.zones']({ lat: -33.96, lng: 18.6, dataDir: dir, hongKong: false }, rest)
    expect(zones.length).toBeGreaterThan(3)
    expect(await h['nofly.zones']({ lat: 0, lng: -150, dataDir: dir, hongKong: false }, rest)).toEqual([])
    expect((await h['airports.near']({ lat: 51.5, lng: -0.1 }, rest)).map((a) => a.name)).toContain('London Heathrow Airport')
  })
})
