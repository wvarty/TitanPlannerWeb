/**
 * The clouds: a density texture that tiles, the layers it is drawn in and how high they sit. How much sky a threshold leaves
 * clear depends on the noise, so the threshold for a wanted share is measured on the texture with the shader's own sampling.
 * TP Scene/CloudField.cs.
 */
export interface CloudLayer {
  /** meters above the lowest */
  height: number
  /** meters of one tile of the texture, east and north: a stretched one makes streaks */
  scaleX: number
  scaleY: number
  /** the finer second sampling, as a share of the scale */
  detail: number
  /** the density below which the sky shows, at full cloud density */
  coverage: number
  /** how soft the edges are, in density */
  softness: number
  opacity: number
  /** drift in m/s, east and north */
  windX: number
  windY: number
}
/** Cumulus, then patchy mid-level cloud, then thin high streaks. */
export const CLOUD_LAYERS: readonly CloudLayer[] = [
  { height: 0, scaleX: 14000, scaleY: 14000, detail: 0.29, coverage: 0.451, softness: 0.11, opacity: 0.93, windX: 7, windY: 2 },
  { height: 1800, scaleX: 22000, scaleY: 22000, detail: 0.33, coverage: 0.5, softness: 0.16, opacity: 0.62, windX: 11, windY: -3 },
  { height: 5000, scaleX: 52000, scaleY: 13000, detail: 0.21, coverage: 0.494, softness: 0.22, opacity: 0.42, windX: 19, windY: 6 },
]
/** A third, much larger sampling moves the coverage, so the sky has cloudy and clear stretches. */
export const WEATHER_SCALE = 0.17
export const WEATHER_STRENGTH = 0.12
export const DETAIL_WEIGHT = 0.25
/** Multiples of the wind: the detail goes a little faster, so that clouds change shape, and the weather slower than the clouds in it. */
export const DETAIL_DRIFT = 1.4
export const WEATHER_DRIFT = 0.5
/** Where a layer thins out, as shares of the view radius */
export const CLOUD_FADE = { start: 0.35, end: 0.85 }
export const CLOUD_TEXTURE = 256
export const CLOUD_SEED = 1729
export const MAX_DENSITY = 100
export const DEFAULT_DENSITY = 50

/** The lowest layer: 1500 m over the ground and 1000 m over the vehicle at least. */
export const cloudBase = (ground: number, vehicle: number): number => Math.max(ground + 1500, vehicle + 1000)

/** .NET's Random with a seed (Knuth's subtractive generator), so that the clouds are TP's. */
export function dotnetRandom(seed: number): () => number {
  const BIG = 2147483647
  const table = new Int32Array(56)
  let j = 161803398 - Math.abs(seed)
  table[55] = j
  for (let i = 1, k = 1; i < 55; i++) {
    const at = (21 * i) % 55
    table[at] = k
    k = j - k
    if (k < 0) k += BIG
    j = table[at]!
  }
  for (let round = 1; round < 5; round++) {
    for (let i = 1; i < 56; i++) {
      const v = (table[i]! - table[1 + ((i + 30) % 55)]!) | 0
      table[i] = v < 0 ? v + BIG : v
    }
  }
  let a = 0
  let b = 21
  return () => {
    if (++a >= 56) a = 1
    if (++b >= 56) b = 1
    let v = (table[a]! - table[b]!) | 0
    if (v === BIG) v--
    if (v < 0) v += BIG
    table[a] = v
    return v * (1 / BIG)
  }
}

function hash(x: number, y: number, period: number, octave: number): number {
  const wrap = (v: number) => ((v % period) + period) % period
  let h = (Math.imul(wrap(x), 374761393) + Math.imul(wrap(y), 668265263) + Math.imul(octave, 1274126177)) | 0
  h = Math.imul(h ^ (h >> 13), 1274126177)
  return (h ^ (h >> 16)) & 255
}
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)

/** size x size densities from 0 to 1: fractal gradient noise, every octave periodic over the texture. */
export function cloudTexture(size: number, seed: number): Float32Array {
  const next = dotnetRandom(seed)
  const angles = Array.from({ length: 256 }, () => next() * Math.PI * 2)
  const gx = angles.map(Math.cos)
  const gy = angles.map(Math.sin)
  const noise = (x: number, y: number, period: number, octave: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = x - x0, fy = y - y0
    const at = (i: number, j: number) => {
      const g = hash(x0 + i, y0 + j, period, octave)
      return gx[g]! * (fx - i) + gy[g]! * (fy - j)
    }
    const u = fade(fx)
    const top = at(0, 0) + (at(1, 0) - at(0, 0)) * u
    return top + (at(0, 1) + (at(1, 1) - at(0, 1)) * u - top) * fade(fy)
  }
  const raw = new Float64Array(size * size)
  let min = Infinity
  let max = -Infinity
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let o = 0, amplitude = 1, period = 4; o < 5; o++, amplitude /= 2, period *= 2) sum += amplitude * noise((x / size) * period, (y / size) * period, period, o)
      raw[y * size + x] = sum
      min = Math.min(min, sum)
      max = Math.max(max, sum)
    }
  }
  return Float32Array.from(raw, (v) => (v - min) / Math.max(1e-9, max - min))
}

const GRID = 120
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** As the graphics card samples it: it wraps, and is bilinear between the texels' middles. */
function sample(texture: Float32Array, size: number, u: number, v: number): number {
  const x = (u - Math.floor(u)) * size - 0.5
  const y = (v - Math.floor(v)) * size - 0.5
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const at = (i: number, j: number) => texture[((y0 + j + size) % size) * size + ((x0 + i + size) % size)]!
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * (x - x0)
  return top + (at(0, 1) + (at(1, 1) - at(0, 1)) * (x - x0) - top) * (y - y0)
}
/** The shader's density and weather, in pairs, on a grid over one period of the weather. */
function samples(layer: CloudLayer, texture: Float32Array, size: number): Float64Array {
  const out = new Float64Array(GRID * GRID * 2)
  for (let y = 0, o = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const u = (x + 0.5) / GRID / WEATHER_SCALE
      const v = (y + 0.5) / GRID / WEATHER_SCALE
      const shape = sample(texture, size, u, v)
      out[o++] = shape + (sample(texture, size, u / layer.detail, v / layer.detail) - shape) * DETAIL_WEIGHT
      out[o++] = sample(texture, size, u * WEATHER_SCALE, v * WEATHER_SCALE)
    }
  }
  return out
}
function share(layer: CloudLayer, at: Float64Array, coverage: number): number {
  let sum = 0
  for (let i = 0; i < at.length; i += 2) {
    const c = coverage + (0.5 - at[i + 1]!) * 2 * WEATHER_STRENGTH
    sum += smoothstep(c, c + layer.softness, at[i]!)
  }
  return sum / (at.length / 2)
}
/** The share of the sky a layer covers with a threshold. */
export const cloudCover = (layer: CloudLayer, texture: Float32Array, size: number, coverage: number): number => share(layer, samples(layer, texture, size), coverage)
/** Each layer's threshold for a cloud density from 0 to 100: what it covers at full density, scaled. */
export function cloudCoverages(texture: Float32Array, size: number, density: number): number[] {
  return CLOUD_LAYERS.map((layer) => {
    const at = samples(layer, texture, size)
    const target = (share(layer, at, layer.coverage) * Math.max(0, density)) / MAX_DENSITY
    let low = -1
    let high = 2
    for (let i = 0; i < 30; i++) {
      const mid = (low + high) / 2
      if (share(layer, at, mid) > target) low = mid
      else high = mid
    }
    return (low + high) / 2
  })
}
