/** Video over RTP: RFC 3550, H.264 (RFC 6184, non-interleaved), H.265 (RFC 7798) and JPEG (RFC 2435). */
import { join, Pictures, type Codec, type Emit } from './nal.ts'

/** A packet is waited for while this many later ones arrive, or this long. */
const REORDER = 32, WAIT = 60
interface Packet { seq: number; marker: boolean; time: number; payload: Uint8Array }

export function parseRtp(b: Uint8Array): (Packet & { ssrc: number; type: number }) | null {
  if (b.length < 12 || b[0]! >> 6 !== 2) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), type = b[1]! & 127
  // RTCP on the same port (RFC 5761)
  if (type >= 72 && type <= 76) return null
  let from = 12 + (b[0]! & 15) * 4, to = b.length
  if (b[0]! & 16) { if (from + 4 > to) return null; from += 4 + v.getUint16(from + 2) * 4 }
  if (b[0]! & 32) to -= b[to - 1]!
  return from > to ? null : { seq: v.getUint16(2), marker: b[1]! >> 7 === 1, time: v.getUint32(4), ssrc: v.getUint32(8), type, payload: b.subarray(from, to) }
}

/** Puts the packets into order and the payload into pictures. */
export class RtpReceiver {
  #take: (p: Packet) => void
  #lose: () => void
  #next = -1
  #ssrc = -1
  #held = new Map<number, { p: Packet; at: number }>()
  #timer: NodeJS.Timeout | undefined
  lost = 0
  /** `sets` are the parameter sets an SDP gave. */
  constructor(codec: Codec | 'JPEG', emit: Emit, sets: readonly Uint8Array[] = []) {
    const d = codec === 'JPEG' ? jpeg(emit) : nals(codec, emit, sets)
    this.#take = d.take; this.#lose = d.lose
  }

  push(data: Uint8Array): void {
    const p = parseRtp(data)
    if (!p) return
    if (p.ssrc !== this.#ssrc) { this.#ssrc = p.ssrc; this.#held.clear(); this.#next = p.seq; this.#lose() }
    const ahead = (p.seq - this.#next) & 0xffff
    if (ahead > 0x8000) {
      // late or twice; far behind, the sender began anew
      if (ahead > 0xffff - 1000) return
      this.#held.clear(); this.#next = p.seq; this.#lose()
    }
    // the socket's buffer may be used again
    this.#held.set(p.seq, { p: { ...p, payload: p.payload.slice() }, at: Date.now() })
    this.#run()
  }
  #run(): void {
    clearTimeout(this.#timer)
    for (;;) {
      const held = this.#held.get(this.#next)
      if (held) {
        this.#held.delete(this.#next)
        this.#next = (this.#next + 1) & 0xffff
        this.#take(held.p)
        continue
      }
      if (!this.#held.size) return
      const oldest = Math.min(...[...this.#held.values()].map((h) => h.at)), wait = oldest + WAIT - Date.now()
      if (this.#held.size <= REORDER && wait > 0) { this.#timer = setTimeout(() => { this.#run() }, wait); return }
      const gap = Math.min(...[...this.#held.keys()].map((s) => (s - this.#next) & 0xffff))
      this.lost += gap
      this.#next = (this.#next + gap) & 0xffff
      this.#lose()
    }
  }
  close(): void { clearTimeout(this.#timer); this.#held.clear() }
}

interface Depacketizer { take: (p: Packet) => void; lose: () => void }
function nals(codec: Codec, emit: Emit, sets: readonly Uint8Array[]): Depacketizer {
  const pictures = new Pictures(codec, emit), h264 = codec === 'H264', head = h264 ? 1 : 2
  for (const s of sets) pictures.set(s)
  let parts: Uint8Array[] = [], time = -1, broken = false
  const aggregate = (b: Uint8Array): void => {
    for (let at = head; at + 2 <= b.length;) {
      const n = (b[at]! << 8) | b[at + 1]!
      if (n) pictures.nal(b.subarray(at + 2, at + 2 + n))
      at += 2 + n
    }
  }
  return {
    lose: () => { broken = true; parts = [] },
    take: ({ payload: b, marker, time: t }) => {
      if (t !== time && time !== -1) { if (broken) pictures.drop(); else pictures.end() }
      // what was lost may have been the start of this picture as well; its slices that came are worth more than nothing
      if (t !== time) { time = t; broken = false; parts = [] }
      if (b.length <= head) return
      const type = h264 ? b[0]! & 31 : (b[0]! >> 1) & 63
      if (type === (h264 ? 24 : 48)) aggregate(b)
      else if (type === (h264 ? 28 : 49)) {
        const fu = b[head]!, first = fu >> 7 === 1
        if (first) {
          const inner = h264 ? [(b[0]! & 0xe0) | (fu & 31)] : [(b[0]! & 0x81) | ((fu & 63) << 1), b[1]!]
          parts = [Uint8Array.from(inner)]
        }
        if (parts.length) {
          parts.push(b.subarray(head + 1))
          if (fu & 64) { pictures.nal(join(parts)); parts = [] }
        } else broken = true
      } else if (h264 ? type >= 1 && type <= 23 : type < 48) pictures.nal(b)
      if (marker) { if (broken) pictures.drop(); else pictures.end(); broken = false; parts = [] }
    },
  }
}

// RFC 2435 appendix A and B: the tables a sender leaves out
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]
const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99]
const CHROMA = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, ...Array<number>(36).fill(99)]
const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const DC = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]]
const AC_BITS = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d], [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77]]
const AC = [
  Array.from(Buffer.from('0102030004110512213141061351610722711432' + '8191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa', 'hex')),
  Array.from(Buffer.from('0001020311040521310612415107617113223281' + '08144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa', 'hex')),
]
export function jpegHead(type: number, width: number, height: number, tables: Uint8Array, interval: number): Uint8Array {
  const out: number[] = [0xff, 0xd8], n = tables.length / 64
  for (let i = 0; i < n; i++) out.push(0xff, 0xdb, 0, 67, i, ...tables.subarray(i * 64, i * 64 + 64))
  if (interval) out.push(0xff, 0xdd, 0, 4, interval >> 8, interval & 255)
  const chroma = n > 1 ? 1 : 0
  out.push(0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 0, type & 1 ? 0x22 : 0x21, 0, 1, 0x11, chroma, 2, 0x11, chroma)
  for (const i of [0, 1]) {
    out.push(0xff, 0xc4, 0, 31, i, ...DC[i]!, ...range(0, 11))
    out.push(0xff, 0xc4, 0, 181, 16 + i, ...AC_BITS[i]!, ...AC[i]!)
  }
  out.push(0xff, 0xda, 0, 12, 3, 0, 0, 1, 0x11, 2, 0x11, 0, 63, 0)
  return Uint8Array.from(out)
}
const tablesOf = (q: number): Uint8Array => {
  const f = Math.min(99, Math.max(1, q)), s = f < 50 ? 5000 / f : 200 - f * 2
  return Uint8Array.from([LUMA, CHROMA].flatMap((t) => ZIGZAG.map((z) => Math.min(255, Math.max(1, Math.floor((t[z]! * s + 50) / 100))))))
}
function jpeg(emit: Emit): Depacketizer {
  let parts: Uint8Array[] = [], size = 0, time = -1
  const kept = new Map<number, Uint8Array>()
  return {
    lose: () => { parts = [] },
    take: ({ payload: b, marker, time: t }) => {
      if (t !== time) { time = t; parts = [] }
      if (b.length < 8) return
      const offset = (b[1]! << 16) | (b[2]! << 8) | b[3]!, type = b[4]!, q = b[5]!
      let at = 8, interval = 0
      if (type & 64) { interval = (b[8]! << 8) | b[9]!; at = 12 }
      if (offset === 0) {
        let tables: Uint8Array | undefined = q < 128 ? tablesOf(q) : kept.get(q)
        if (q >= 128) {
          const n = (b[at + 2]! << 8) | b[at + 3]!
          if (n) { tables = b.slice(at + 4, at + 4 + n); if (q < 255) kept.set(q, tables) }
          at += 4 + n
        }
        if (!tables) return
        parts = [jpegHead(type & 63, b[6]! * 8, b[7]! * 8, tables, interval)]; size = 0
      }
      if (!parts.length || offset !== size) { parts = []; return }
      parts.push(b.subarray(at)); size += b.length - at
      if (marker) { emit({ t: 'jpeg', at: Date.now(), data: join([...parts, Uint8Array.of(0xff, 0xd9)]) }); parts = [] }
    },
  }
}
