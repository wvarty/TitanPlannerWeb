/**
 * Unpacks .xz files, which a camera definition may be (mavlink.io/en/services/camera_def.html). The container is
 * tukaani.org/xz/xz-file-format.txt; LZMA2 is the only filter it takes, as xz writes it unless told otherwise. Checked against CRC32
 * where the file has one. TP uses SharpCompress.
 */
const bad = (what: string): never => { throw new Error(`Bad XZ file: ${what}`) }

export const isXz = (b: Uint8Array): boolean => [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0].every((v, i) => b[i] === v)

export function crc32(b: Uint8Array): number {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return ~c >>> 0
}

/** `limit`: the most it may unpack to */
export function unxz(data: Uint8Array, limit: number): Uint8Array {
  if (!isXz(data) || data.length < 32) bad('not one')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const check = data[7]! & 15
  const checkSize = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64][check]!
  const out = new Output(limit)
  let at = 12
  while (data[at] !== 0) { // 0 begins the index, after the last block
    if (at >= data.length) bad('cut short')
    const start = at
    const header = (data[at]! + 1) * 4
    if (at + header > data.length || crc32(data.subarray(at, at + header - 4)) !== view.getUint32(at + header - 4, true)) bad('damaged header')
    const flags = data[at + 1]!
    let p = at + 2
    const varint = () => {
      let n = 0
      for (let shift = 1; ; shift *= 128) {
        const b = data[p++] ?? bad('cut short')
        n += (b & 127) * shift
        if (b < 128) return n
        if (shift > 2 ** 49) bad('a number too large')
      }
    }
    if (flags & 0x40) varint()
    if (flags & 0x80) varint()
    if ((flags & 3) !== 0 || varint() !== 0x21) bad('a filter other than LZMA2')
    const before = out.length
    at = lzma2(data, start + header, out)
    while ((at - start) % 4) at++
    if (check === 1 && crc32(out.bytes.subarray(before, out.length)) !== view.getUint32(at, true)) bad('damaged data')
    at += checkSize
  }
  return out.bytes.slice(0, out.length)
}

class Output {
  bytes = new Uint8Array(65536)
  length = 0
  readonly limit: number
  constructor(limit: number) { this.limit = limit }
  room(n: number): void {
    if (this.length + n > this.limit) throw new RangeError('Too large when unpacked')
    if (this.length + n <= this.bytes.length) return
    const more = new Uint8Array(Math.max(this.bytes.length * 2, this.length + n))
    more.set(this.bytes.subarray(0, this.length))
    this.bytes = more
  }
}

function lzma2(data: Uint8Array, start: number, out: Output): number {
  let at = start
  let lzma: Lzma | undefined
  let dictionary = out.length // nothing before it may be copied
  for (;;) {
    const control = data[at++] ?? bad('cut short')
    if (control === 0) return at
    if (control === 1 || control >= 0xe0) dictionary = out.length
    if (control < 0x80) {
      if (control > 2) bad('an unknown chunk')
      const size = ((data[at]! << 8) | data[at + 1]!) + 1
      at += 2
      if (at + size > data.length) bad('cut short')
      out.room(size)
      out.bytes.set(data.subarray(at, at + size), out.length)
      out.length += size
      at += size
      continue
    }
    const unpacked = ((control & 31) << 16 | data[at]! << 8 | data[at + 1]!) + 1
    const packed = (data[at + 2]! << 8 | data[at + 3]!) + 1
    at += 4
    if (control >= 0xc0) lzma = new Lzma(data[at++]!)
    else if (control >= 0xa0) lzma?.reset()
    if (!lzma) return bad('no properties')
    if (at + packed > data.length) bad('cut short')
    out.room(unpacked)
    lzma.run(data, at, out, unpacked, dictionary)
    at += packed
  }
}

const probs = (n: number) => new Uint16Array(n).fill(1024)
interface Lengths { choice: Uint16Array; low: Uint16Array[]; mid: Uint16Array[]; high: Uint16Array }
const lengths = (): Lengths => ({ choice: probs(2), low: Array.from({ length: 16 }, () => probs(8)), mid: Array.from({ length: 16 }, () => probs(8)), high: probs(256) })

/** The LZMA decoder of the LZMA SDK's specification (lzma-specification.txt). */
class Lzma {
  readonly #lc: number
  readonly #lp: number
  readonly #pb: number
  #state = 0
  #reps = [0, 0, 0, 0]
  #literal!: Uint16Array[]
  #isMatch!: Uint16Array
  #isRep!: Uint16Array
  #isRepG0!: Uint16Array
  #isRepG1!: Uint16Array
  #isRepG2!: Uint16Array
  #isRep0Long!: Uint16Array
  #slot!: Uint16Array[]
  #special!: Uint16Array
  #align!: Uint16Array
  #matchLen!: Lengths
  #repLen!: Lengths
  // the range decoder
  #data!: Uint8Array
  #at = 0
  #range = 0
  #code = 0

  constructor(properties: number) {
    if (properties >= 225) bad('properties')
    this.#lc = properties % 9
    this.#lp = Math.floor(properties / 9) % 5
    this.#pb = Math.floor(properties / 45)
    if (this.#lc + this.#lp > 4) bad('properties')
    this.reset()
  }
  reset(): void {
    this.#state = 0
    this.#reps = [0, 0, 0, 0]
    this.#literal = Array.from({ length: 1 << (this.#lc + this.#lp) }, () => probs(0x300))
    this.#isMatch = probs(192)
    this.#isRep = probs(12)
    this.#isRepG0 = probs(12)
    this.#isRepG1 = probs(12)
    this.#isRepG2 = probs(12)
    this.#isRep0Long = probs(192)
    this.#slot = Array.from({ length: 4 }, () => probs(64))
    this.#special = probs(128)
    this.#align = probs(16)
    this.#matchLen = lengths()
    this.#repLen = lengths()
  }

  #normalize(): void {
    if (this.#range >= 0x1000000) return
    this.#range = (this.#range << 8) >>> 0
    this.#code = ((this.#code << 8) | this.#data[this.#at++]!) >>> 0
  }
  #bit(p: Uint16Array, i: number): 0 | 1 {
    this.#normalize()
    const v = p[i]!
    const bound = (this.#range >>> 11) * v
    if (this.#code < bound) {
      this.#range = bound
      p[i] = v + ((2048 - v) >> 5)
      return 0
    }
    this.#range -= bound
    this.#code -= bound
    p[i] = v - (v >> 5)
    return 1
  }
  #direct(count: number): number {
    let n = 0
    for (; count > 0; count--) {
      this.#normalize()
      this.#range >>>= 1
      const one = this.#code >= this.#range
      if (one) this.#code -= this.#range
      n = n * 2 + (one ? 1 : 0)
    }
    return n
  }
  #tree(p: Uint16Array, bits: number): number {
    let m = 1
    for (let i = 0; i < bits; i++) m = (m << 1) | this.#bit(p, m)
    return m - (1 << bits)
  }
  #reverse(p: Uint16Array, offset: number, bits: number): number {
    let m = 1
    let n = 0
    for (let i = 0; i < bits; i++) {
      const b = this.#bit(p, offset + m)
      m = (m << 1) | b
      n |= b << i
    }
    return n
  }
  #length(l: Lengths, posState: number): number {
    if (!this.#bit(l.choice, 0)) return 2 + this.#tree(l.low[posState]!, 3)
    if (!this.#bit(l.choice, 1)) return 10 + this.#tree(l.mid[posState]!, 3)
    return 18 + this.#tree(l.high, 8)
  }
  #distance(length: number): number {
    const slot = this.#tree(this.#slot[Math.min(length - 2, 3)]!, 6)
    if (slot < 4) return slot
    const bits = (slot >> 1) - 1
    const base = (2 | (slot & 1)) * 2 ** bits
    if (slot < 14) return base + this.#reverse(this.#special, base - slot, bits)
    return base + this.#direct(bits - 4) * 16 + this.#reverse(this.#align, 0, 4)
  }

  run(data: Uint8Array, at: number, out: Output, size: number, dictionary: number): void {
    this.#data = data
    this.#range = 0xffffffff
    this.#code = new DataView(data.buffer, data.byteOffset).getUint32(at + 1)
    this.#at = at + 5
    const b = out.bytes
    const end = out.length + size
    while (out.length < end) {
      const pos = out.length - dictionary
      const posState = pos & ((1 << this.#pb) - 1)
      const s = this.#state
      if (!this.#bit(this.#isMatch, s * 16 + posState)) {
        const last = pos > 0 ? b[out.length - 1]! : 0
        const p = this.#literal[((pos & ((1 << this.#lp) - 1)) << this.#lc) + (last >> (8 - this.#lc))]!
        let symbol = 1
        if (s >= 7) {
          let match = b[out.length - this.#reps[0]! - 1]!
          while (symbol < 0x100) {
            const m = (match >> 7) & 1
            match <<= 1
            const bit = this.#bit(p, ((1 + m) << 8) + symbol)
            symbol = (symbol << 1) | bit
            if (m !== bit) break
          }
        }
        while (symbol < 0x100) symbol = (symbol << 1) | this.#bit(p, symbol)
        b[out.length++] = symbol
        this.#state = s < 4 ? 0 : s < 10 ? s - 3 : s - 6
        continue
      }
      let length: number
      if (this.#bit(this.#isRep, s)) {
        if (!this.#bit(this.#isRepG0, s)) {
          if (!this.#bit(this.#isRep0Long, s * 16 + posState)) {
            this.#state = s < 7 ? 9 : 11
            this.#copy(out, 1, end, dictionary)
            continue
          }
        } else {
          const i = !this.#bit(this.#isRepG1, s) ? 1 : !this.#bit(this.#isRepG2, s) ? 2 : 3
          const [d] = this.#reps.splice(i, 1)
          this.#reps.unshift(d!)
        }
        length = this.#length(this.#repLen, posState)
        this.#state = s < 7 ? 8 : 11
      } else {
        length = this.#length(this.#matchLen, posState)
        this.#state = s < 7 ? 7 : 10
        this.#reps = [this.#distance(length), this.#reps[0]!, this.#reps[1]!, this.#reps[2]!]
      }
      this.#copy(out, length, end, dictionary)
    }
  }
  #copy(out: Output, length: number, end: number, dictionary: number): void {
    const from = out.length - this.#reps[0]! - 1
    if (from < dictionary || out.length + length > end) bad('damaged data')
    for (let i = 0; i < length; i++) out.bytes[out.length + i] = out.bytes[from + i]!
    out.length += length
  }
}
