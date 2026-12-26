import { existsSync, readFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { bingVersions, googleVersions, mapboxStyle } from '../src/tiles/tiles.ts'
import { fakeFetch, hostWith, jpeg, localServer, noFetch, png, put, tempDir } from './helpers.ts'

const area = { west: -1, south: -1, east: 1, north: 1 }

describe('tiles', () => {
  it('keeps a tile as tiles/{provider}/{zoom}/{y}/{x}.jpg and fetches it once', async () => {
    const net = fakeFetch(() => new Response(png(1)))
    const { host, dataDir } = hostWith(net.fetch)
    const [a, b] = await Promise.all([host.tile('OpenStreetMap', 3, 7, 4), host.tile('OpenStreetMap', 3, 7, 4)])
    expect(a).toEqual({ data: png(1), contentType: 'image/png' })
    expect(b).toBe(a)
    expect(new Uint8Array(readFileSync(join(dataDir, 'tiles/OpenStreetMap/3/4/7.jpg')))).toEqual(png(1))
    expect((await host.tile('OpenStreetMap', 3, 7, 4))?.contentType).toBe('image/png')
    expect(net.urls).toEqual(['https://tile.openstreetmap.org/3/7/4.png'])
  })
  it('names the program and the referer, and nothing else', async () => {
    let headers: Headers | undefined
    const { host } = hostWith(async (_, init) => {
      headers = new Headers(init?.headers)
      return new Response(png())
    })
    await host.tile('OpenSeaMapHybrid', 0, 0, 0)
    expect(Object.fromEntries(headers!)).toEqual({ accept: '*/*', 'user-agent': 'TitanPlanner/0.1', referer: 'http://openseamap.org/' })
    // its policy asks an app for its name alone
    await host.tile('OpenStreetMap', 0, 0, 0)
    expect(Object.fromEntries(headers!)).toEqual({ accept: '*/*', 'user-agent': 'TitanPlanner/0.1' })
  })
  it("never takes OpenStreetMap's notice of a block for a map, and stops asking", async () => {
    const notice = readFileSync(join(import.meta.dirname, 'fixtures/osm-blocked.png'))
    const net = fakeFetch(() => new Response(notice))
    const { host, dataDir } = hostWith(net.fetch)
    await expect(host.tile('OpenStreetMap', 3, 7, 4)).rejects.toThrow(/blocks this app/)
    await expect(host.tile('OpenStreetMap', 3, 7, 5)).rejects.toThrow(/blocks this app/)
    expect(net.urls).toHaveLength(1)
    // one that an earlier version kept is not shown either
    const kept = 'tiles/OpenStreetMap/3/4/7.jpg'
    expect(existsSync(join(dataDir, kept))).toBe(false)
    put(join(dataDir, kept), notice)
    await expect(host.tile('OpenStreetMap', 3, 7, 4)).rejects.toThrow(/blocks this app/)
  })
  it('gives null for no tile and throws when the service fails', async () => {
    const net = fakeFetch((url) => url.includes('/1/0/0') ? new Response('', { status: 404 }) : url.includes('/1/0/1') ? new Response('<html>blocked</html>') : new Response('', { status: 503 }))
    const { host, dataDir } = hostWith(net.fetch)
    expect(await host.tile('OpenStreetMap', 1, 0, 0)).toBeNull()
    expect(await host.tile('OpenStreetMap', 1, 0, 1)).toBeNull()
    await expect(host.tile('OpenStreetMap', 1, 1, 1)).rejects.toThrow('503 from tile.openstreetmap.org')
    const asked = net.urls.length
    expect(await host.tile('OpenStreetMap', 1, 2, 0)).toBeNull()
    expect(await host.tile('OpenStreetMap', 20, 0, 0)).toBeNull()
    expect(await host.tile('../../etc', 1, 0, 0)).toBeNull()
    expect(await host.tile('None', 1, 0, 0)).toBeNull()
    expect(net.urls).toHaveLength(asked)
    expect(existsSync(join(dataDir, 'tiles'))).toBe(false)
  })
  it('reads only the cache when offline, and not at all with ServerOnly', async () => {
    const net = fakeFetch(() => new Response(png(9)))
    const { host, client, dataDir } = hostWith(net.fetch)
    put(join(dataDir, 'tiles/OpenStreetMap/1/0/0.jpg'), jpeg(5))
    await client.call('services.configure', { offline: true })
    expect((await host.tile('OpenStreetMap', 1, 0, 0))?.contentType).toBe('image/jpeg')
    expect(await host.tile('OpenStreetMap', 1, 1, 0)).toBeNull()
    expect(net.urls).toEqual([])
    await client.call('services.configure', { offline: false, mapCache: 'ServerOnly' })
    expect((await host.tile('OpenStreetMap', 1, 0, 0))?.data).toEqual(png(9))
    expect(new Uint8Array(readFileSync(join(dataDir, 'tiles/OpenStreetMap/1/0/0.jpg')))).toEqual(jpeg(5))
  })
  it('has no more than 8 requests open at once', async () => {
    let open = 0
    let most = 0
    const base = await localServer((_, res) => {
      most = Math.max(most, ++open)
      setTimeout(() => {
        open--
        res.end(png())
      }, 10)
    })
    const { host, client } = hostWith(fetch)
    await client.call('services.configure', { customUrl: `${base}/{z}/{x}/{y}` })
    await Promise.all(Array.from({ length: 64 }, (_, i) => host.tile('Custom', 6, i, 0)))
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(8)
  })
  // TP GMap.NET Core: the tiles to load are a stack, so what the map shows now comes first, and the ones it has moved
  // away from wait. The map drops a request when it moves on, and the app is not told.
  describe('when the map moves on', () => {
    /** answers after `ms`, and not before `release()` when `held` */
    const slow = (ms: number, held = false) => {
      const asked: string[] = []
      let release = () => {}
      const released = held ? new Promise<void>((done) => (release = done)) : Promise.resolve()
      return {
        asked,
        release: () => release(),
        fetch: (async (input: string | URL | Request, init?: RequestInit) => {
          asked.push(new URL(String(input)).pathname)
          await released
          await sleep(ms, undefined, { signal: init?.signal ?? undefined })
          return new Response(png())
        }) as typeof fetch,
      }
    }
    it('loads the tiles asked for last first', async () => {
      const net = slow(50)
      const { host, client } = hostWith(net.fetch)
      await client.call('services.configure', { customUrl: 'https://tiles.example/{z}/{x}/{y}' })
      // the view it left: 80 tiles, more than can be loaded at once
      const left = Array.from({ length: 80 }, (_, i) => host.tile('Custom', 8, i, 0).catch(() => null))
      await sleep(5)
      const t0 = Date.now()
      await Promise.all(Array.from({ length: 8 }, (_, i) => host.tile('Custom', 8, i, 1)))
      // one round of the 8 that were already open, then these: not the ten rounds before them
      expect(Date.now() - t0).toBeLessThan(400)
      await Promise.all(left)
    })
    it('a tile asked for again goes ahead of the others waiting', async () => {
      const net = slow(40)
      const { host, client } = hostWith(net.fetch)
      await client.call('services.configure', { customUrl: 'https://tiles.example/{z}/{x}/{y}' })
      // the 8 that load at once, then the one asked for again, then more
      const busy = Array.from({ length: 8 }, (_, i) => host.tile('Custom', 8, i, 4))
      const first = host.tile('Custom', 8, 0, 5)
      const rest = Array.from({ length: 40 }, (_, i) => host.tile('Custom', 8, i, 6).catch(() => null))
      await sleep(5)
      const t0 = Date.now()
      // still waiting, at the bottom; asked for again, it goes ahead
      await Promise.all([host.tile('Custom', 8, 0, 5), first])
      expect(Date.now() - t0).toBeLessThan(200)
      await Promise.all([...busy, ...rest])
    })
    it('drops the oldest of far more than the map can be waiting for', async () => {
      // the first answers wait until all 300 are asked for: otherwise a slow machine frees a place while they are
      const net = slow(30, true)
      const { host, client } = hostWith(net.fetch)
      await client.call('services.configure', { customUrl: 'https://tiles.example/{z}/{x}/{y}' })
      let dropped = 0
      const all = Array.from({ length: 300 }, (_, i) => host.tile('Custom', 9, i, 0).then(() => 'loaded', () => (dropped++, 'dropped')))
      // 8 are loading and 64 wait
      await expect.poll(() => dropped, { timeout: 5000 }).toBe(300 - 8 - 64)
      expect(net.asked.length).toBe(8)
      net.release()
      const got = await Promise.all(all)
      expect(got.filter((g) => g === 'loaded').length).toBe(8 + 64)
      expect(net.asked.length).toBe(8 + 64)
      // each is looked for on disk first, and a few of those answers overtake others: the newest are kept, but for some at the border
      expect(got.slice(24, 300 - 64 - 24).every((g) => g === 'dropped')).toBe(true)
      expect(got.slice(300 - 64 + 24).every((g) => g === 'loaded')).toBe(true)
    })
    it('gives up on a server that does not answer within 5 seconds, as TP, and goes on with the others', async () => {
      const base = await localServer((req, res) => {
        if (req.url?.includes('/9/')) return // never answers
        res.end(png())
      })
      const { host, client } = hostWith(fetch)
      await client.call('services.configure', { customUrl: `${base}/{z}/{x}/{y}` })
      const t0 = Date.now()
      const hung = Array.from({ length: 8 }, (_, i) => host.tile('Custom', 9, i, 0).then(() => 'loaded', (e: unknown) => String(e)))
      await sleep(5)
      expect(await host.tile('Custom', 8, 0, 0)).not.toBeNull()
      const elapsed = Date.now() - t0
      expect(elapsed).toBeGreaterThan(4_500)
      expect(elapsed).toBeLessThan(7_000)
      expect((await Promise.all(hung)).every((h) => /timeout|aborted/i.test(h))).toBe(true)
    }, 15_000)
  })
  it("uses the user's own servers and keys", async () => {
    const net = fakeFetch(() => new Response(png()))
    const { host, client } = hostWith(net.fetch)
    const configured = async () => (await client.call('tiles.providers', {})).filter((p) => p.configured === false).map((p) => p.id)
    expect(await configured()).toEqual(['WMS Custom', 'WMTS Custom', 'Custom', 'MapBox Satellite', 'MapBox User', 'GDAL Custom'])
    expect(await host.tile('MapBox Satellite', 1, 0, 0)).toBeNull()
    await client.call('services.configure', {
      customUrl: 'http://h/{z}/{x}/{-y}?q={q}', wmsUrl: 'http://w/', wmsLayer: 'l', mapboxKey: 'pk.1',
      mapboxStyleUrl: 'https://api.mapbox.com/styles/v1/me/abc.html?title=view&access_token=pk.2#4/1/2',
    })
    expect(await configured()).toEqual(['WMTS Custom', 'GDAL Custom'])
    for (const id of ['Custom', 'WMS Custom', 'MapBox Satellite', 'MapBox User']) await host.tile(id, 2, 1, 0)
    expect(net.urls[0]).toBe('http://h/2/1/3?q=01')
    expect(net.urls[1]).toContain('http://w/?VERSION=1.1.1&REQUEST=GetMap&SERVICE=WMS&layers=l&')
    expect(net.urls.slice(2)).toEqual(['https://a.tiles.mapbox.com/v4/mapbox.satellite/2/1/0.png?access_token=pk.1',
      'https://api.mapbox.com/styles/v1/me/abc/tiles/256/2/1/0?access_token=pk.2'])
    expect(mapboxStyle('nonsense')).toBeUndefined()
  })
  it("takes Google's and Bing's tile versions from their pages, and the shipped ones without", async () => {
    const page = '"https://khms0.googleapis.com/kh?v=1001\\u0026hl=en" "https://khm0.googleapis.com/kh?v=999" "https://mts0.googleapis.com/vt?lyrs=h@555"'
    expect(googleVersions(page)).toEqual({ k: '1001', h: 'h@555' })
    expect(bingVersions('x tilegeneration:14000 y')).toEqual({ map: '14000' })
    const net = fakeFetch((url) => (url.includes('maps/api/js') ? new Response(page) : new Response(jpeg())))
    const { host } = hostWith(net.fetch)
    await host.tile('GoogleSatelliteMap', 1, 0, 0)
    await host.tile('GoogleSatelliteMap', 1, 1, 0)
    expect(net.urls).toEqual(['http://maps.google.com/maps/api/js?v=3.2&sensor=false', 'https://khms0.google.com/kh/v=1001&hl=en&x=0&y=0&z=1&s=',
      'https://khms1.google.com/kh/v=1001&hl=en&x=1&y=0&z=1&s=Gal'])
    const down = fakeFetch((url) => url.includes('maps/api/js') ? Promise.reject(new Error('down')) : new Response(jpeg()))
    await hostWith(down.fetch).host.tile('GoogleSatelliteMap', 1, 0, 0)
    expect(down.urls[1]).toContain('v=955')
  })
})

describe('downloading an area', () => {
  it('fetches every layer, reports progress and puts the area on the list', async () => {
    const net = fakeFetch((url) => (url.includes('api/js') ? new Response('') : url.includes('lyrs') ? new Response(png()) : new Response(jpeg())))
    const { client, dataDir } = hostWith(net.fetch)
    const lists: number[] = []
    client.on('offlineAreas', (a) => lists.push(a.length))
    const seen: string[] = []
    const r = await client.call('offline.download', { name: 'Field', provider: 'GoogleHybridMap', area, minZoom: 0, maxZoom: 2 }, { onProgress: (p) => seen.push(p.text) })
    // 1 + 4 + 4 tiles of two layers
    expect(r).toMatchObject({ fetched: 9, failed: 0, cancelled: false, area: { name: 'Field', minZoom: 0, maxZoom: 2, source: 'Downloaded', area } })
    expect(net.urls.filter((u) => !u.includes('api/js'))).toHaveLength(18)
    expect(seen.at(-1)).toBe('Fetching tile at zoom (2): 4 of 4')
    expect(lists).toEqual([1])
    expect(await client.call('tiles.cacheSize', {})).toEqual({ tiles: 18, bytes: 9 * 9 + 9 * 5 })
    expect(existsSync(join(dataDir, 'tiles/GoogleHybridMap/2/1/1.jpg'))).toBe(true)
    // again: all of it is there, and it is the same area
    const asked = net.urls.length
    expect(await client.call('tiles.prefetch', { provider: 'GoogleHybridMap', area, minZoom: 0, maxZoom: 2 })).toEqual({ fetched: 9, failed: 0 })
    expect(net.urls).toHaveLength(asked)
    expect(await client.call('offline.areas', {})).toHaveLength(1)
  })
  it('counts failures and goes on', async () => {
    const { client } = hostWith(fakeFetch((url) => new Response(png(), { status: url.endsWith('/1/0/0.png') ? 500 : 200 })).fetch)
    expect(await client.call('tiles.prefetch', { provider: 'OpenStreetMap', area, minZoom: 1, maxZoom: 1 })).toEqual({ fetched: 3, failed: 1 })
    expect((await client.call('offline.areas', {}))[0]).toMatchObject({ name: 'Area 0.0000, 0.0000', maxZoom: 1 })
  })
  it('stops when canceled and records only the zooms it finished', async () => {
    const abort = new AbortController()
    const net = fakeFetch(async (url) => {
      if (url.includes('/2/')) abort.abort()
      await sleep(1)
      return new Response(png())
    })
    const { host, client } = hostWith(net.fetch)
    void host
    const call = client.call('offline.download', { name: 'x', provider: 'OpenStreetMap', area, minZoom: 0, maxZoom: 8 }, { signal: abort.signal })
    await call.catch(() => undefined)
    await expect.poll(() => client.call('offline.areas', {})).toMatchObject([{ minZoom: 0, maxZoom: 1 }])
    const asked = net.urls.length
    await sleep(30)
    expect(net.urls).toHaveLength(asked)
    expect(asked).toBeLessThan(10)
  })
  it('refuses when nothing may be downloaded', async () => {
    const { client } = hostWith(noFetch)
    await expect(client.call('tiles.prefetch', { provider: 'Custom', area, minZoom: 1, maxZoom: 1 })).rejects.toThrow('Custom has no server')
    await client.call('services.configure', { offline: true })
    await expect(client.call('tiles.prefetch', { provider: 'OpenStreetMap', area, minZoom: 1, maxZoom: 1 })).rejects.toThrow('cache only')
  })
  it('estimates 15,000 bytes a tile', async () => {
    expect(await hostWith(noFetch).client.call('tiles.estimate', { provider: 'OpenStreetMap', area, minZoom: 0, maxZoom: 1 }))
      .toEqual({ zooms: [{ zoom: 0, tiles: 1 }, { zoom: 1, tiles: 4 }], tiles: 5, bytes: 75_000 })
  })
})

describe('the cache', () => {
  it('lists providers, and clears one by age or whole', async () => {
    const { client, dataDir } = hostWith(noFetch)
    const old = put(join(dataDir, 'tiles/BingMap/1/0/0.jpg'), png())
    put(join(dataDir, 'tiles/BingMap/1/0/1.jpg'), png())
    put(join(dataDir, 'tiles/OviMap/1/0/1.jpg'), jpeg())
    const then = Date.now() / 1000 - 31 * 86_400
    utimesSync(old, then, then)
    expect(await client.call('tiles.cacheList', {})).toEqual([{ provider: 'BingMap', tiles: 2, bytes: 18 }, { provider: 'OviMap', tiles: 1, bytes: 5 }])
    expect(await client.call('tiles.cacheClear', { provider: 'BingMap', olderThanDays: 30 })).toEqual({ removed: 1 })
    expect(existsSync(old)).toBe(false)
    expect(await client.call('tiles.cacheClear', { provider: 'BingMap', olderThanDays: 0 })).toEqual({ removed: 1 })
    expect(await client.call('tiles.cacheSize', {})).toEqual({ tiles: 1, bytes: 5 })
    await expect(client.call('tiles.cacheClear', { provider: '..', olderThanDays: 0 })).rejects.toThrow('Invalid map provider name')
  })
  it('imports a folder of {zoom}/{y}/{x} pictures as the Custom map', async () => {
    const { host, client } = hostWith(noFetch)
    const folder = tempDir()
    put(join(folder, 'a/3/4/7.png'), png(3))
    put(join(folder, 'a/3/4/9.png'), png())
    put(join(folder, 'a/3/4/6.png'), 'not a picture')
    put(join(folder, 'readme.txt'), 'x')
    expect(await client.call('tiles.importFolder', { folder })).toEqual({ added: 1, zooms: [{ zoom: 3, tiles: 1 }] })
    expect(await host.tile('Custom', 3, 7, 4)).toEqual({ data: Buffer.from(png(3)), contentType: 'image/png' })
  })
})
