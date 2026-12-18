/** The orders TP has parameters in. */

/** A string compared as .NET's culture does it, for names: an underscore before digits before letters, whatever their case. */
export function compareNames(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const d = rank(a.charCodeAt(i)) - rank(b.charCodeAt(i))
    if (d !== 0) return d
  }
  return a.length - b.length || (a < b ? 1 : a > b ? -1 : 0)
}
const rank = (c: number): number => {
  if (c >= 97 && c <= 122) c -= 32
  return c >= 65 && c <= 90 ? c + 200 : c >= 48 && c <= 57 ? c + 100 : c
}
export const compareOrdinal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** With numbers by their size: SERIAL2_BAUD before SERIAL10_BAUD. TP ConfigRawParams.cs NaturalStringComparer. */
export function compareNatural(a: string, b: string): number {
  let i = 0
  let j = 0
  const digits = (s: string, from: number) => {
    let end = from
    while (end < s.length && isDigit(s.charCodeAt(end))) end++
    return end
  }
  for (;;) {
    if (i === a.length) return j === b.length ? 0 : -1
    if (j === b.length) return 1
    if (isDigit(a.charCodeAt(i)) && isDigit(b.charCodeAt(j))) {
      while (a[i] === '0') i++
      while (b[j] === '0') j++
      const [x, y] = [a.slice(i, digits(a, i)), b.slice(j, digits(b, j))]
      if (x.length !== y.length) return x.length - y.length
      if (x !== y) return x < y ? -1 : 1
      i += x.length
      j += y.length
    } else {
      const d = a[i]!.toUpperCase().charCodeAt(0) - b[j]!.toUpperCase().charCodeAt(0)
      if (d !== 0) return d
      i++
      j++
    }
  }
}
const isDigit = (c: number): boolean => c >= 48 && c <= 57

/** Whether it is the vehicle's own system ID, which a vehicle takes straight away, and then no longer answers to the old one. */
export const isSystemId = (name: string): boolean => name === 'MAV_SYSID' || name === 'SYSID_THISMAV'
const isEnable = (name: string): boolean => name.endsWith('ENABLE')
/** An enable before the parameters it brings in. TP ListExtension.cs SortENABLE. */
export const sortEnables = (names: Iterable<string>): string[] =>
  [...names].sort((a, b) => Number(isEnable(b)) - Number(isEnable(a)) || compareNames(a, b))
/**
 * The order Write Params sends changes in: enables, the rest, and the system ID after them all, also after those written
 * by name.
 */
export function writeOrder(names: Iterable<string>): { first: string[]; systemIds: string[] } {
  const all = sortEnables(names)
  return { first: all.filter((n) => !isSystemId(n)), systemIds: all.filter(isSystemId) }
}

export interface ParamNode {
  /** The prefix its parameters share, without the last underscore, or the parameter's own name. */
  text: string
  children: ParamNode[]
}
/** Parameters in groups by what their names start with, under "All". TP ConfigRawParams.cs BuildTree. */
export function paramTree(names: Iterable<string>): ParamNode {
  const all: ParamNode = { text: 'All', children: [] }
  const list = [...new Set(names)].sort(compareNatural)
  const open: { node: ParamNode; prefix: string }[] = [{ node: all, prefix: '' }]
  const top = () => open.at(-1)!
  list.forEach((name, i) => {
    while (!name.startsWith(top().prefix)) open.pop()
    for (const next = list[i + 1]; next !== undefined;) {
      const prefix = `${top().prefix}${name.slice(top().prefix.length).split('_')[0]}_`
      // not past the name itself: Q_PLT_Y_RATE is a parameter and the start of Q_PLT_Y_RATE_TC
      if (prefix === `${top().prefix}_` || !name.startsWith(prefix) || !next.startsWith(prefix)) break
      const node = { text: prefix.slice(0, -1), children: [] }
      top().node.children.push(node)
      open.push({ node, prefix })
    }
    top().node.children.push({ text: name, children: [] })
  })
  return all
}
