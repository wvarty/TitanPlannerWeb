/** What a link had counted at a time; the counts only go up. */
export interface Counts { bytesIn: number; bytesOut: number; packetsIn: number; packetsLost: number }
interface Sample extends Counts { at: number }
export interface LinkStats {
  /** bytes a second, the average of the last 3 s in and the last 5 s out */
  inPerSecond: number | undefined
  outPerSecond: number | undefined
  packetsPerSecond: number | undefined
  /** 0..1 over the last 3 s; undefined when no packet came or was missed */
  quality: number | undefined
  received: number
  sent: number
  packets: number
  lost: number
}
/** seconds the graph keeps, and those it shows */
export const KEPT = 60, SHOWN = 30

/** Counts a link from when it was opened, or from Start over. TP ConnectionStats.cs. */
export class LinkCounter {
  readonly graph: { t: number[]; in: number[]; out: number[] } = { t: [], in: [], out: [] }
  #samples: Sample[] = []
  #start: Sample | undefined
  /** the sample the graph's last point ends at */
  #graphed: Sample | undefined

  add(at: number, c: Counts): void {
    const last = this.#samples.at(-1)
    // counts that went down are another connection's
    if (last && (c.bytesIn < last.bytesIn || c.bytesOut < last.bytesOut || c.packetsIn < last.packetsIn)) this.reset()
    const sample: Sample = { at, bytesIn: c.bytesIn, bytesOut: c.bytesOut, packetsIn: c.packetsIn, packetsLost: c.packetsLost }
    this.#start ??= sample
    const before = this.#samples.at(-1)
    if (before && at <= before.at) return
    this.#samples.push(sample)
    // the average out looks 5 s back
    while (this.#samples.length > 2 && at - this.#samples[1]!.at >= 5500) this.#samples.shift()
    // a point is a second or more of bytes, as TP's BytesReceived.Buffer(1 s): counts that come a few ms apart, as when
    // the window opens just before the link's next ones, would make a spike of thousands of times the rate
    const from = this.#graphed ??= this.#start
    if (at - from.at < 1000) return
    this.#graphed = sample
    const seconds = (at - from.at) / 1000
    const { t, in: rx, out: tx } = this.graph
    t.push((at - this.#start.at) / 1000)
    rx.push((sample.bytesIn - from.bytesIn) / seconds)
    tx.push((sample.bytesOut - from.bytesOut) / seconds)
    while (t.length && t.at(-1)! - t[0]! > KEPT) for (const list of [t, rx, tx]) list.shift()
  }
  reset(): void {
    this.#samples = []
    this.#start = undefined
    this.#graphed = undefined
    for (const list of [this.graph.t, this.graph.in, this.graph.out]) list.length = 0
  }
  get stats(): LinkStats {
    const last = this.#samples.at(-1), start = this.#start
    const none = { inPerSecond: undefined, outPerSecond: undefined, packetsPerSecond: undefined, quality: undefined }
    if (!last || !start) return { ...none, received: 0, sent: 0, packets: 0, lost: 0 }
    const totals = { received: last.bytesIn - start.bytesIn, sent: last.bytesOut - start.bytesOut, packets: last.packetsIn - start.packetsIn, lost: Math.max(0, last.packetsLost - start.packetsLost) }
    if (this.#samples.length < 2) return { ...none, ...totals }
    const since = (ms: number) => this.#samples.find((s) => last.at - s.at <= ms + 500 && s !== last) ?? this.#samples.at(-2)!
    const three = since(3000), five = since(5000)
    const rate = (from: Sample, what: keyof Counts) => ((last[what] - from[what]) * 1000) / (last.at - from.at)
    const good = last.packetsIn - three.packetsIn, lost = Math.max(0, last.packetsLost - three.packetsLost)
    return {
      inPerSecond: rate(three, 'bytesIn'), outPerSecond: rate(five, 'bytesOut'), packetsPerSecond: rate(three, 'packetsIn'),
      quality: good + lost > 0 ? good / (good + lost) : undefined, ...totals,
    }
  }
}

/** TP ToHumanReadableByteCount, which leaves nothing of 0 but its "B". */
export function byteCount(bytes: number): string {
  const n = Math.trunc(bytes)
  for (const [size, unit] of [[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']] as const) if (n > size) return `${(n / size).toFixed(2)}${unit}`
  return `${n}B`
}
/** The seconds in view: it moves on 5 s before its end is reached. TP UpdateGraph. */
export function shownSeconds(now: number, max: number): [number, number] {
  const end = now > max - 5 ? now + 5 : max
  return [Math.max(0, end - SHOWN), Math.max(SHOWN, end)]
}
