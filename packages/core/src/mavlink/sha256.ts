/** Synchronous SHA-256 (FIPS 180-4). `core` runs in browsers too, whose crypto.subtle is asynchronous. */
const K = new Uint32Array(64)
const H0 = new Uint32Array(8)
{
  const frac = (x: number) => Math.floor((x - Math.floor(x)) * 2 ** 32)
  let n = 0
  for (let c = 2; n < 64; c++) {
    let prime = true
    for (let d = 2; d * d <= c; d++) if (c % d === 0) { prime = false; break }
    if (!prime) continue
    if (n < 8) H0[n] = frac(Math.sqrt(c))
    K[n++] = frac(Math.cbrt(c))
  }
}

export function sha256(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((s, p) => s + p.length, 0)
  const buf = new Uint8Array(((len + 8) >> 6 << 6) + 64)
  let at = 0
  for (const p of parts) {
    buf.set(p, at)
    at += p.length
  }
  buf[len] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(buf.length - 8, Math.floor((len * 8) / 2 ** 32))
  view.setUint32(buf.length - 4, (len * 8) >>> 0)
  const h = H0.slice()
  const w = new Uint32Array(64)
  const rot = (x: number, n: number) => (x >>> n) | (x << (32 - n))
  for (let o = 0; o < buf.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(o + i * 4)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!
      const b = w[i - 2]!
      w[i] = w[i - 16]! + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[i - 7]! + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10))
    }
    let [a, b, c, d, e, f, g, k] = h as unknown as [number, number, number, number, number, number, number, number]
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    ;[a, b, c, d, e, f, g, k].forEach((v, i) => (h[i] = h[i]! + v))
  }
  const out = new Uint8Array(32)
  const ov = new DataView(out.buffer)
  h.forEach((v, i) => ov.setUint32(i * 4, v))
  return out
}
