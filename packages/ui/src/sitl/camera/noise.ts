/** Four tiling patterns of noise in one RGBA picture: R clouds, G finer detail, B grain, A broad blotches. sitl_video.py noise_texture. */
export const NOISE = 512

/** Always the same numbers, 0..1: the picture is alike each time. (mulberry32) */
export function numbers(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}
/** The Fourier transform of one line of a picture of complex numbers, in place. `n` is a power of two. */
function transform(re: Float64Array, im: Float64Array, from: number, stride: number, n: number): void {
  const at = (i: number) => from + i * stride
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) for (const a of [re, im]) [a[at(i)], a[at(j)]] = [a[at(j)]!, a[at(i)]!]
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = (2 * Math.PI) / size
    for (let k = 0; k < half; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k)
      for (let i = k; i < n; i += size) {
        const a = at(i), b = at(i + half), x = re[b]! * c - im[b]! * s, y = re[b]! * s + im[b]! * c
        re[b] = re[a]! - x
        im[b] = im[a]! - y
        re[a]! += x
        im[a]! += y
      }
    }
  }
}
/** Noise whose detail falls off with its frequency to the power of `beta`, 0..1. */
function pattern(beta: number, random: () => number): Float64Array {
  const n = NOISE, re = new Float64Array(n * n), im = new Float64Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!x && !y) continue
    const f = Math.hypot(Math.min(x, n - x), Math.min(y, n - y)) / n
    const size = Math.sqrt(-2 * Math.log(1 - random())) / f ** beta, turn = 2 * Math.PI * random()
    re[y * n + x] = size * Math.cos(turn)
    im[y * n + x] = size * Math.sin(turn)
  }
  for (let i = 0; i < n; i++) transform(re, im, i * n, 1, n)
  for (let i = 0; i < n; i++) transform(re, im, i, n, n)
  const sorted = re.toSorted(), low = sorted[Math.floor(re.length * 0.005)]!, high = sorted[Math.floor(re.length * 0.995)]!
  return re.map((v) => Math.min(Math.max((v - low) / (high - low), 0), 1))
}
export function noisePicture(seed = 11): Uint8Array {
  const random = numbers(seed), out = new Uint8Array(NOISE * NOISE * 4)
  ;[1.75, 1.2, 0, 2.3].forEach((beta, channel) => {
    const p = beta ? pattern(beta, random) : undefined
    for (let i = 0; i < NOISE * NOISE; i++) out[i * 4 + channel] = (p ? p[i]! : random()) * 255
  })
  return out
}
