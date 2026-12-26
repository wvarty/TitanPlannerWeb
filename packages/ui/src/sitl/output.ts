import type { SitlOutput } from '@tgcs/core/api/services.ts'

/** What one simulator printed: which of a swarm's vehicles it is (0 for one alone) and its latest lines, `first` of them gone before these. TP SITL.Layout.cs Output. */
export interface Printed { vehicle: number; first: number; lines: readonly string[] }
/** TP SITL.Layout.cs MostLines */
export const mostLines = 3000
/** With the lines that came since, in the order of the vehicles' numbers. */
export function added(now: readonly Printed[], news: readonly SitlOutput[]): Printed[] {
  const all = new Map(now.map((p) => [p.vehicle, p]))
  for (const { vehicle, lines } of news) {
    const p = all.get(vehicle) ?? { vehicle, first: 0, lines: [] }
    const list = [...p.lines, ...lines], over = Math.max(0, list.length - mostLines)
    all.set(vehicle, { vehicle, first: p.first + over, lines: list.slice(over) })
  }
  return [...all.values()].sort((a, b) => a.vehicle - b.vehicle)
}

export interface Block { at: number; from: number; lines: readonly string[] }
/** In blocks of up to `size` that begin at the same lines however many are gone, so that only the last one changes as more come. */
export function blocks({ first, lines }: Printed, size = 100): Block[] {
  const list: Block[] = [], end = first + lines.length
  for (let at = first - (first % size); at < end; at += size) {
    const from = Math.max(first, at)
    list.push({ at, from, lines: lines.slice(from - first, at + size - first) })
  }
  return list
}
