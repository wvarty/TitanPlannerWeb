/**
 * DroneCAN's message definitions, and how their values go to bytes and back. TP has these as generated C#
 * (ExtLibs/DroneCAN/canard_dsdlc and out); here the definitions themselves are read, when a type is first used.
 * https://dronecan.github.io/Specification/3._Data_structure_description_language/
 */
import { DEFINITIONS } from './generated/definitions.ts'

/** Numbers, bigint where a number can't hold it (over 53 bits), bytes for arrays of uint8, and a union has its one field. */
export type DsdlValue = number | bigint | boolean | Uint8Array | DsdlValue[] | { [field: string]: DsdlValue }
export type DsdlStruct = { [field: string]: DsdlValue }

interface Scalar { kind: 'bool' | 'uint' | 'int' | 'float' | 'void'; bits: number; truncated: boolean }
interface ArrayOf { kind: 'array'; of: FieldType; max: number; dynamic: boolean }
interface Nested { kind: 'struct'; type: DsdlType }
type FieldType = Scalar | ArrayOf | Nested
interface Field { name: string; type: FieldType }
export interface Compound { union: boolean; fields: Field[] }

export interface DsdlType {
  name: string
  /** -1 for one only used inside others */
  id: number
  service: boolean
  /** a message's fields are its request's */
  request: Compound
  response: Compound
  /** "HEALTH_OK" to 0; a service's are both halves' together */
  constants: ReadonlyMap<string, number>
  readonly signature: bigint
}

const TEXT = new Map(DEFINITIONS.map(([name, id, text]) => [name, { id, text }]))
const cache = new Map<string, DsdlType>()

export const typeNames = (): string[] => [...TEXT.keys()]
export function typeOf(name: string): DsdlType {
  let t = cache.get(name)
  if (!t) {
    const found = TEXT.get(name)
    if (!found) throw new Error(`No DroneCAN type ${name}`)
    cache.set(name, (t = parse(name, found.id, found.text)))
  }
  return t
}
const byId = (service: boolean) => {
  let map: Map<number, string> | undefined
  return (id: number): DsdlType | undefined => {
    map ??= new Map(DEFINITIONS.filter(([, i, text]) => i >= 0 && /^---$/m.test(text) === service).map(([name, i]) => [i, name]))
    const name = map.get(id)
    return name === undefined ? undefined : typeOf(name)
  }
}
export const messageById = byId(false)
export const serviceById = byId(true)

// ---- reading a definition ----

function parse(name: string, id: number, text: string): DsdlType {
  const halves: [Compound, Compound] = [{ union: false, fields: [] }, { union: false, fields: [] }]
  const constants = new Map<string, number>()
  let half = halves[0]
  let service = false
  let signature: bigint | undefined
  for (const line of text.split('\n')) {
    if (line === '') continue // a type without fields
    // ArduPilot's way to have a maker's own number instead
    const given = /^OVERRIDE_SIGNATURE (0x[0-9a-f]+)$/i.exec(line)?.[1]
    if (given) signature = BigInt(given)
    else if (line === '---') {
      half = halves[1]
      service = true
    } else if (line === '@union') half.union = true
    else {
      const constant = /^(?:(?:saturated|truncated) )?\w+ (\w+) ?= ?(.+)$/.exec(line)
      if (constant) constants.set(constant[1]!, constantValue(constant[2]!))
      else {
        const words = line.split(' ')
        const truncated = words[0] === 'truncated'
        if (truncated || words[0] === 'saturated') words.shift()
        half.fields.push({ name: words[1] ?? '', type: fieldType(words[0]!, truncated, name) })
      }
    }
  }
  return {
    name, id, service, request: halves[0], response: halves[1], constants,
    get signature() {
      return (signature ??= signatureOf(name, service, halves))
    },
  }
}
function constantValue(text: string): number {
  const quoted = /^'(\\?.)'$/.exec(text)?.[1]
  if (quoted !== undefined) return quoted === '\\n' ? 10 : quoted.charCodeAt(quoted.length - 1)
  return text === 'true' ? 1 : text === 'false' ? 0 : Number(text)
}
function fieldType(text: string, truncated: boolean, within: string): FieldType {
  const array = /^(.+)\[(<=?)?(\d+)\]$/.exec(text)
  if (array) {
    const n = Number(array[3])
    return { kind: 'array', of: fieldType(array[1]!, truncated, within), max: array[2] === '<' ? n - 1 : n, dynamic: array[2] !== undefined }
  }
  const scalar = /^(uint|int|float|void)(\d+)$/.exec(text)
  if (scalar) return { kind: scalar[1] as Scalar['kind'], bits: Number(scalar[2]), truncated }
  if (text === 'bool') return { kind: 'bool', bits: 1, truncated }
  // a name without dots is in the same namespace
  return { kind: 'struct', type: typeOf(text.includes('.') ? text : `${within.slice(0, within.lastIndexOf('.'))}.${text}`) }
}

// ---- signatures ----

/** CRC-64-WE, https://dronecan.github.io/Specification/3._Data_structure_description_language/#signature */
function crc64(data: Iterable<number>, from?: bigint): bigint {
  const MASK = 0xffffffffffffffffn
  let crc = from === undefined ? MASK : from ^ MASK
  for (const b of data) {
    crc ^= BigInt(b) << 56n
    for (let i = 0; i < 8; i++) crc = crc & 0x8000000000000000n ? ((crc << 1n) & MASK) ^ 0x42f0e1eba9ea3693n : crc << 1n
  }
  return crc ^ MASK
}
/** Eight bytes, the lowest first. */
export const signatureBytes = (s: bigint): number[] => Array.from({ length: 8 }, (_, i) => Number((s >> BigInt(8 * i)) & 0xffn))

function normalized(t: FieldType): string {
  switch (t.kind) {
    case 'struct': return t.type.name
    case 'array': return `${normalized(t.of)}[${t.dynamic ? '<=' : ''}${t.max}]`
    case 'void': return `void${t.bits}`
    default: return `${t.truncated ? 'truncated' : 'saturated'} ${t.kind}${t.kind === 'bool' ? '' : t.bits}`
  }
}
function signatureOf(name: string, service: boolean, halves: readonly Compound[]): bigint {
  const text = halves.slice(0, service ? 2 : 1).map((h) => [...(h.union ? ['@union'] : []), ...h.fields.map((f) => `${normalized(f.type)} ${f.name}`.trim())])
  const lines = [name, ...text[0]!, ...(service ? ['---', ...text[1]!] : [])]
  let signature = crc64(new TextEncoder().encode(lines.join('\n')))
  for (const f of halves.flatMap((h) => h.fields)) {
    let t = f.type
    while (t.kind === 'array') t = t.of
    if (t.kind === 'struct') signature = crc64([...signatureBytes(t.type.signature), ...signatureBytes(signature)], signature)
  }
  return signature
}

// ---- bits ----

const bitLength = (n: number): number => (n === 0 ? 0 : 32 - Math.clz32(n))
/** At least how many bits a value takes: an array only goes without its length at the end when its items have whole bytes. */
function minBits(t: FieldType): number {
  if (t.kind === 'array') return t.dynamic ? bitLength(t.max) : t.max * minBits(t.of)
  if (t.kind !== 'struct') return t.bits
  const bits = t.type.request.fields.map((f) => minBits(f.type))
  return t.type.request.union ? bitLength(bits.length - 1) + Math.min(...bits) : bits.reduce((a, b) => a + b, 0)
}

class Writer {
  #bytes: number[] = []
  #bit = 0
  /** Whole bytes the lowest first, each from its top bit; then what is left over. */
  bits(value: bigint, count: number): void {
    for (let done = 0; done < count; done += 8) {
      const n = Math.min(8, count - done)
      const byte = Number((value >> BigInt(done)) & BigInt((1 << n) - 1))
      for (let i = n - 1; i >= 0; i--) {
        if (this.#bit % 8 === 0) this.#bytes.push(0)
        this.#bytes[this.#bit >> 3]! |= ((byte >> i) & 1) << (7 - (this.#bit % 8))
        this.#bit++
      }
    }
  }
  get result(): Uint8Array {
    return Uint8Array.from(this.#bytes)
  }
}
class Reader {
  #data: Uint8Array
  #bit = 0
  constructor(data: Uint8Array) {
    this.#data = data
  }
  get left(): number {
    return this.#data.length * 8 - this.#bit
  }
  /** Past the end everything is 0, as TP's canardDecodeScalar leaves it. */
  byte(count: number): number {
    let v = 0
    for (let i = 0; i < count; i++, this.#bit++) v = (v << 1) | (((this.#data[this.#bit >> 3] ?? 0) >> (7 - (this.#bit % 8))) & 1)
    return v
  }
  uint(count: number): number {
    let v = 0
    for (let done = 0; done < count; done += 8) v += this.byte(Math.min(8, count - done)) * 2 ** done
    return v
  }
  big(count: number): bigint {
    let v = 0n
    for (let done = 0; done < count; done += 8) v |= BigInt(this.byte(Math.min(8, count - done))) << BigInt(done)
    return v
  }
}

const view = new DataView(new ArrayBuffer(8))
/** To a half, the nearest one, ties to even. What is too large is the largest, as `saturated` has it. */
export function toFloat16(v: number): number {
  if (Number.isNaN(v)) return 0x7e00
  const sign = v < 0 || Object.is(v, -0) ? 0x8000 : 0
  const a = Math.abs(v)
  if (a === Infinity) return sign | 0x7c00
  if (a >= 65504) return sign | 0x7bff
  const exponent = Math.max(-14, Math.floor(Math.log2(a || 1e-30)))
  const scaled = a / 2 ** (exponent - 10)
  const down = Math.floor(scaled)
  const up = scaled - down > 0.5 || (scaled - down === 0.5 && down % 2 === 1) ? 1 : 0
  // a mantissa that rounds up past its end carries into the exponent
  return sign | (((exponent + 14) << 10) + down + up)
}
export function fromFloat16(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const exponent = (h >> 10) & 0x1f
  const mantissa = h & 0x3ff
  if (exponent === 0x1f) return mantissa ? NaN : sign * Infinity
  return sign * (exponent === 0 ? mantissa * 2 ** -24 : (mantissa + 1024) * 2 ** (exponent - 25))
}

function writeScalar(w: Writer, t: Scalar, value: DsdlValue | undefined): void {
  if (t.kind === 'void') return w.bits(0n, t.bits)
  if (t.kind === 'bool') return w.bits(value ? 1n : 0n, 1)
  if (t.kind === 'float') {
    const v = Number(value ?? 0)
    if (t.bits === 16) return w.bits(BigInt(toFloat16(v)), 16)
    if (t.bits === 32) view.setFloat32(0, v, true)
    else view.setFloat64(0, v, true)
    return w.bits(t.bits === 32 ? BigInt(view.getUint32(0, true)) : view.getBigUint64(0, true), t.bits)
  }
  let v = typeof value === 'bigint' ? value : BigInt(Math.trunc(Number(value ?? 0)) || 0)
  if (!t.truncated) {
    const max = (1n << BigInt(t.kind === 'int' ? t.bits - 1 : t.bits)) - 1n
    const min = t.kind === 'int' ? -max - 1n : 0n
    v = v > max ? max : v < min ? min : v
  }
  w.bits(BigInt.asUintN(t.bits, v), t.bits)
}
function readScalar(r: Reader, t: Scalar): DsdlValue {
  if (t.kind === 'bool') return r.byte(1) === 1
  if (t.kind === 'float') {
    if (t.bits === 16) return fromFloat16(r.uint(16))
    if (t.bits === 32) {
      view.setUint32(0, r.uint(32), true)
      return view.getFloat32(0, true)
    }
    view.setBigUint64(0, r.big(64), true)
    return view.getFloat64(0, true)
  }
  if (t.bits > 53) return t.kind === 'int' ? BigInt.asIntN(t.bits, r.big(t.bits)) : r.big(t.bits)
  const v = r.uint(t.bits)
  return t.kind === 'int' && v >= 2 ** (t.bits - 1) ? v - 2 ** t.bits : v
}

const isBytes = (t: FieldType): boolean => t.kind === 'uint' && t.bits === 8
/** `tail`: it is the last thing in the transfer, where an array goes without its length on classic CAN. */
function write(w: Writer, t: FieldType, value: DsdlValue | undefined, tail: boolean): void {
  if (t.kind === 'struct') return writeCompound(w, t.type.request, (value ?? {}) as DsdlStruct, tail)
  if (t.kind !== 'array') return writeScalar(w, t, value)
  const items = (value ?? []) as ArrayLike<DsdlValue>
  const count = t.dynamic ? Math.min(items.length, t.max) : t.max
  if (t.dynamic && !(tail && minBits(t.of) >= 8)) w.bits(BigInt(count), bitLength(t.max))
  for (let i = 0; i < count; i++) write(w, t.of, items[i], tail && i === count - 1)
}
function read(r: Reader, t: FieldType, tail: boolean): DsdlValue {
  if (t.kind === 'struct') return readCompound(r, t.type.request, tail)
  if (t.kind !== 'array') return readScalar(r, t)
  const least = minBits(t.of)
  const toEnd = t.dynamic && tail && least >= 8
  const count = !t.dynamic ? t.max : toEnd ? t.max : Math.min(r.uint(bitLength(t.max)), t.max)
  const out: DsdlValue[] = []
  // a length the data doesn't have is one that isn't to be believed
  for (let i = 0; i < count && (!t.dynamic || r.left >= Math.max(least, 1)); i++) out.push(read(r, t.of, tail && i === count - 1))
  return isBytes(t.of) ? Uint8Array.from(out as number[]) : out
}
function writeCompound(w: Writer, c: Compound, value: DsdlStruct, tail: boolean): void {
  if (c.union) {
    const index = Math.max(0, c.fields.findIndex((f) => value[f.name] !== undefined))
    w.bits(BigInt(index), bitLength(c.fields.length - 1))
    const f = c.fields[index]!
    write(w, f.type, value[f.name], tail)
  } else c.fields.forEach((f, i) => write(w, f.type, value[f.name], tail && i === c.fields.length - 1))
}
function readCompound(r: Reader, c: Compound, tail: boolean): DsdlStruct {
  if (c.union) {
    const f = c.fields[r.uint(bitLength(c.fields.length - 1))]
    return f ? { [f.name]: read(r, f.type, tail) } : {}
  }
  const out: DsdlStruct = {}
  c.fields.forEach((f, i) => {
    const v = f.type.kind === 'void' ? void r.uint(f.type.bits) : read(r, f.type, tail && i === c.fields.length - 1)
    if (v !== undefined) out[f.name] = v
  })
  return out
}

/** Fields left out are 0. `fd`: on CAN FD an array at the end has its length all the same. */
export function encode(c: Compound, value: DsdlStruct, fd = false): Uint8Array {
  const w = new Writer()
  writeCompound(w, c, value, !fd)
  return w.result
}
export const decode = (c: Compound, data: Uint8Array, fd = false): DsdlStruct => readCompound(new Reader(data), c, !fd)

/** Bytes that are text: up to the first 0. */
export function textOf(value: DsdlValue | undefined): string {
  if (!(value instanceof Uint8Array)) return ''
  const end = value.indexOf(0)
  return new TextDecoder().decode(end < 0 ? value : value.subarray(0, end))
}
export const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)
