/**
 * Writes the Status column of spec/docs/07-parity-matrix.md from status.json beside this file.
 * "done": the proof the row asks for exists and passes. "open: X": it is built, and proof X is missing. "blocked: D-nn": a decision is.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const matrix = new URL('../../spec/docs/07-parity-matrix.md', import.meta.url)
const status = JSON.parse(readFileSync(new URL('./status.json', import.meta.url), 'utf8')) as Record<string, [string, string]>
const seen = new Set<string>(), count: Record<string, number> = {}
let table = false
const lines = readFileSync(matrix, 'utf8').split('\n').map((line) => {
  const id = /^\| (P-[A-Z0-9]+-\d+) \|/.exec(line)?.[1]
  // the columns before these are the spec's, and stay as they are
  const own = line.startsWith('|') ? line.replace(/ Status \| Proven by \|$/, '').replace(/(\| (?:\d+|[^|]*) \|)<!--s-->.*$/, '$1') : line
  if (/^\| ID \|/.test(own)) {
    table = true
    return `${own} Status | Proven by |`
  }
  if (table && /^\|(-+\|)+$/.test(own)) {
    table = false
    const columns = own.split('|').length - 2
    return `|${'---|'.repeat(columns > 7 ? columns : columns + 2)}`
  }
  if (!id) return own
  seen.add(id)
  const [is, proof] = status[id] ?? ['todo', '']
  const said = is.startsWith('open: ') ? `in progress: ${is.slice(6)} missing` : is
  count[said.split(':')[0]!] = (count[said.split(':')[0]!] ?? 0) + 1
  return `${own}<!--s--> ${said} | ${proof} |`
})
const unknown = Object.keys(status).filter((id) => !seen.has(id))
if (unknown.length) throw new Error(`Not in the matrix: ${unknown.join(', ')}`)
writeFileSync(matrix, lines.join('\n'))
console.log(count)
