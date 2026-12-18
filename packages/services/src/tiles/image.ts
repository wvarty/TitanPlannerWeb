/** Decoding, sampling and encoding of map pictures, for the maps that have to be redrawn. */
import { decode as decodePng, encode as encodePng, hasPngSignature } from 'fast-png'
import jpeg from 'jpeg-js'
import { imageType, type Tile } from './cache.ts'

/** Red, green, blue, alpha. */
export interface Raster { width: number; height: number; data: Uint8Array; /** it came from a JPEG: no alpha, and it can become one again */ photo?: boolean }

export function decodeImage(b: Uint8Array): Raster | null {
  try {
    if (imageType(b) === 'image/jpeg') return { ...jpeg.decode(b, { useTArray: true, maxResolutionInMP: 64, maxMemoryUsageInMB: 512 }), photo: true }
    if (!hasPngSignature(b)) return null
    return rgba(decodePng(b))
  } catch {
    // half a picture, or a kind that neither reads
    return null
  }
}

function rgba(p: ReturnType<typeof decodePng>): Raster {
  const { width, height, depth, channels, palette, transparency } = p
  const n = width * height
  const out = new Uint8Array(n * 4).fill(255)
  const max = 2 ** depth - 1
  const row = Math.ceil((width * channels * depth) / 8)
  // fast-png leaves samples of less than a byte packed
  const at = (i: number, c: number): number => {
    if (depth >= 8) return p.data[i * channels + c]!
    const x = i % width
    return (p.data[Math.floor(i / width) * row + Math.floor((x * depth) / 8)]! >> (8 - depth - ((x * depth) % 8))) & max
  }
  const gray = channels < 3
  for (let i = 0; i < n; i++) {
    const o = i * 4
    if (palette) {
      const c = palette[at(i, 0)]
      if (!c) continue
      out.set(c, o)
      continue
    }
    const raw = [at(i, 0), gray ? at(i, 0) : at(i, 1), gray ? at(i, 0) : at(i, 2)]
    for (let c = 0; c < 3; c++) out[o + c] = Math.round((raw[c]! * 255) / max)
    if (channels === 2 || channels === 4) out[o + 3] = Math.round((at(i, channels - 1) * 255) / max)
    else if (transparency?.length === channels && raw.slice(0, channels).every((v, c) => v === transparency[c])) out[o + 3] = 0
  }
  return { width, height, data: out }
}

/** A JPEG when nothing is see-through and it started as one; a PNG otherwise. */
export function encodeImage(r: Raster): Tile {
  if (r.photo) {
    let solid = true
    for (let o = 3; o < r.data.length && solid; o += 4) solid = r.data[o] === 255
    if (solid) return { data: new Uint8Array(jpeg.encode(r, 85).data), contentType: 'image/jpeg' }
  }
  return { data: encodePng({ width: r.width, height: r.height, data: r.data, channels: 4, depth: 8 }), contentType: 'image/png' }
}

/** Tiles side by side in one picture. What is missing stays see-through. */
export function crop(tiles: (Raster | null)[], wide: number, size: number): Raster {
  const width = wide * size
  const height = (tiles.length / wide) * size
  const data = new Uint8Array(width * height * 4)
  for (const [i, t] of tiles.entries()) {
    if (!t || t.width !== size || t.height !== size) continue
    const left = (i % wide) * size
    const top = Math.floor(i / wide) * size
    for (let y = 0; y < size; y++) data.set(t.data.subarray(y * size * 4, (y + 1) * size * 4), ((top + y) * width + left) * 4)
  }
  return { width, height, data, photo: tiles.every((t) => !t || t.photo === true) }
}

/**
 * A 256 pixel tile whose pixels are at `places` of another picture, whose own first pixel is at `origin`. `scale` is how many
 * of its pixels one of the tile's covers; more than one are averaged.
 */
export function sample(from: Raster, places: { xs: Float64Array; ys: Float64Array }, origin: { x: number; y: number }, scale: number): Raster {
  const out = new Uint8Array(256 * 256 * 4)
  const taps = Math.min(Math.max(Math.ceil(scale - 0.25), 1), 6)
  const { width, height, data } = from
  for (let o = 0; o < 256 * 256; o++) {
    const px = places.xs[o]!
    const py = places.ys[o]!
    if (Number.isNaN(px) || Number.isNaN(py)) continue
    let [r, g, b, a] = [0, 0, 0, 0]
    for (let t = 0; t < taps * taps; t++) {
      const u = px - origin.x - 0.5 + (((t % taps) + 0.5) / taps - 0.5) * (taps > 1 ? scale : 0)
      const v = py - origin.y - 0.5 + ((Math.floor(t / taps) + 0.5) / taps - 0.5) * (taps > 1 ? scale : 0)
      const x0 = Math.floor(u)
      const y0 = Math.floor(v)
      const fx = u - x0
      const fy = v - y0
      for (let k = 0; k < 4; k++) {
        const x = Math.min(Math.max(x0 + (k & 1), 0), width - 1)
        const y = Math.min(Math.max(y0 + (k >> 1), 0), height - 1)
        const s = (y * width + x) * 4
        const w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy) * data[s + 3]!
        if (!w) continue
        r += data[s]! * w
        g += data[s + 1]! * w
        b += data[s + 2]! * w
        a += w
      }
    }
    if (!a) continue
    const d = o * 4
    out[d] = Math.round(r / a)
    out[d + 1] = Math.round(g / a)
    out[d + 2] = Math.round(b / a)
    out[d + 3] = Math.round(a / (taps * taps))
  }
  return { width: 256, height: 256, data: out, ...(from.photo && { photo: true }) }
}
