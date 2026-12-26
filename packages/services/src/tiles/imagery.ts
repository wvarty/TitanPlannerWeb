/** The "GDAL Custom" map: the user's own GeoTIFF pictures. TP ExtLibs/Utilities/GDAL.cs. */
import { sample, type Raster } from './image.ts'
import { spacing, warp } from './grids.ts'
import type { GeoFile } from '../geotiff.ts'
import type { MapArea } from '@tgcs/core/api/services.ts'
import { tileBox } from './mercator.ts'

/** TP's limit: the pictures one tile is made from */
const MOST = 50
const overlaps = (a: MapArea, [west, south, east, north]: readonly number[]): boolean => a.west <= east! && a.east >= west! && a.south <= north! && a.north >= south!

/** One tile of every picture there, the sharpest on top. */
export async function imageryTile(files: readonly GeoFile[], z: number, x: number, y: number, opacity: number): Promise<Raster | null> {
  const box = tileBox(x, y, z)
  const here = files.filter((f) => f.kind === 'imagery' && overlaps(f.area, box)).sort((a, b) => b.resolution - a.resolution).slice(-MOST)
  let out: Raster | null = null
  for (const f of here) {
    const top = await draw(f, z, x, y)
    if (!top) continue
    out = out ? over(out, top) : top
  }
  if (out) for (let o = 3; o < out.data.length; o += 4) out.data[o] = Math.round(out.data[o]! * opacity)
  return out
}

async function draw(f: GeoFile, z: number, x: number, y: number): Promise<Raster | null> {
  const { west, south, east, north } = f.area
  const places = warp(z, x, y, (lng, lat) => (lng < west || lng > east || lat < south || lat > north ? undefined : f.toPixel(lng, lat)))
  const { xs, ys } = places
  const step = spacing(places)
  if (Number.isNaN(step)) return null
  // the smallest copy that is still as sharp as the tile
  const level = f.levels.findLast((l) => f.width / l.getWidth() <= Math.max(step, 1) * 1.2) ?? f.levels[0]!
  const shrink = f.width / level.getWidth()
  const shrinkY = f.height / level.getHeight()
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let o = 0; o < xs.length; o++) {
    if (!(xs[o]! >= 0 && ys[o]! >= 0 && xs[o]! < f.width && ys[o]! < f.height)) {
      xs[o] = NaN
      continue
    }
    const u = (xs[o]! /= shrink)
    const v = (ys[o]! /= shrinkY)
    x1 = Math.min(x1, u)
    x2 = Math.max(x2, u)
    y1 = Math.min(y1, v)
    y2 = Math.max(y2, v)
  }
  if (x1 > x2) return null
  const window = [Math.max(Math.floor(x1) - 1, 0), Math.max(Math.floor(y1) - 1, 0), Math.min(Math.ceil(x2) + 1, level.getWidth()), Math.min(Math.ceil(y2) + 1, level.getHeight())]
  // without smaller copies a whole survey would be read at full size for one tile
  const wide = window[2]! - window[0]!
  const high = window[3]! - window[1]!
  const less = Math.max(1, Math.max(wide, high) / 2048)
  const width = Math.max(1, Math.round(wide / less))
  const height = Math.max(1, Math.round(high / less))
  const samples = level.getSamplesPerPixel()
  const palette = level.fileDirectory.hasTag('ColorMap')
  const plain = samples <= 2 && !palette
  const pixels = (plain
    ? await level.readRasters({ window, width, height, interleave: true })
    : await level.readRGB({ window, width, height, interleave: true, enableAlpha: samples === 4 })) as unknown as ArrayLike<number>
  const n = width * height
  const bands = pixels.length / n
  const white = level.fileDirectory.getValue('PhotometricInterpretation') === 0
  const data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const at = (c: number) => pixels[i * bands + c]!
    const [r, g, b] = plain ? [at(0), at(0), at(0)] : [at(0), at(1), at(2)]
    data[i * 4] = white && plain ? 255 - r : r
    data[i * 4 + 1] = white && plain ? 255 - g : g
    data[i * 4 + 2] = white && plain ? 255 - b : b
    const gone = f.nodata !== null && r === f.nodata && g === f.nodata && b === f.nodata
    data[i * 4 + 3] = gone ? 0 : bands === 4 || (plain && bands === 2) ? at(bands - 1) : 255
  }
  const sx = wide / width
  const sy = high / height
  for (let o = 0; o < xs.length; o++) {
    xs[o] = (xs[o]! - window[0]!) / sx
    ys[o] = (ys[o]! - window[1]!) / sy
  }
  return sample({ width, height, data }, places, { x: 0, y: 0 }, step / shrink / sx)
}

/** One picture over another. */
function over(under: Raster, top: Raster): Raster {
  const a = under.data
  const b = top.data
  for (let o = 0; o < a.length; o += 4) {
    const ta = b[o + 3]! / 255
    if (!ta) continue
    const ua = (a[o + 3]! / 255) * (1 - ta)
    const sum = ta + ua
    for (let c = 0; c < 3; c++) a[o + c] = Math.round((b[o + c]! * ta + a[o + c]! * ua) / sum)
    a[o + 3] = Math.round(sum * 255)
  }
  return under
}
