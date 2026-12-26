import type { OfflineArea } from '@tgcs/core/api/services.ts'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ZipReader, ZipWriter } from '../src/zip.ts'
import { hostWith, jpeg, noFetch, png, put, tempDir } from './helpers.ts'

/** As TP writes offlinemaps.json. */
const region = {
  Id: '0123456789abcdef0123456789abcdef', Name: 'Field', Provider: 'GoogleHybridMap', TopLat: 1, LeftLng: -1, BottomLat: -1, RightLng: 1,
  MinZoom: 1, MaxZoom: 2, Created: '2026-12-01T10:00:00+11:00', Source: 'Downloaded',
}
async function withArea() {
  const dataDir = tempDir()
  put(join(dataDir, 'offlinemaps.json'), JSON.stringify([region, { Name: 'no provider' }]))
  for (const p of ['GoogleSatelliteMap', 'GoogleHybridMap']) {
    for (const [z, y, x] of [[1, 0, 0], [1, 0, 1], [2, 1, 1], [2, 0, 0]]) put(join(dataDir, 'tiles', p, `${z}/${y}/${x}.jpg`), p === 'GoogleHybridMap' ? png(x) : jpeg(x))
  }
  return hostWith(noFetch, dataDir)
}
async function pack(entries: [string, string | Uint8Array][], name = 'pack.mappack'): Promise<string> {
  const file = join(tempDir(), name)
  const zip = await ZipWriter.create(file)
  for (const [n, d] of entries) await zip.add(n, typeof d === 'string' ? Buffer.from(d) : d, typeof d === 'string')
  await zip.finish()
  return file
}

describe('offline areas', () => {
  it("reads TP's offlinemaps.json and counts what is on disk", async () => {
    const { client } = await withArea()
    const [a, ...rest] = await client.call('offline.areas', {})
    expect(rest).toEqual([])
    expect(a).toEqual<OfflineArea>({
      id: region.Id, name: 'Field', provider: 'GoogleHybridMap', area: { west: -1, south: -1, east: 1, north: 1 }, minZoom: 1, maxZoom: 2,
      created: Date.parse('2026-11-30T23:00:00Z'), source: 'Downloaded',
    })
    // 2 layers of 4 + 4 tiles; the one at 2/0/0 is outside
    expect(await client.call('offline.stats', { id: region.Id })).toEqual({ tiles: 6, bytes: 3 * 5 + 3 * 9, expected: 16 })
    expect(await client.call('offline.preview', { id: region.Id, maxTilesPerSide: 2 })).toEqual({
      zoom: 2, x1: 1, y1: 1, x2: 2, y2: 2, layers: ['GoogleSatelliteMap', 'GoogleHybridMap'], present: [[0, 1, 1], [1, 1, 1]], partial: false,
    })
    expect(await client.call('offline.preview', { id: region.Id, maxTilesPerSide: 1 })).toMatchObject({ zoom: 1, x1: 0, x2: 0, partial: true })
  })
  it('renames and removes an area, with or without its tiles', async () => {
    const { client, dataDir } = await withArea()
    await client.call('offline.rename', { id: region.Id, name: 'Paddock' })
    expect(JSON.parse(readFileSync(join(dataDir, 'offlinemaps.json'), 'utf8'))).toEqual([{ ...region, Name: 'Paddock', Created: '2026-11-30T23:00:00.000Z' }])
    expect(await client.call('offline.remove', { id: region.Id, tiles: true })).toEqual({ deleted: 6 })
    expect(await client.call('offline.areas', {})).toEqual([])
    expect(existsSync(join(dataDir, 'tiles/GoogleHybridMap/2/0/0.jpg'))).toBe(true)
    await expect(client.call('offline.stats', { id: region.Id })).rejects.toThrow('no longer in the list')
  })
  it("doesn't overwrite a list it can't read", async () => {
    const dataDir = tempDir()
    const file = put(join(dataDir, 'offlinemaps.json'), '[{"Name": ')
    const { client } = hostWith(noFetch, dataDir)
    await expect(client.call('offline.areas', {})).rejects.toThrow("Can't read")
    expect(readFileSync(file, 'utf8')).toBe('[{"Name": ')
  })
})

describe('.mappack', () => {
  it('goes out and comes back', async () => {
    const { client } = await withArea()
    const file = join(tempDir(), 'field.mappack')
    const r = await client.call('offline.export', { ids: [region.Id], file })
    expect(r).toEqual({ tiles: 6, bytes: statSync(file).size, cancelled: false })
    const zip = await ZipReader.open(file)
    expect(zip.entries.map((e) => e.name).sort()).toEqual(['manifest.json', ...['GoogleHybridMap', 'GoogleSatelliteMap'].flatMap((p) => [`tiles/${p}/1/0/0.jpg`, `tiles/${p}/1/0/1.jpg`, `tiles/${p}/2/1/1.jpg`])])
    expect(zip.entries.at(-1)?.name).toBe('manifest.json')
    expect(zip.entries[0]?.method).toBe(0)
    const manifest = JSON.parse((await zip.read(zip.entries.at(-1)!)).toString()) as Record<string, unknown>
    expect(manifest).toMatchObject({ Format: 'TitanPlanner.OfflineMapPack', Version: 1, TileCount: 6, Regions: [{ Provider: 'GoogleHybridMap', TopLat: 1, MaxZoom: 2 }] })
    await zip.close()

    const other = hostWith(noFetch)
    expect(await other.client.call('offline.inspect', { file })).toMatchObject({ tiles: 6, providers: ['GoogleHybridMap', 'GoogleSatelliteMap'], areas: [{ name: 'Field' }] })
    const first = await other.client.call('offline.import', { file, overwrite: false })
    expect(first).toMatchObject({ added: 6, skipped: 0, ignored: 0, cancelled: false, unknownProviders: [], areas: [{ name: 'Field', source: 'Imported from field.mappack' }] })
    expect(first.areas[0]!.id).not.toBe(region.Id)
    expect(await other.host.tile('GoogleHybridMap', 2, 1, 1)).toEqual({ data: Buffer.from(png(1)), contentType: 'image/png' })
    expect(await other.client.call('offline.import', { file, overwrite: false })).toMatchObject({ added: 0, skipped: 6 })
    expect(await other.client.call('offline.import', { file, overwrite: true })).toMatchObject({ added: 6, skipped: 0 })
    expect(await other.client.call('offline.areas', {})).toHaveLength(1)
  })
  it('never writes outside the cache folder', async () => {
    const file = await pack([
      ['tiles/../1/0/0.jpg', png()], ['tiles/../../evil/1/0/0.jpg', png()], ['../tiles/BingMap/1/0/0.jpg', png()], ['tiles\\..\\1\\0\\0.jpg', png()],
      ['/tiles/BingMap/1/0/0.jpg', png()], ['tiles/C:/1/0/0.jpg', png()], ['tiles/BingMap /1/0/0.jpg', png()], ['tiles/BingMap/1/0/0.exe', png()],
      ['tiles/BingMap\\1\\0\\1.png', png(4)],
    ], 'evil.mappack')
    const { client, dataDir } = hostWith(noFetch)
    expect(await client.call('offline.import', { file, overwrite: true })).toMatchObject({ added: 1, ignored: 8 })
    expect(readdirSync(dataDir).sort()).toEqual(['offlinemaps.json', 'tiles'])
    expect(readdirSync(join(dataDir, 'tiles'))).toEqual(['BingMap'])
    // a .png in a pack is still {x}.jpg in the cache
    expect(readdirSync(join(dataDir, 'tiles/BingMap/1/0'))).toEqual(['1.jpg'])
  })
  it('finds what a pack without a manifest covers, and names providers it lacks', async () => {
    const file = await pack([['tiles/OviMap/4/2/3.jpg', png()], ['tiles/OviMap/5/6/7.jpg', png()], ['tiles/OviMap/5/5/6.jpg', png()], ['tiles/Moon/1/0/0.jpg', png()]], 'north field.mappack')
    const { client } = hostWith(noFetch)
    const r = await client.call('offline.import', { file, overwrite: false })
    expect(r.unknownProviders).toEqual(['Moon'])
    expect(r.areas).toMatchObject([{ name: 'north field', provider: 'OviMap', minZoom: 4, maxZoom: 5 }])
    expect(await client.call('offline.stats', { id: r.areas[0]!.id })).toMatchObject({ tiles: 3 })
  })
  it('leaves nothing behind when an export is canceled', async () => {
    const { client } = await withArea()
    const dir = tempDir()
    const signal = AbortSignal.abort()
    await client.call('offline.export', { ids: [region.Id], file: join(dir, 'x.mappack') }, { signal }).catch(() => undefined)
    await expect.poll(() => readdirSync(dir)).toEqual([])
  })
  it('refuses damaged files', async () => {
    const { client } = hostWith(noFetch)
    const good = await pack([['tiles/OviMap/4/2/3.jpg', png()]])
    const bytes = readFileSync(good)
    const bad = Buffer.from(bytes)
    bad[bytes.indexOf(png())] = 0
    for (const b of [Buffer.from('hello'), bytes.subarray(0, -30), bad]) {
      await expect(client.call('offline.import', { file: put(join(tempDir(), 'x.mappack'), b), overwrite: false })).rejects.toThrow()
    }
  })
})

describe('zip', () => {
  it('writes and reads more entries than a plain zip can hold', async () => {
    const file = join(tempDir(), 'big.zip')
    const zip = await ZipWriter.create(file)
    for (let i = 0; i < 65_600; i++) await zip.add(`${i}`, Uint8Array.of(i & 255))
    await zip.finish()
    const r = await ZipReader.open(file)
    expect(r.entries).toHaveLength(65_600)
    expect((await r.read(r.entries[65_599]!))[0]).toBe(65_599 & 255)
    await r.close()
  }, 30_000)
})
