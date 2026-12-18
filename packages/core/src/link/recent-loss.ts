/**
 * Packets received and lost over the last two seconds, for a link quality that follows the link as it is now. TP fades
 * its counts by 0.8 every 5 s instead (MAVLinkInterface.cs readPacketAsync), so a loss is still in its figure minutes
 * later; see docs/parity/link-automatic.md.
 */
export const RECENT_MS = 2000
const BUCKET_MS = 250
const BUCKETS = RECENT_MS / BUCKET_MS

export class RecentLoss {
  readonly #got = new Array<number>(BUCKETS).fill(0)
  readonly #lost = new Array<number>(BUCKETS).fill(0)
  /** the newest bucket's number, time / BUCKET_MS */
  #newest: number | undefined

  /** Moves the window on to `now`: buckets older than it are emptied. */
  #roll(now: number): number {
    const b = Math.floor(now / BUCKET_MS)
    const was = this.#newest
    // a little earlier than the newest (the clock set back a little) counts in the newest
    if (was !== undefined && b < was && was - b < BUCKETS) return was % BUCKETS
    // the first count, a clock that went back further (a log played again), or a gap longer than the window
    if (was === undefined || b < was || b - was >= BUCKETS) this.reset()
    else for (let i = was + 1; i <= b; i++) this.#got[i % BUCKETS] = this.#lost[i % BUCKETS] = 0
    this.#newest = b
    return b % BUCKETS
  }
  received(now: number): void {
    this.#got[this.#roll(now)]!++
  }
  lost(now: number, n: number): void {
    this.#lost[this.#roll(now)]! += n
  }
  /** A packet counted as lost came late: takes it back from the newest bucket that has one. */
  found(now: number): void {
    const at = this.#roll(now)
    for (let i = 0; i < BUCKETS; i++) {
      const k = (at - i + BUCKETS) % BUCKETS
      if (this.#lost[k]! > 0) {
        this.#lost[k]!--
        return
      }
    }
  }
  /** What the window holds at `now`. */
  counts(now: number): { received: number; lost: number } {
    this.#roll(now)
    return { received: this.#got.reduce((a, b) => a + b, 0), lost: this.#lost.reduce((a, b) => a + b, 0) }
  }
  reset(): void {
    this.#got.fill(0)
    this.#lost.fill(0)
    this.#newest = undefined
  }
}

/** A percentage from the window's counts: 100 only with nothing lost, so a loss never rounds away; 0 with nothing heard. */
export function qualityOf(received: number, lost: number): number {
  if (received + lost === 0) return 0
  return lost <= 0 ? 100 : Math.min(99, Math.trunc((100 * received) / (received + lost)))
}
