/** GeoTIFF files as heights and as imagery. TP ExtLibs/Utilities/GeoTiff.cs for the first, GDAL for the second. */
import type { MapArea } from '@tgcs/core/api/services.ts'
import { open } from 'node:fs/promises'
import { fromFile, type GeoTIFF, type GeoTIFFImage } from 'geotiff'
import { toProj4 } from 'geotiff-geokeys-to-proj4'
import proj4 from 'proj4'

type Point = [number, number]
export interface GeoFile {
  path: string
  /** one band of 16 bits or more is heights; 8 bits is a picture */
  kind: 'elevation' | 'imagery'
  width: number
  height: number
  bits: number
  projection: string
  area: MapArea
  /** the size of a pixel in degrees of latitude */
  resolution: number
  /** a place as a pixel: 0, 0 is the first one's top left corner */
  toPixel(lng: number, lat: number): Point
  /** the picture, then its smaller copies */
  levels: GeoTIFFImage[]
  nodata: number | null
  /** what turns its heights into meters */
  vertical: number
  close(): void
}

/** Whether a file starts as a TIFF does, so that others are not parsed. */
async function isTiff(path: string): Promise<boolean> {
  const f = await open(path, 'r')
  try {
    const b = Buffer.alloc(4)
    await f.read(b, 0, 4, 0)
    return ['49492a00', '4d4d002a', '49492b00', '4d4d002b'].includes(b.toString('hex'))
  } finally {
    await f.close()
  }
}

/** Reads a file's header. Throws with the reason when it can't be used. */
export async function openGeoTiff(path: string): Promise<GeoFile> {
  if (!(await isTiff(path))) throw new Error('Not a TIFF file')
  const tiff = await fromFile(path)
  try {
    return await describeFile(path, tiff)
  } catch (e) {
    void tiff.close()
    throw e
  }
}

async function describeFile(path: string, tiff: GeoTIFF): Promise<GeoFile> {
  const image = await tiff.getImage()
  const width = image.getWidth()
  const height = image.getHeight()
  const bits = image.getBitsPerSample()
  const keys = image.getGeoKeys()
  const t = transform(image)
  if (!t || !keys) throw new Error('It has no position')
  // reading a height from its corner or its middle: TP moves PixelIsArea by half a pixel too
  const half = keys.GTRasterTypeGeoKey === 2 ? 0.5 : 0
  const crs = toProj4(keys as Parameters<typeof toProj4>[0])
  if (!crs.proj4 || crs.errors.CRSNotSupported || crs.errors.ProjectionGeoKeyNotSupported) throw new Error('Its projection is not known')
  const p = proj4(crs.proj4)
  const { x: ux, y: uy, z: uz } = crs.conversionParameters
  const det = t.a * t.e - t.b * t.d
  if (!det || !Number.isFinite(det)) throw new Error('Its position makes no sense')
  const toPixel = (lng: number, lat: number): Point => {
    const [x, y] = p.forward([lng, lat]) as Point
    const dx = x / ux - t.c
    const dy = y / uy - t.f
    return [(t.e * dx - t.b * dy) / det + half, (t.a * dy - t.d * dx) / det + half]
  }
  const toPlace = (col: number, row: number): Point => {
    const i = col - half
    const j = row - half
    return p.inverse([(t.a * i + t.b * j + t.c) * ux, (t.d * i + t.e * j + t.f) * uy]) as Point
  }
  const area: MapArea = { west: Infinity, south: Infinity, east: -Infinity, north: -Infinity }
  const STEPS = 16
  for (let i = 0; i <= STEPS; i++) {
    for (const [u, v] of [[i / STEPS, 0], [i / STEPS, 1], [0, i / STEPS], [1, i / STEPS]] as const) {
      const [lng, lat] = toPlace(u * width, v * height)
      area.west = Math.min(area.west, lng)
      area.east = Math.max(area.east, lng)
      area.south = Math.min(area.south, lat)
      area.north = Math.max(area.north, lat)
    }
  }
  if (!Object.values(area).every(Number.isFinite)) throw new Error('Its position makes no sense')
  const samples = image.getSamplesPerPixel()
  const kind = bits === 8 ? 'imagery' : 'elevation'
  if (kind === 'elevation' && ![16, 32, 64].includes(bits)) throw new Error(`${bits} bits a pixel are not supported`)
  if (kind === 'elevation' && samples !== 1) throw new Error(`Pictures of ${bits} bits a color are not supported`)
  const levels = [image]
  for (let i = 1; i < (await tiff.getImageCount()); i++) {
    const smaller = await tiff.getImage(i)
    // a mask has the same shape as the picture it is for
    if (smaller.getSamplesPerPixel() === samples && smaller.getBitsPerSample() === bits && smaller.getWidth() < levels.at(-1)!.getWidth()) levels.push(smaller)
  }
  const citation = (keys.PCSCitationGeoKey ?? keys.GTCitationGeoKey ?? keys.GeogCitationGeoKey) as string | undefined
  const code = (keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey) as number | undefined
  return {
    path, kind, width, height, bits, levels, area, toPixel,
    projection: (code && code !== 32767 ? `EPSG:${code}` : '') + (citation ? `${code && code !== 32767 ? ' ' : ''}${String(citation).replace(/[|\0]+$/, '')}` : '') || crs.proj4,
    resolution: (area.north - area.south) / height, nodata: image.getGDALNoData(), vertical: kind === 'elevation' ? (uz ?? 1) : 1,
    close: () => void tiff.close(),
  }
}

/** x = a*col + b*row + c, y = d*col + e*row + f. */
function transform(image: GeoTIFFImage): { a: number; b: number; c: number; d: number; e: number; f: number } | undefined {
  const dir = image.fileDirectory
  const m = dir.getValue('ModelTransformation') as ArrayLike<number> | undefined
  if (m && m.length >= 8) return { a: m[0]!, b: m[1]!, c: m[3]!, d: m[4]!, e: m[5]!, f: m[7]! }
  const s = dir.getValue('ModelPixelScale') as ArrayLike<number> | undefined
  const t = dir.getValue('ModelTiepoint') as ArrayLike<number> | undefined
  if (!s || !t || t.length < 6) return undefined
  // the tie point is usually the first pixel, but need not be
  return { a: s[0]!, b: 0, c: t[3]! - t[0]! * s[0]!, d: 0, e: -s[1]!, f: t[4]! + t[1]! * s[1]! }
}

export const BLOCK = 256
/** A piece of the heights, a pixel wider than BLOCK so that four neighbors are always in one. */
export async function readBlock(f: GeoFile, bx: number, by: number): Promise<{ data: Float32Array; width: number }> {
  const x = bx * BLOCK
  const y = by * BLOCK
  const window = [x, y, Math.min(x + BLOCK + 1, f.width), Math.min(y + BLOCK + 1, f.height)]
  const [band] = await f.levels[0]!.readRasters({ window, samples: [0], interleave: false })
  const data = Float32Array.from(band as ArrayLike<number>, (v) => (v === f.nodata || !(v >= -1000) ? NaN : v * f.vertical))
  return { data, width: window[2]! - x }
}
