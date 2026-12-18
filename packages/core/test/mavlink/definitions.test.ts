import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIELD_TYPES, RAW_MESSAGES } from '../../src/mavlink/generated/defs.ts'
import * as enums from '../../src/mavlink/generated/enums.ts'

interface Cs {
  messages: { id: number; name: string; crc: number; minLen: number; len: number; fields: [string, string, number][] }[]
  enums: Record<string, Record<string, string>>
}
const cs = JSON.parse(readFileSync(new URL('../../../../testdata/mavlink/mavlink-cs.json', import.meta.url), 'utf8')) as Cs

describe('P-CORE-01 definitions equal TP Mavlink.cs', () => {
  it('has the same messages: ID, name, CRC extra and lengths', () => {
    const ours = RAW_MESSAGES.map(([id, name, crc, minLen, len]) => ({ id, name, crc, minLen, len }))
    const theirs = cs.messages.map(({ id, name, crc, minLen, len }) => ({ id, name, crc, minLen, len }))
    expect(ours).toEqual(theirs.sort((a, b) => a.id - b.id))
  })
  it('has the same fields in the same wire order, with the same types and array lengths', () => {
    const type = (t: string) => (t === 'char' ? 'uint8_t' : t)
    const theirs = new Map(cs.messages.map((m) => [m.name, m.fields]))
    for (const [, name, , , , fields] of RAW_MESSAGES)
      expect(fields.map((f) => [f[0], type(FIELD_TYPES[f[1]]!), f[2]]), name).toEqual(
        // a C# keyword takes an @ or a prefix in the struct; the wire does not carry names
        theirs.get(name)!.map(([n, t, a]) => [n, t, a]))
  })
  it('has the same enums and values', () => {
    const ours = enums as unknown as Record<string, Record<string, number | bigint>>
    for (const [name, values] of Object.entries(cs.enums)) {
      expect(ours[name], name).toBeDefined()
      const mine = Object.fromEntries(Object.entries(ours[name]!).map(([k, v]) => [k, v.toString()]))
      expect(mine, name).toEqual(values)
    }
  })
})
