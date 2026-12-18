/**
 * Reduces TP's generated ExtLibs/Mavlink/Mavlink.cs to the facts our codec must agree with, for
 * packages/core/test/mavlink/definitions.test.ts. Usage: node extract-cs.ts <path to Mavlink.cs>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const src = readFileSync(process.argv[2]!, 'utf8')
const CS: Record<string, string> = {
  byte: 'uint8_t', sbyte: 'int8_t', ushort: 'uint16_t', short: 'int16_t', uint: 'uint32_t', int: 'int32_t',
  ulong: 'uint64_t', long: 'int64_t', float: 'float', double: 'double',
}
const messages = [...src.matchAll(/new message_info\((\d+), "(\w+)", (\d+), (\d+), (\d+), typeof\( (\w+) \)\)/g)]
  .map((m) => ({ id: Number(m[1]), name: m[2]!, crc: Number(m[3]), minLen: Number(m[4]), len: Number(m[5]), struct: m[6]! }))
const structs: Record<string, [string, string, number][]> = {}
for (const m of src.matchAll(/public struct (mavlink_\w+_t)\r?\n\s*\{([\s\S]*?)\n {4}\};/g)) {
  const fields: [string, string, number][] = []
  for (const f of m[2]!.matchAll(/(?:SizeConst=(\d+)\)\]\s*)?public\s+(?:\/\*\w+\*\/)?(\w+)(\[\])? @?(\w+);/g))
    fields.push([f[4]!, CS[f[2]!] ?? f[2]!, f[3] ? Number(f[1]) : 0])
  structs[m[1]!] = fields
}
const enums: Record<string, Record<string, string>> = {}
for (const m of src.matchAll(/public enum (\w+): *\w+[^\n]*\r?\n\s*\{([\s\S]*?)\n {4}\};/g)) {
  if (m[1] === 'MAVLINK_MSG_ID') continue
  const values: Record<string, string> = {}
  for (const e of m[2]!.matchAll(/^\s*(\w+)=(-?\d+),/gm)) values[e[1]!] = e[2]!
  enums[m[1]!] = values
}
const out = resolve(import.meta.dirname, '../../testdata/mavlink')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'mavlink-cs.json'), JSON.stringify({ messages: messages.map((m) => ({ ...m, fields: structs[m.struct] })), enums }))
console.log(messages.length, Object.keys(structs).length, Object.keys(enums).length)
