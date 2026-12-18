/**
 * Generates the TypeScript MAVLink dialect from the XML Titan Planner generates Mavlink.cs from
 * (`all.xml` and `offspec.xml`, wire protocol 2.0, see TP ExtLibs/Mavlink/regenerate.bat).
 *
 * The rules for field order, CRC extra, enum merging and enum value names are pymavlink's
 * (generator/mavparse.py, generator/mavgen_CS.py). packages/core/test/mavlink/definitions.test.ts
 * compares the result with TP's generated Mavlink.cs.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { XMLParser } from 'fast-xml-parser'

const here = import.meta.dirname
const defsDir = join(here, 'message_definitions')
const outDir = resolve(here, '../../packages/core/src/mavlink/generated')

interface XNode {
  [tag: string]: XNode[] | string | Record<string, string> | undefined
}
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
})
const tagOf = (n: XNode): string => Object.keys(n).find((k) => k !== ':@') ?? ''
const kids = (n: XNode): XNode[] => (n[tagOf(n)] as XNode[]) ?? []
const attrs = (n: XNode): Record<string, string> => (n[':@'] as Record<string, string>) ?? {}
const text = (n: XNode): string =>
  kids(n)
    .map((k) => (typeof k['#text'] === 'string' ? (k['#text'] as string) : text(k)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

interface Field {
  name: string
  type: string
  array: number
  enum: string
  units: string
  desc: string
  ext: boolean
  offset: number
}
interface Message {
  id: number
  name: string
  desc: string
  xml: Field[]
  wire: Field[]
  minLen: number
  len: number
  crc: number
}
interface Entry {
  name: string
  value: bigint
  auto: boolean
  desc: string
  hasLocation: boolean
  params: string[]
}
interface Enum {
  name: string
  desc: string
  bitmask: boolean
  entries: Entry[]
  start: bigint
  highest: bigint
}

const SIZE: Record<string, number> = {
  char: 1, uint8_t: 1, int8_t: 1, uint16_t: 2, int16_t: 2, uint32_t: 4, int32_t: 4, float: 4,
  uint64_t: 8, int64_t: 8, double: 8,
}

function parseValue(s: string): bigint {
  const pow = /^\s*(\d+)\s*\*\*\s*(\d+)\s*$/.exec(s)
  if (pow) return BigInt(pow[1]!) ** BigInt(pow[2]!)
  return s.trim().startsWith('-') ? -BigInt(s.trim().slice(1)) : BigInt(s.trim())
}

class Crc {
  value = 0xffff
  add(bytes: Iterable<number>): void {
    for (const b of bytes) {
      let t = (b ^ this.value) & 0xff
      t = (t ^ (t << 4)) & 0xff
      this.value = ((this.value >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff
    }
  }
  str(s: string): void {
    this.add(Buffer.from(s, 'latin1'))
  }
}

function parseMessage(node: XNode): Message {
  const a = attrs(node)
  let ext = false
  let desc = ''
  const xml: Field[] = []
  for (const k of kids(node)) {
    const tag = tagOf(k)
    if (tag === 'description') desc = text(k)
    else if (tag === 'extensions') ext = true
    else if (tag === 'field') {
      const f = attrs(k)
      let type = f.type!
      let array = 0
      const m = /^(\w+)\[(\d+)\]$/.exec(type)
      if (m) {
        type = m[1]!
        array = Number(m[2])
      }
      if (type === 'uint8_t_mavlink_version') type = 'uint8_t'
      if (!(type in SIZE)) throw new Error(`unknown type ${type} in ${a.name}`)
      xml.push({ name: f.name!, type, array, enum: f.enum ?? '', units: f.units ?? '', desc: text(k), ext, offset: 0 })
    }
  }
  const base = xml.filter((f) => !f.ext)
  const wire = [...base.sort((p, q) => SIZE[q.type]! - SIZE[p.type]!), ...xml.filter((f) => f.ext)]
  let offset = 0
  let minLen = 0
  for (const f of wire) {
    f.offset = offset
    offset += SIZE[f.type]! * Math.max(1, f.array)
    if (!f.ext) minLen = offset
  }
  const crc = new Crc()
  crc.str(`${a.name} `)
  for (const f of wire) {
    if (f.ext) continue
    crc.str(`${f.type} `)
    crc.str(`${f.name} `)
    if (f.array) crc.add([f.array])
  }
  return {
    id: Number(a.id), name: a.name!, desc, xml, wire, minLen, len: offset,
    crc: (crc.value & 0xff) ^ (crc.value >> 8),
  }
}

function parseEnum(node: XNode): Enum {
  const a = attrs(node)
  const e: Enum = { name: a.name!, desc: '', bitmask: a.bitmask === 'true', entries: [], start: 0n, highest: 0n }
  let first = true
  for (const k of kids(node)) {
    const tag = tagOf(k)
    if (tag === 'description') e.desc = text(k)
    if (tag !== 'entry') continue
    const ka = attrs(k)
    const auto = ka.value === undefined
    const value = auto ? e.highest + 1n : parseValue(ka.value!)
    const params = Array.from({ length: 7 }, () => '')
    let desc = ''
    for (const c of kids(k)) {
      if (tagOf(c) === 'description') desc = text(c)
      if (tagOf(c) === 'param') params[Number(attrs(c).index) - 1] = attrs(c).label || text(c)
    }
    if (first) e.start = value
    first = false
    if (value > e.highest || e.entries.length === 0) e.highest = value
    e.entries.push({ name: ka.name!, value, auto, desc, hasLocation: ka.hasLocation === 'true', params })
  }
  return e
}

/** Files in the order pymavlink reads them: breadth first, each once. */
function readAll(roots: string[]): { messages: Message[]; enums: Enum[] } {
  const seen = new Set<string>()
  const files: { messages: Message[]; enums: Enum[] }[] = []
  let queue = roots
  while (queue.length > 0) {
    const next: string[] = []
    for (const file of queue) {
      if (seen.has(file)) continue
      seen.add(file)
      const doc = parser.parse(readFileSync(join(defsDir, file), 'utf8')) as XNode[]
      const root = doc.find((n) => tagOf(n) === 'mavlink')!
      const f = { messages: [] as Message[], enums: [] as Enum[] }
      for (const n of kids(root)) {
        const tag = tagOf(n)
        if (tag === 'include') next.push(text(n))
        else if (tag === 'enums') f.enums.push(...kids(n).filter((k) => tagOf(k) === 'enum').map(parseEnum))
        else if (tag === 'messages') f.messages.push(...kids(n).filter((k) => tagOf(k) === 'message').map(parseMessage))
      }
      files.push(f)
    }
    queue = next
  }
  const enums = new Map<string, Enum>()
  const messages = new Map<number, Message>()
  for (const f of files) {
    for (const e of f.enums) {
      const have = enums.get(e.name)
      if (!have) {
        enums.set(e.name, e)
        continue
      }
      if (have.start <= e.highest && have.highest >= e.start)
        for (const entry of have.entries)
          if (entry.value <= e.highest && entry.auto) {
            entry.value = e.highest + 1n
            e.highest = entry.value
          }
      have.entries.push(...e.entries)
      have.desc ||= e.desc
      have.bitmask ||= e.bitmask
    }
    for (const m of f.messages) if (!messages.has(m.id)) messages.set(m.id, m)
  }
  for (const e of enums.values()) e.entries.sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
  return {
    messages: [...messages.values()].sort((a, b) => a.id - b.id),
    enums: [...enums.values()].sort((a, b) => (a.name < b.name ? -1 : 1)),
  }
}

/** mavgen_CS.py's names: every NAV_ goes, then the enum's own prefix, and a leading digit takes an underscore. */
function shortName(e: Enum, entry: Entry): string {
  const n = entry.name.replaceAll('NAV_', '').replaceAll(`${e.name}_`, '')
  return /^\d/.test(n) ? `_${n}` : n
}

const { messages, enums } = readAll(['all.xml', 'offspec.xml'])
const banner = '// Generated by tools/mavgen/mavgen.ts from Titan Planner\'s message definitions. Do not edit.\n'

let enumsTs = banner
for (const e of enums) {
  const big = e.entries.some((x) => x.value > BigInt(Number.MAX_SAFE_INTEGER))
  enumsTs += `\nexport const ${e.name} = {\n`
  const used = new Set<string>()
  for (const x of e.entries) {
    const n = shortName(e, x)
    if (used.has(n)) continue
    used.add(n)
    enumsTs += `  ${n}: ${x.value}${big ? 'n' : ''},\n`
  }
  enumsTs += `} as const\nexport type ${e.name} = (typeof ${e.name})[keyof typeof ${e.name}]\n`
}

const located = enums.find((e) => e.name === 'MAV_CMD')!.entries.filter((x) => x.hasLocation).map((x) => Number(x.value))
enumsTs += `\n/** MAV_CMD values whose param 5 and 6 are a position. */\nexport const LOCATION_COMMANDS: ReadonlySet<number> = new Set([${located.join(', ')}])\n`

const tsType = (f: Field): string => {
  if (f.type === 'char') return 'string'
  const t = SIZE[f.type] === 8 && f.type !== 'double' ? 'bigint' : 'number'
  return f.array ? `${t}[]` : t
}
let messagesTs = `${banner}
/** Every message's decoded payload, by name. 64-bit integers are bigint; char arrays are strings cut at the first NUL. */
export interface MavMessages {
`
for (const m of messages)
  messagesTs += `  ${m.name}: { ${m.xml.map((f) => `${f.name}: ${tsType(f)}`).join('; ')} }\n`
messagesTs += `}\nexport type MavMessageName = keyof MavMessages\n\nexport const MSG_ID = {\n`
for (const m of messages) messagesTs += `  ${m.name}: ${m.id},\n`
messagesTs += '} as const\n'

const TYPES = ['char', 'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'float', 'uint64_t', 'int64_t', 'double']
let defsTs = `${banner}
/** [name, type index, array length (0 for a single value), offset, units, enum] in wire order. */
export type RawField = readonly [string, number, number, number, string, string]
/** [id, name, CRC extra, length without extensions, length, fields] */
export type RawMessage = readonly [number, string, number, number, number, readonly RawField[]]
export const FIELD_TYPES = ${JSON.stringify(TYPES)} as const
export const RAW_MESSAGES: readonly RawMessage[] = [
`
for (const m of messages)
  defsTs += `  ${JSON.stringify([m.id, m.name, m.crc, m.minLen, m.len, m.wire.map((f) => [f.name, TYPES.indexOf(f.type), f.array, f.offset, f.units, f.enum])])},\n`
defsTs += ']\n'

const docs = {
  messages: Object.fromEntries(messages.map((m) => [m.name, { desc: m.desc, fields: Object.fromEntries(m.xml.map((f) => [f.name, f.desc])) }])),
  enums: Object.fromEntries(
    enums.map((e) => [e.name, {
      desc: e.desc,
      bitmask: e.bitmask,
      entries: Object.fromEntries(e.entries.map((x) => [shortName(e, x), {
        value: x.value.toString(), desc: x.desc,
        ...(x.hasLocation ? { hasLocation: true } : {}),
        ...(x.params.some(Boolean) ? { params: x.params } : {}),
      }])),
    }]),
  ),
}

mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'enums.ts'), enumsTs)
writeFileSync(join(outDir, 'messages.ts'), messagesTs)
writeFileSync(join(outDir, 'defs.ts'), defsTs)
writeFileSync(join(outDir, 'docs.json'), JSON.stringify(docs))
console.log(`${messages.length} messages, ${enums.length} enums -> ${dirname(join(outDir, 'x'))}`)
