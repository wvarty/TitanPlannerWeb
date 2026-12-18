/** The first video stream in an MPEG transport stream (ISO/IEC 13818-1). */
import { join, Pictures, splitNals, type Codec, type Emit } from './nal.ts'

export class MpegTs {
  #rest: Uint8Array = new Uint8Array(0)
  #pmt = -1
  #video = -1
  #counter = -1
  #pictures: Pictures | null = null
  #pes: Uint8Array[] = []
  #size = 0
  #whole = true
  #emit: Emit
  #time: ((pts: number) => void) | undefined
  /** `time` is told each picture's time stamp, 90 kHz, before the picture is given out */
  constructor(emit: Emit, time?: (pts: number) => void) { this.#emit = emit; this.#time = time }

  push(data: Uint8Array): void {
    const b = this.#rest.length ? join([this.#rest, data]) : data
    let at = 0
    while (at + 188 <= b.length) {
      if (b[at] !== 0x47 || (at + 188 < b.length && b[at + 188] !== 0x47)) { at++; continue }
      this.#packet(b.subarray(at, at + 188))
      at += 188
    }
    this.#rest = b.slice(at)
  }
  #packet(p: Uint8Array): void {
    const pid = ((p[1]! & 31) << 8) | p[2]!, start = (p[1]! & 64) !== 0, control = (p[3]! >> 4) & 3
    if (!(control & 1)) return
    const payload = p.subarray(control & 2 ? 5 + p[4]! : 4)
    if (!payload.length) return
    if (pid === 0 || pid === this.#pmt) { if (start) this.#table(pid, payload.subarray(1 + payload[0]!)) } else if (pid === this.#video) {
      const counter = p[3]! & 15
      if (counter === this.#counter) return
      if (this.#counter >= 0 && counter !== ((this.#counter + 1) & 15)) this.#whole = false
      this.#counter = counter
      if (start) { this.flush(); this.#whole = true }
      this.#pes.push(payload.slice()); this.#size += payload.length
      const first = this.#pes[0]!, length = first.length > 5 ? (first[4]! << 8) | first[5]! : 0
      if (length && this.#size >= length + 6) this.flush()
    }
  }
  #table(pid: number, t: Uint8Array): void {
    const end = Math.min(t.length, 3 + (((t[1] ?? 0) & 15) << 8 | (t[2] ?? 0)) - 4)
    if (pid === 0) {
      for (let i = 8; i + 4 <= end; i += 4) if (t[i]! || t[i + 1]!) { this.#pmt = ((t[i + 2]! & 31) << 8) | t[i + 3]!; return }
      return
    }
    for (let i = 12 + (((t[10]! & 15) << 8) | t[11]!); i + 5 <= end; i += 5 + (((t[i + 3]! & 15) << 8) | t[i + 4]!)) {
      const codec: Codec | null = t[i] === 0x1b ? 'H264' : t[i] === 0x24 ? 'H265' : null
      if (!codec) continue
      const video = ((t[i + 1]! & 31) << 8) | t[i + 2]!
      if (video !== this.#video) { this.#video = video; this.#counter = -1; this.#pes = []; this.#pictures = new Pictures(codec, this.#emit) }
      return
    }
  }
  /** The last picture has ended: the stream did, or the next one starts. */
  flush(): void {
    const pes = this.#pes
    this.#pes = []; this.#size = 0
    if (!pes.length || !this.#pictures) return
    const b = join(pes)
    if (b.length < 9 || b[0] !== 0 || b[1] !== 0 || b[2] !== 1) return
    // the decoding time where there is one: pictures come in that order
    const at = b[7]! & 64 ? 14 : 9
    if (b[7]! & 128 && b.length >= at + 5) this.#time?.((b[at]! & 14) * 2 ** 29 + b[at + 1]! * 2 ** 22 + (b[at + 2]! & 254) * 2 ** 14 + b[at + 3]! * 128 + (b[at + 4]! >> 1))
    for (const n of splitNals(b.subarray(9 + b[8]!))) this.#pictures.nal(n)
    this.#pictures.end(this.#whole)
  }
}
