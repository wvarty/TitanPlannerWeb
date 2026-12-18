/** Where each message of a log starts and what type it is, in five or six bytes a message: 100 MB for 20 million. */
const CHUNK = 65_536

export class Lines {
  count = 0
  readonly #starts: Uint32Array[] = []
  /** what the starts of a chunk count from: a log can be over 4 GB */
  readonly #bases: number[] = []
  readonly #types: (Uint8Array | Uint16Array)[] = []
  readonly #wide: boolean

  /** `wide`: there are more than 256 types */
  constructor(wide = false) {
    this.#wide = wide
  }
  push(start: number, type: number): void {
    const i = this.count++
    const at = i % CHUNK
    if (at === 0) {
      this.#starts.push(new Uint32Array(CHUNK))
      this.#types.push(this.#wide ? new Uint16Array(CHUNK) : new Uint8Array(CHUNK))
      this.#bases.push(start)
    }
    const c = this.#starts.length - 1
    this.#starts[c]![at] = start - this.#bases[c]!
    this.#types[c]![at] = type
  }
  start(i: number): number {
    const c = Math.floor(i / CHUNK)
    return this.#bases[c]! + this.#starts[c]![i % CHUNK]!
  }
  type(i: number): number {
    return this.#types[Math.floor(i / CHUNK)]![i % CHUNK]!
  }
  /** The next message of a wanted type at or after `i`; `to` when there is none before it. */
  next(i: number, to: number, wanted: Uint8Array | undefined): number {
    if (!wanted) return Math.min(i, to)
    while (i < to) {
      const types = this.#types[Math.floor(i / CHUNK)]!
      const first = Math.floor(i / CHUNK) * CHUNK
      const end = Math.min(CHUNK, to - first)
      for (let at = i - first; at < end; at++) if (wanted[types[at]!]) return first + at
      i = first + CHUNK
    }
    return to
  }
}

export function wantedTypes(ids: ReadonlySet<number>): Uint8Array {
  const wanted = new Uint8Array(65_536)
  for (const id of ids) wanted[id] = 1
  return wanted
}
