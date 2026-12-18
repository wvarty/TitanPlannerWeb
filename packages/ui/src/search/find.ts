/** Which entries a search finds, and in what order. */
export interface Found { title: string; detail: string; words?: string | undefined }

const plain = (s: string) => s.toLowerCase().replace(/[_-]+/g, ' ')
/**
 * How well an entry fits, or 0: every word typed has to be in it. The title counts most, from its start, then at a word's
 * start; then what stands beside it, then the words it is also known by.
 */
export function score(e: Found, query: string): number {
  const q = plain(query).trim()
  if (!q) return 0
  const title = plain(e.title)
  const rest = plain(e.detail)
  const words = plain(e.words ?? '')
  let sum = title === q ? 400 : title.startsWith(q) ? 200 : ` ${title}`.includes(` ${q}`) ? 120 : title.includes(q) ? 60 : 0
  for (const w of q.split(/\s+/)) {
    const at = (text: string, start: number, inside: number) => (` ${text}`.includes(` ${w}`) ? start : text.includes(w) ? inside : 0)
    // three letters inside of other words find too much
    const s = at(title, 40, 20) || at(rest, 12, w.length > 3 ? 5 : 0) || at(words, 10, w.length > 3 ? 4 : 0)
    if (!s) return 0
    sum += s
  }
  return sum
}
export function find<E extends Found>(all: readonly E[], query: string): E[] {
  return all.map((e) => ({ e, s: score(e, query) })).filter((x) => x.s > 0)
    // of two that fit alike the shorter name is nearer to what was typed
    .sort((a, b) => b.s - a.s || a.e.title.length - b.e.title.length || a.e.title.localeCompare(b.e.title)).map((x) => x.e)
}
