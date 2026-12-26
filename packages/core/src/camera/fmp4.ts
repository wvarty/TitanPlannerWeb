/**
 * H.264 and H.265 pictures as fragmented MP4, one fragment for each, for a browser's Media Source: a page that came by http has no WebCodecs.
 * ISO/IEC 14496-12 (boxes), 14496-15 (avcC, hvcC); the parameter sets by ITU-T H.264 7.3.2.1.1 and H.265 7.3.2.2.
 */
const join = (parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
const u16 = (v: number): number[] => [(v >> 8) & 255, v & 255]
const u32 = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
type Part = Uint8Array | readonly number[]
const box = (type: string, ...parts: Part[]): Uint8Array => {
  const all = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)))
  return join([Uint8Array.from([...u32(8 + all.reduce((n, p) => n + p.length, 0)), ...[...type].map((c) => c.charCodeAt(0))]), ...all])
}
const zeros = (n: number): number[] => Array.from({ length: n }, () => 0)

/** The units of an access unit in Annex B, as services/src/video/nal.ts writes it: 00 00 00 01 before each. */
export function units(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  let from = -1
  for (let i = 0; i + 2 < b.length; i++) {
    if (b[i + 2]! > 1) { i += 2; continue }
    if (b[i] !== 0 || b[i + 1] !== 0 || b[i + 2] !== 1) continue
    if (from >= 0) out.push(b.subarray(from, i > from && b[i - 1] === 0 ? i - 1 : i))
    from = i + 3
    i += 2
  }
  if (from >= 0) out.push(b.subarray(from))
  return out.filter((n) => n.length > 0)
}

class Bits {
  readonly #b: number[] = []
  #at = 0
  /** without the 03 that keeps start codes out */
  constructor(nal: Uint8Array) { nal.forEach((v, i) => { if (!(v === 3 && i > 2 && nal[i - 1] === 0 && nal[i - 2] === 0)) this.#b.push(v) }) }
  bytes(from: number, to: number): number[] { return this.#b.slice(from, to) }
  skip(n: number): void { this.#at += n }
  u(n: number): number {
    let v = 0
    for (; n > 0; n--, this.#at++) v = v * 2 + (((this.#b[this.#at >> 3] ?? 0) >> (7 - (this.#at & 7))) & 1)
    return v
  }
  ue(): number {
    let n = 0
    while (n < 32 && !this.u(1)) n++
    return 2 ** n - 1 + this.u(n)
  }
  se(): number { const v = this.ue(); return v & 1 ? (v + 1) / 2 : -v / 2 }
}
export interface Size { width: number; height: number }
const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135])
export function sizeH264(sps: Uint8Array): Size {
  const b = new Bits(sps)
  b.skip(8)
  const profile = b.u(8)
  b.skip(16)
  b.ue()
  let chroma = 1
  if (HIGH.has(profile)) {
    chroma = b.ue()
    if (chroma === 3) b.skip(1)
    b.ue(); b.ue(); b.skip(1)
    if (b.u(1)) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (b.u(1)) for (let j = 0, last = 8, next = 8; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + b.se() + 256) % 256; last = next || last }
  }
  b.ue()
  const order = b.ue()
  if (order === 0) b.ue()
  else if (order === 1) { b.skip(1); b.se(); b.se(); for (let n = b.ue(); n > 0; n--) b.se() }
  b.ue(); b.skip(1)
  const wide = b.ue() + 1, high = b.ue() + 1, frames = b.u(1)
  if (!frames) b.skip(1)
  b.skip(1)
  const [l, r, t, d] = b.u(1) ? [b.ue(), b.ue(), b.ue(), b.ue()] : [0, 0, 0, 0]
  const x = chroma === 1 || chroma === 2 ? 2 : 1, y = (chroma === 1 ? 2 : 1) * (2 - frames)
  return { width: wide * 16 - (l + r) * x, height: high * 16 * (2 - frames) - (t + d) * y }
}
function readH265(sps: Uint8Array): Size & { layers: number; nested: number; profile: number[]; chroma: number; luma: number; colors: number } {
  const b = new Bits(sps)
  b.skip(16 + 4)
  const more = b.u(3), nested = b.u(1), profile = b.bytes(3, 15)
  b.skip(96)
  if (more) {
    const there = Array.from({ length: more }, () => [b.u(1), b.u(1)] as const)
    b.skip((8 - more) * 2)
    for (const [p, l] of there) b.skip(p * 88 + l * 8)
  }
  b.ue()
  const chroma = b.ue()
  if (chroma === 3) b.skip(1)
  const width = b.ue(), height = b.ue(), [l, r, t, d] = b.u(1) ? [b.ue(), b.ue(), b.ue(), b.ue()] : [0, 0, 0, 0]
  return { width: width - (l + r) * (chroma === 1 || chroma === 2 ? 2 : 1), height: height - (t + d) * (chroma === 1 ? 2 : 1), layers: more + 1, nested, profile, chroma, luma: b.ue(), colors: b.ue() }
}
export const sizeH265 = (sps: Uint8Array): Size => { const { width, height } = readH265(sps); return { width, height } }

/** ticks in a second */
export const SCALE = 90_000
const MATRIX = [...u32(0x10000), ...zeros(12), ...u32(0x10000), ...zeros(12), ...u32(0x40000000)]
export interface Film { mime: string; start: Uint8Array<ArrayBuffer>; size: Size }

/** The start of a film, from a key picture, which has its parameter sets with it. `codec` as the services tell it. */
export function startFilm(codec: string, key: Uint8Array): Film | undefined {
  const h264 = codec.startsWith('avc1'), all = units(key), type = (n: Uint8Array) => (h264 ? n[0]! & 31 : (n[0]! >> 1) & 63)
  const of = (t: number) => all.filter((n) => type(n) === t)
  const sps = of(h264 ? 7 : 33), pps = of(h264 ? 8 : 34), first = sps[0]
  if (!first || !pps.length) return undefined
  const listed = (sets: readonly Uint8Array[]): number[] => sets.flatMap((n) => [...u16(n.length), ...n])
  let size: Size, entry: Uint8Array
  if (h264) {
    size = sizeH264(first)
    entry = box('avcC', [1, first[1]!, first[2]!, first[3]!, 0xff, 0xe0 | sps.length, ...listed(sps), pps.length, ...listed(pps)])
  } else {
    const s = readH265(first)
    size = s
    const arrays = [[32, of(32)], [33, sps], [34, pps]] as const
    entry = box('hvcC', [1, ...s.profile, 0xf0, 0, 0xfc, 0xfc | s.chroma, 0xf8 | s.luma, 0xf8 | s.colors, 0, 0, (s.layers << 3) | (s.nested << 2) | 3, arrays.length,
      ...arrays.flatMap(([t, sets]) => [0x80 | t, ...u16(sets.length), ...listed(sets)])])
  }
  const { width, height } = size
  const sample = box(h264 ? 'avc1' : 'hvc1', [...zeros(6), ...u16(1), ...zeros(16), ...u16(width), ...u16(height), ...u32(0x480000), ...u32(0x480000), ...zeros(4), ...u16(1), ...zeros(32), ...u16(24), 0xff, 0xff], entry)
  const table = box('stbl', box('stsd', zeros(4), u32(1), sample), box('stts', zeros(8)), box('stsc', zeros(8)), box('stsz', zeros(12)), box('stco', zeros(8)))
  const media = box('mdia', box('mdhd', zeros(12), u32(SCALE), zeros(4), [0x55, 0xc4, 0, 0]), box('hdlr', zeros(8), [...'vide'].map((c) => c.charCodeAt(0)), zeros(13)),
    box('minf', box('vmhd', [0, 0, 0, 1], zeros(8)), box('dinf', box('dref', zeros(4), u32(1), box('url ', [0, 0, 0, 1]))), table))
  const moov = box('moov', box('mvhd', zeros(12), u32(SCALE), zeros(4), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
    box('trak', box('tkhd', [0, 0, 0, 3], zeros(8), u32(1), zeros(24), MATRIX, u32(width * 65536), u32(height * 65536)), media),
    box('mvex', box('trex', zeros(4), u32(1), u32(1), zeros(12))))
  const letters = [...'isomiso5'].map((c) => c.charCodeAt(0))
  // hvc1: the sets are in the header alone, which is how Safari wants them
  return { mime: `video/mp4; codecs="${codec.replace(/^hev1/, 'hvc1')}"`, start: join([box('ftyp', letters.slice(0, 4), u32(1), letters), moov]), size }
}
/** One picture, `at` and `long` in ticks. */
export function fragment(codec: string, n: number, at: number, long: number, key: boolean, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const h264 = codec.startsWith('avc1')
  const body = join(units(data).filter((x) => { const t = h264 ? x[0]! & 31 : (x[0]! >> 1) & 63; return h264 ? t !== 7 && t !== 8 && t !== 9 : t < 32 || t > 35 }).flatMap((x) => [Uint8Array.from(u32(x.length)), x]))
  const run = (offset: number) => box('moof', box('mfhd', zeros(4), u32(n)), box('traf', box('tfhd', [0, 2, 0, 0], u32(1)), box('tfdt', [1, 0, 0, 0], u32(Math.floor(at / 2 ** 32)), u32(at % 2 ** 32)),
    // the data's place, how long, how big, and whether a decoder may begin here
    box('trun', [0, 0, 7, 1], u32(1), u32(offset), u32(long), u32(body.length), u32(key ? 0x2000000 : 0x1010000))))
  return join([run(run(0).length + 8), box('mdat', body)])
}
