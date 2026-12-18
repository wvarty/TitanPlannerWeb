import { FIELD_TYPES, RAW_MESSAGES } from './generated/defs.ts'
import type { MavMessageName, MavMessages } from './generated/messages.ts'

export interface FieldDef {
  readonly name: string
  readonly type: (typeof FIELD_TYPES)[number]
  /** 0 for a single value */
  readonly array: number
  readonly offset: number
  readonly units: string
  readonly enum: string
}
export interface MessageDef {
  readonly id: number
  readonly name: MavMessageName
  readonly crcExtra: number
  /** payload length without the extension fields */
  readonly minLength: number
  readonly length: number
  /** in wire order */
  readonly fields: readonly FieldDef[]
  readonly targetSystem: FieldDef | undefined
  readonly targetComponent: FieldDef | undefined
}

const byId = new Map<number, MessageDef>()
const byName = new Map<string, MessageDef>()
for (const [id, name, crcExtra, minLength, length, raw] of RAW_MESSAGES) {
  const fields = raw.map(([n, t, array, offset, units, en]) => ({ name: n, type: FIELD_TYPES[t]!, array, offset, units, enum: en }))
  const def: MessageDef = {
    id, name: name as MavMessageName, crcExtra, minLength, length, fields,
    // TP MavlinkHeader.cs GetTargetSystemField: MANUAL_CONTROL calls its target `target`
    targetSystem: fields.find((f) => f.name === 'target_system') ?? (name === 'MANUAL_CONTROL' ? fields.find((f) => f.name === 'target') : undefined),
    targetComponent: fields.find((f) => f.name === 'target_component'),
  }
  byId.set(id, def)
  byName.set(name, def)
}
export const messageById = (id: number): MessageDef | undefined => byId.get(id)
export const messageByName = (name: string): MessageDef | undefined => byName.get(name)
export const allMessages = (): readonly MessageDef[] => [...byId.values()]

export const FIELD_SIZE: Record<FieldDef['type'], number> = {
  char: 1, uint8_t: 1, int8_t: 1, uint16_t: 2, int16_t: 2, uint32_t: 4, int32_t: 4, float: 4, uint64_t: 8, int64_t: 8, double: 8,
}

function read(v: DataView, type: FieldDef['type'], o: number): number | bigint {
  switch (type) {
    case 'char':
    case 'uint8_t': return v.getUint8(o)
    case 'int8_t': return v.getInt8(o)
    case 'uint16_t': return v.getUint16(o, true)
    case 'int16_t': return v.getInt16(o, true)
    case 'uint32_t': return v.getUint32(o, true)
    case 'int32_t': return v.getInt32(o, true)
    case 'float': return v.getFloat32(o, true)
    case 'uint64_t': return v.getBigUint64(o, true)
    case 'int64_t': return v.getBigInt64(o, true)
    case 'double': return v.getFloat64(o, true)
  }
}
function write(v: DataView, type: FieldDef['type'], o: number, x: number | bigint): void {
  switch (type) {
    case 'char':
    case 'uint8_t': return v.setUint8(o, Number(x))
    case 'int8_t': return v.setInt8(o, Number(x))
    case 'uint16_t': return v.setUint16(o, Number(x), true)
    case 'int16_t': return v.setInt16(o, Number(x), true)
    case 'uint32_t': return v.setUint32(o, Number(x), true)
    case 'int32_t': return v.setInt32(o, Number(x), true)
    case 'float': return v.setFloat32(o, Number(x), true)
    case 'uint64_t': return v.setBigUint64(o, BigInt(x), true)
    case 'int64_t': return v.setBigInt64(o, BigInt(x), true)
    case 'double': return v.setFloat64(o, Number(x), true)
  }
}

const utf8 = new TextDecoder()
const utf8Out = new TextEncoder()

/** Payload bytes to an object. Bytes past the end were zeros the sender trimmed. */
export function decodePayload(def: MessageDef, payload: Uint8Array): Record<string, unknown> {
  const full = new Uint8Array(def.length)
  full.set(payload.subarray(0, def.length))
  const v = new DataView(full.buffer)
  const out: Record<string, unknown> = {}
  for (const f of def.fields) {
    if (f.type === 'char') {
      const bytes = full.subarray(f.offset, f.offset + Math.max(1, f.array))
      const end = bytes.indexOf(0)
      out[f.name] = utf8.decode(end < 0 ? bytes : bytes.subarray(0, end))
    } else if (f.array) {
      const size = FIELD_SIZE[f.type]
      out[f.name] = Array.from({ length: f.array }, (_, i) => read(v, f.type, f.offset + i * size))
    } else out[f.name] = read(v, f.type, f.offset)
  }
  return out
}

/** An object to its full-length payload. Fields left out are zero. char arrays take a string or bytes. */
export function encodePayload(def: MessageDef, values: Readonly<Record<string, unknown>>): Uint8Array {
  const out = new Uint8Array(def.length)
  const v = new DataView(out.buffer)
  for (const f of def.fields) {
    const x = values[f.name]
    if (x === undefined || x === null) continue
    const n = Math.max(1, f.array)
    if (typeof x === 'string') out.set(utf8Out.encode(x).subarray(0, n), f.offset)
    else if (typeof x === 'number' || typeof x === 'bigint') write(v, f.type, f.offset, x)
    else {
      const a = x as ArrayLike<number | bigint>
      const size = FIELD_SIZE[f.type]
      for (let i = 0; i < Math.min(n, a.length); i++) write(v, f.type, f.offset + i * size, a[i]!)
    }
  }
  return out
}

export type { MavMessageName, MavMessages }
