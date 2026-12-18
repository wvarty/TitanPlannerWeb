import { writeArrayBuffer } from 'geotiff'
import { join } from 'node:path'
import proj4 from 'proj4'
import { describe, expect, it } from 'vitest'
import { Elevation } from '../src/elevation/elevation.ts'
import { decodeImage } from '../src/tiles/image.ts'
import { latLngToPixel } from '../src/tiles/mercator.ts'
import { fakeFetch, hostWith, noFetch, png, put, tempDir } from './helpers.ts'

type Meta = Parameters<typeof writeArrayBuffer>[1]
const tiff = (path: string, data: Parameters<typeof writeArrayBuffer>[0], meta: Record<string, unknown>) => put(path, new Uint8Array(writeArrayBuffer(data, meta as unknown as Meta)))
/** Heights on the plane 100 + 10 * column + row, over 0.01 degrees a pixel. */
const plane = (w: number, h: number) => Float32Array.from({ length: w * h }, (_, i) => 100 + 10 * (i % w) + Math.floor(i / w))
const degrees = (w: number, h: number, more: Record<string, unknown> = {}) => ({
  width: w, height: h, ModelPixelScale: [0.01, 0.01, 0], ModelTiepoint: [0, 0, 0, 149, -35, 0], GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2, GTRasterTypeGeoKey: 1,
  BitsPerSample: [32], SampleFormat: [3], ...more,
})
const service = (dir: string, fetch: typeof globalThis.fetch = noFetch) => new Elevation(dir, fetch, new AbortController().signal, { gap: 0 })

describe('GeoTIFF heights', () => {
  it('interpolates between the middles of the pixels', async () => {
    const dir = tempDir()
    tiff(join(dir, 'a.tif'), plane(20, 10), degrees(20, 10))
    const e = service(dir)
    // column 3.5 and row 2.25 counted between middles
    expect(await e.altitude(-35 - 0.01 * 2.75, 149 + 0.01 * 4)).toEqual({ alt: expect.closeTo(137.25, 2), source: 'GeoTIFF' })
    // the half pixel along the edge has the edge's height
    expect((await e.altitude(-35.0001, 149.0001))?.alt).toBeCloseTo(100, 3)
    expect((await e.altitude(-35.0999, 149.1999))?.alt).toBeCloseTo(299, 3)
    expect((await e.geotiffs()).files[0]).toMatchObject({ kind: 'elevation', width: 20, height: 10, bits: 32, projection: expect.stringContaining('EPSG:4326') as string })
  })
  it('counts from the middle of the first pixel for PixelIsPoint, and from a tie point that is not the first', async () => {
    const dir = tempDir()
    tiff(join(dir, 'point.tif'), plane(20, 10), degrees(20, 10, { GTRasterTypeGeoKey: 2 }))
    expect((await service(dir).altitude(-35.02, 149.03))?.alt).toBeCloseTo(132, 3)
    const other = tempDir()
    tiff(join(other, 'tie.tif'), plane(20, 10), degrees(20, 10, { ModelTiepoint: [10, 5, 0, 149, -35, 0] }))
    expect((await service(other).altitude(-35.005, 149.005))?.alt).toBeCloseTo(205, 3)
  })
  it('reads a projected file where it is', async () => {
    const dir = tempDir()
    const utm = '+proj=utm +zone=55 +south +datum=WGS84'
    const [x, y] = proj4(utm, [149.1, -35.3])
    tiff(join(dir, 'utm.tiff'), plane(400, 300), {
      ...degrees(400, 300), GeographicTypeGeoKey: undefined, GTModelTypeGeoKey: 1, ProjectedCSTypeGeoKey: 32755, ModelPixelScale: [30, 30, 0], ModelTiepoint: [0, 0, 0, x!, y!, 0],
    })
    // beyond the first block
    const [lng, lat] = proj4(utm).inverse([x! + 30 * 350.5, y! - 30 * 280.5])
    expect((await service(dir).altitude(lat!, lng!))?.alt).toBeCloseTo(100 + 3500 + 280, 1)
  })
  it('passes over missing heights to the next source, and prefers the finer file', async () => {
    const dir = tempDir()
    const holes = plane(20, 10)
    holes.fill(-9999, 0, 100)
    tiff(join(dir, 'fine.tif'), holes, degrees(20, 10, { GDAL_NODATA: '-9999' }))
    tiff(join(dir, 'coarse.tif'), new Float32Array(16).fill(7), degrees(4, 4, { ModelPixelScale: [0.1, 0.1, 0] }))
    put(join(dir, 'broken.tif'), png())
    const e = service(dir)
    expect((await e.altitude(-35.02, 149.1))?.alt).toBe(7)
    expect((await e.altitude(-35.08, 149.1))?.alt).toBeGreaterThan(150)
    const { files, skipped } = await e.geotiffs()
    expect(files).toHaveLength(2)
    expect(skipped).toEqual([{ path: join(dir, 'broken.tif'), why: 'Not a TIFF file' }])
  })
  it('lists the cells of an area that are not there, and asks for none', async () => {
    const net = fakeFetch(() => new Response('', { status: 500 }))
    const dir = tempDir()
    const { client } = hostWith(net.fetch, dir)
    put(join(dir, 'srtm/S36E149.hgt'), png())
    tiff(join(dir, 'srtm/whole.tif'), new Float32Array(9).fill(1), degrees(3, 3, { ModelPixelScale: [0.5, 0.5, 0], ModelTiepoint: [0, 0, 0, 150, -34.5, 0] }))
    const missing = await client.call('elevation.missing', { area: { west: 148.5, south: -35.5, east: 150.5, north: -34.6 } })
    expect(missing.map((m) => m.name)).toEqual(['S36E148', 'S35E148', 'S35E149'])
    expect(missing[0]!.area).toEqual({ west: 148, south: -36, east: 149, north: -35 })
    expect(net.urls).toEqual([])
    expect((await client.call('elevation.models', {})).files.map((f) => f.name)).toEqual(['whole.tif'])
  })
})

describe('the GDAL Custom map', () => {
  it("draws the user's pictures, the sharpest on top, as solid as asked", async () => {
    const dataDir = tempDir()
    const folder = tempDir()
    const rgb = (w: number, h: number, c: number[]) => Uint8Array.from({ length: w * h * 3 }, (_, i) => c[i % 3]!)
    const picture = { GeographicTypeGeoKey: 4326, GTModelTypeGeoKey: 2, GTRasterTypeGeoKey: 1, BitsPerSample: [8, 8, 8], SampleFormat: [1, 1, 1], SamplesPerPixel: 3, PhotometricInterpretation: 2 }
    tiff(join(folder, 'wide.tif'), rgb(40, 40, [200, 10, 10]), { ...picture, width: 40, height: 40, ModelPixelScale: [0.01, 0.01, 0], ModelTiepoint: [0, 0, 0, 149, -35, 0] })
    tiff(join(folder, 'sharp.tif'), rgb(100, 100, [10, 10, 200]), { ...picture, width: 100, height: 100, ModelPixelScale: [0.001, 0.001, 0], ModelTiepoint: [0, 0, 0, 149, -35, 0] })
    const { host, client } = hostWith(noFetch, dataDir)
    await client.call('services.configure', { imageryFolder: folder, imageryOpacity: 0.5 })
    expect((await client.call('tiles.providers', {})).find((p) => p.id === 'GDAL Custom')).toMatchObject({ configured: true, layers: ['GoogleSatelliteMap', 'GDAL Custom'] })
    const color = async (lat: number, lng: number) => {
      const p = latLngToPixel(lat, lng, 12)
      const t = await host.tile('GDAL Custom', 12, Math.floor(p.x / 256), Math.floor(p.y / 256))
      return t && [...decodeImage(t.data)!.data.subarray(((p.y % 256) * 256 + (p.x % 256)) * 4).subarray(0, 4)]
    }
    expect(await color(-35.05, 149.05)).toEqual([10, 10, 200, 128])
    expect(await color(-35.2, 149.2)).toEqual([200, 10, 10, 128])
    expect(await color(-36, 149.2)).toBeNull()
  })
})
