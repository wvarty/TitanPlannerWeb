/** TP's ready-made graphs: its own and those of its graphs folder, in MAVExplorer's format. TP ExtLibs/Utilities/mavgraph.cs. */
import { XMLParser } from 'fast-xml-parser'
import { parseExpression, resolveType } from './expression.ts'
import type { DataLog } from './format.ts'
import { PRESETS } from './generated/presets.ts'

export interface GraphPreset {
  name: string
  description: string
  /** alternatives: each is items with spaces between, for another kind of log */
  expressions: string[]
}
/** One line of a graph. A plain "ATT.Roll" has its type and field, anything else is worked out. */
export interface GraphItem { text: string; type?: string; field?: string; expression?: string; right: boolean }

export function parseItems(expression: string): GraphItem[] {
  return expression.split(/\s+/).filter((s) => s !== '').map((item) => {
    const right = item.endsWith(':2')
    const text = item.replace(/:[12]?$/, '')
    const m = /^([A-Za-z]\w*(?:\[\d+\])?)\.(\w+)$/.exec(text)
    return m ? { text, type: m[1]!, field: m[2]!, right } : { text, expression: text, right }
  })
}

/** A file of graphs. */
export function parseGraphs(xml: string, file = ''): GraphPreset[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', isArray: (n) => n === 'graph' || n === 'expression', trimValues: true, parseTagValue: false })
    .parse(xml) as { graphs?: { graph?: { '@name'?: string; expression?: unknown[]; description?: unknown }[] } }
  return (doc.graphs?.graph ?? []).flatMap((g) => {
    const expressions = (g.expression ?? []).filter((e): e is string => typeof e === 'string' && e !== '')
    if (!g['@name'] || expressions.length === 0) return []
    return [{ name: file ? `${g['@name']} ${file}` : g['@name'], description: typeof g.description === 'string' ? g.description.replace(/\s+/g, ' ') : '', expressions }]
  })
}

const canDraw = (log: DataLog, i: GraphItem): boolean => {
  if (i.type) {
    const t = resolveType(log, i.type)
    return t !== undefined && (log.formats.get(t.replace(/\[.*/, ''))?.indexOf(i.field!) ?? -1) >= 0
  }
  try {
    return parseExpression(i.expression!).types.every((t) => resolveType(log, t) !== undefined)
  } catch {
    return false
  }
}
/**
 * What of a graph a log has: the first alternative it has all of, else the one it has most of. TP puts every alternative on
 * the graph at once, so a newer log shows the same thing two or three times.
 */
export function itemsFor(log: DataLog, preset: GraphPreset): GraphItem[] {
  let best: GraphItem[] = []
  for (const e of preset.expressions) {
    const items = parseItems(e)
    const there = items.filter((i) => canDraw(log, i))
    if (there.length === items.length) return there
    if (there.length > best.length) best = there
  }
  return best
}
export const presets = (): readonly GraphPreset[] => PRESETS
