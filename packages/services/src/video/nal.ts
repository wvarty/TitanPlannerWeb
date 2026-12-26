/** H.264 and H.265 as NAL units: found in a byte stream, put together into access units, described for WebCodecs. ITU-T H.264 and H.265, Annex B and 7.3. */
import type { VideoPacket } from '@tgcs/core/api/services-video.ts'
import { inOrder, isB } from './sps.ts'

export type Codec = 'H264' | 'H265'
export type Emit = (packet: VideoPacket) => void

const START = Uint8Array.of(0, 0, 0, 1)
/** The offset of the next 00 00 01, or -1. */
const startCode = (b: Uint8Array, from: number): number => {
  for (let i = from + 2; i < b.length;) {
    const v = b[i]!
    if (v > 1) i += 3
    else if (v === 1) {
      if (b[i - 1] === 0 && b[i - 2] === 0) return i - 2
      i += 3
    } else i++
  }
  return -1
}
export const join = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
const trimEnd = (b: Uint8Array): Uint8Array => {
  let end = b.length
  while (end > 0 && b[end - 1] === 0) end--
  return b.subarray(0, end)
}
/** The units of a whole piece of Annex B. */
export function splitNals(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  for (let at = startCode(b, 0); at >= 0;) {
    const next = startCode(b, at + 3), nal = trimEnd(b.subarray(at + 3, next < 0 ? b.length : next))
    if (nal.length) out.push(nal)
    at = next
  }
  return out
}

/** Without the 03 bytes that keep start codes out. */
const unescape = (nal: Uint8Array, length: number): number[] => {
  const out: number[] = []
  for (let i = 0; i < nal.length && out.length < length; i++) if (!(nal[i] === 3 && i > 1 && nal[i - 1] === 0 && nal[i - 2] === 0)) out.push(nal[i]!)
  return out
}
const hex = (v: number): string => v.toString(16).toUpperCase().padStart(2, '0')
/** RFC 6381, and ISO/IEC 14496-15 annex E for H.265. */
export function codecString(codec: Codec, sps: Uint8Array): string | null {
  if (codec === 'H264') return sps.length < 4 ? null : `avc1.${hex(sps[1]!)}${hex(sps[2]!)}${hex(sps[3]!)}`
  const b = unescape(sps, 15)
  if (b.length < 15) return null
  let compatibility = 0
  for (let i = 0; i < 32; i++) if (b[4 + (i >> 3)]! & (0x80 >> (i & 7))) compatibility |= 1 << i
  const constraints = b.slice(8, 14)
  while (constraints.at(-1) === 0) constraints.pop()
  return [`hev1.${['', 'A', 'B', 'C'][b[3]! >> 6]}${b[3]! & 31}`, (compatibility >>> 0).toString(16).toUpperCase(),
    `${b[3]! & 32 ? 'H' : 'L'}${b[14]}`, ...constraints.map((v) => v.toString(16).toUpperCase())].join('.')
}

/** Collects NAL units into pictures. The parameter sets go along with every key frame, as a decoder may begin at any of them. */
export class Pictures {
  #codec: Codec | null
  #emit: Emit
  #sets = new Map<number, Uint8Array>()
  #nals: Uint8Array[] = []
  /** the picture has a slice */
  #slice = false
  #key = false
  #config = ''
  #begun = false
  /** B pictures were seen: the decoder has to sort */
  #sorts = false
  constructor(codec: Codec | null, emit: Emit) { this.#codec = codec; this.#emit = emit }

  /** Out of band parameter sets (SDP). */
  set(nal: Uint8Array): void { if (nal.length > 2) this.#store(nal) }
  #store(nal: Uint8Array): boolean {
    const type = this.#type(nal)
    if (!(this.#codec === 'H264' ? type === 7 || type === 8 : type >= 32 && type <= 34)) return false
    // several PPS may exist, told apart by their id
    this.#sets.set(type * 256 + (type === 8 || type === 34 ? nal[this.#codec === 'H264' ? 1 : 2]! : 0), nal.slice())
    return true
  }
  #type(nal: Uint8Array): number { return this.#codec === 'H264' ? nal[0]! & 31 : (nal[0]! >> 1) & 63 }

  nal(nal: Uint8Array): void {
    if (nal.length < 2) return
    if (!this.#codec) {
      if (nal[0] === 0x40 && nal[1] === 1) this.#codec = 'H265'
      else if ((nal[0]! & 0x9f) === 7) this.#codec = 'H264'
      else return
    }
    const h264 = this.#codec === 'H264', type = this.#type(nal), slice = h264 ? type >= 1 && type <= 5 : type < 32
    const first = slice && (h264 ? nal[1]! & 0x80 : nal[2]! & 0x80) !== 0
    const opens = first || (h264 ? type >= 6 && type <= 9 : (type >= 32 && type <= 35) || type === 39)
    if (this.#slice && opens) this.end()
    if (this.#store(nal)) return
    // access unit delimiters and filler carry nothing
    if (h264 ? type === 9 || type === 12 : type === 35 || type === 38) return
    if (slice) {
      this.#slice = true
      if (h264 && !this.#sorts && type === 1 && isB(nal)) this.#sorts = true
      if (h264 ? type === 5 : type >= 16 && type <= 21) this.#key = true
    }
    this.#nals.push(nal)
  }

  /** The picture is complete. `intact` false: a part of it was lost. */
  end(intact = true): void {
    const nals = this.#nals, key = this.#key, whole = this.#slice && intact
    this.#nals = []; this.#slice = this.#key = false
    if (!whole) return
    if (key) {
      const sps = [...this.#sets].find(([id]) => id >> 8 === (this.#codec === 'H264' ? 7 : 33))?.[1], config = sps && codecString(this.#codec!, sps)
      if (!config) return
      nals.unshift(...[...this.#sets].sort(([a], [b]) => a - b).map(([id, n]) => (id >> 8 === 7 && this.#codec === 'H264' && !this.#sorts ? inOrder(n) : n)))
      if (config !== this.#config) this.#emit({ t: 'config', codec: (this.#config = config) })
      this.#begun = true
    }
    if (this.#begun) this.#emit({ t: 'unit', key, at: Date.now(), data: join(nals.flatMap((n) => [START, n])) })
  }
  /** Forgets a picture that is not complete. */
  drop(): void { this.end(false) }
}

/** Annex B as it comes out of a socket. */
export class AnnexB {
  #rest: Uint8Array = new Uint8Array(0)
  #pictures: Pictures
  constructor(pictures: Pictures) { this.#pictures = pictures }
  push(data: Uint8Array): void {
    const from = Math.max(0, this.#rest.length - 3)
    let b = this.#rest.length ? join([this.#rest, data]) : data
    let start = startCode(b, 0)
    if (start < 0) { this.#rest = b.slice(-3); return }
    for (let search = Math.max(start + 3, from); ;) {
      const next = startCode(b, search)
      if (next < 0) break
      this.#pictures.nal(trimEnd(b.subarray(start + 3, next)).slice())
      start = next; search = next + 3
    }
    b = b.subarray(start)
    // no picture is this long: not video
    if (b.length > 16 << 20) throw new Error("The data isn't H.264 or H.265 video")
    this.#rest = b.slice()
  }
}
