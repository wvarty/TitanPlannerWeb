/** Tells a decoder that an H.264 stream keeps its pictures in order. Cameras often leave that out, and a decoder then holds several back: 140 ms of delay at 30 pictures a second. ITU-T H.264, 7.3.2.1.1 and E.1.1. */
class Bits {
  readonly bits: number[]
  at = 0
  constructor(bytes: readonly number[]) { this.bits = bytes.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1)) }
  u(n: number): number { let v = 0; for (let i = 0; i < n; i++) v = v * 2 + (this.bits[this.at++] ?? 0); return v }
  ue(): number { let zeros = 0; while (this.at < this.bits.length && !this.u(1)) zeros++; return 2 ** zeros - 1 + this.u(zeros) }
  se(): number { const v = this.ue(); return v & 1 ? (v + 1) / 2 : -v / 2 }
}
const ue = (v: number): number[] => { const b = (v + 1).toString(2); return [...'0'.repeat(b.length - 1), ...b].map(Number) }
const plain = (nal: Uint8Array): number[] => { const out: number[] = []; nal.forEach((v, i) => { if (!(v === 3 && i > 2 && nal[i - 1] === 0 && nal[i - 2] === 0)) out.push(v) }); return out }
const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135])

/** The set with "no reordering" in it, or the same one when it says something about that already. */
export function inOrder(sps: Uint8Array): Uint8Array {
  const b = new Bits(plain(sps))
  b.u(8)
  const profile = b.u(8)
  b.u(16); b.ue()
  if (HIGH.has(profile)) {
    const chroma = b.ue()
    if (chroma === 3) b.u(1)
    b.ue(); b.ue(); b.u(1)
    if (b.u(1)) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (b.u(1)) for (let j = 0, last = 8, next = 8; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + b.se() + 256) % 256; last = next || last }
  }
  b.ue()
  const order = b.ue()
  // type 2 is in order by itself
  if (order === 2) return sps
  if (order === 0) b.ue(); else { b.u(1); b.se(); b.se(); for (let n = b.ue(); n > 0; n--) b.se() }
  const references = b.ue()
  b.u(1); b.ue(); b.ue()
  if (!b.u(1)) b.u(1)
  b.u(1)
  if (b.u(1)) { b.ue(); b.ue(); b.ue(); b.ue() }
  let head: number[]
  if (!b.u(1)) head = [...b.bits.slice(0, b.at - 1), 1, 0, 0, 0, 0, 0, 0, 0, 0]
  else {
    if (b.u(1) && b.u(8) === 255) b.u(32)
    if (b.u(1)) b.u(1)
    if (b.u(1)) { b.u(4); if (b.u(1)) b.u(24) }
    if (b.u(1)) { b.ue(); b.ue() }
    if (b.u(1)) b.u(65)
    let hrd = 0
    for (let i = 0; i < 2; i++) if (b.u(1)) { hrd = 1; const n = b.ue() + 1; b.u(8); for (let j = 0; j < n; j++) { b.ue(); b.ue(); b.u(1) } b.u(20) }
    if (hrd) b.u(1)
    b.u(1)
    // it says how many are reordered: that holds
    if (b.u(1) || b.at >= b.bits.length) return sps
    head = b.bits.slice(0, b.at - 1)
  }
  const bits = [...head, 1, 1, ...ue(0), ...ue(0), ...ue(15), ...ue(15), ...ue(0), ...ue(Math.max(1, references)), 1]
  while (bits.length % 8) bits.push(0)
  const out: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    const v = bits.slice(i, i + 8).reduce((a, x) => a * 2 + x, 0)
    if (v <= 3 && out.at(-1) === 0 && out.at(-2) === 0) out.push(3)
    out.push(v)
  }
  return Uint8Array.from(out)
}
/** A slice that shows before one that came earlier may be among these. */
export function isB(slice: Uint8Array): boolean {
  const b = new Bits([...slice.subarray(1, 12)])
  b.ue()
  return b.ue() % 5 === 1
}
