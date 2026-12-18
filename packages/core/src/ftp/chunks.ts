/** The pieces of a file as they arrive, in any order. TP MAVFtp.cs SimplifyChunkList and FindMissing. */
export class Chunks {
  #buf = new Uint8Array(4096)
  /** [start, end) of what has arrived: sorted, joined where they touch */
  #ranges: [number, number][] = []
  received = 0

  /** Whether any of it was new. */
  add(offset: number, data: Uint8Array): boolean {
    let start = offset
    let end = offset + data.length
    if (start === end) return false
    if (end > this.#buf.length) {
      const bigger = new Uint8Array(Math.max(this.#buf.length * 2, end))
      bigger.set(this.#buf)
      this.#buf = bigger
    }
    this.#buf.set(data, offset)
    const r = this.#ranges
    // nearly always at the end
    let i = r.length
    while (i > 0 && r[i - 1]![1] >= start) i--
    let j = i
    while (j < r.length && r[j]![0] <= end) {
      start = Math.min(start, r[j]![0])
      end = Math.max(end, r[j]![1])
      j++
    }
    r.splice(i, j - i, [start, end])
    const before = this.received
    this.received = r.reduce((n, [a, b]) => n + b - a, 0)
    return this.received > before
  }
  /** How much there is from the start without a gap. */
  get contiguous(): number {
    const first = this.#ranges[0]
    return first?.[0] === 0 ? first[1] : 0
  }
  bytes(length: number): Uint8Array {
    return this.#buf.slice(0, length)
  }
}
