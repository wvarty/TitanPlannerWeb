/** A camera's own settings as its definition file describes them. TP CameraDefinition.cs; mavlink.io/en/services/camera_def.html */
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { isXz, unxz } from './xz.ts'

export const MAX_DEFINITION = 4 * 1024 * 1024
export const MAX_PARAMETERS = 512
export const MAX_OPTIONS = 512
/** 64-bit whole numbers are bigint; `custom` values are the 128 bytes */
export type CameraValue = number | bigint | Uint8Array
export interface CameraOption { label: string; value: CameraValue; exclusions: string[]; ranges: CameraRange[] }
export interface CameraRange { target: string; condition: string; options: CameraOption[] }

/** preserveOrder's nodes */
type Node = Record<string, unknown>
const nameOf = (n: Node): string => Object.keys(n).find((k) => k !== ':@') ?? ''
const children = (n: Node | undefined, name?: string): Node[] => {
  const list = n ? n[nameOf(n)] : undefined
  return Array.isArray(list) ? (list as Node[]).filter((c) => (name === undefined ? true : nameOf(c) === name)) : []
}
const child = (n: Node | undefined, name: string): Node | undefined => children(n, name)[0]
const attribute = (n: Node, name: string): string | undefined => (n[':@'] as Record<string, string> | undefined)?.[name]
const textOf = (n: Node | undefined): string => children(n).map((c) => (typeof c['#text'] === 'string' ? c['#text'] : textOf(c))).join('').trim()
const descendants = (n: Node, name: string): Node[] => children(n).flatMap((c) => [...(nameOf(c) === name ? [c] : []), ...descendants(c, name)])

const invalid = (what: string): never => { throw new Error(what) }
const types = ['uint8', 'int8', 'uint16', 'int16', 'uint32', 'int32', 'uint64', 'int64', 'float', 'double', 'custom']
/** what the whole-number types hold, by their number on the wire */
const limits: Readonly<Record<number, readonly [bigint, bigint]>> = {
  1: [0n, 0xffn], 2: [-0x80n, 0x7fn], 3: [0n, 0xffffn], 4: [-0x8000n, 0x7fffn], 5: [0n, 0xffffffffn], 6: [-0x80000000n, 0x7fffffffn],
  7: [0n, 0xffffffffffffffffn], 8: [-0x8000000000000000n, 0x7fffffffffffffffn],
}
export const CUSTOM = 11
const isFloat = (wire: number) => wire === 9 || wire === 10
/** "1.5" to 15 and 10: for steps of whole numbers, exactly */
function decimal(text: string): { n: bigint; scale: bigint } | undefined {
  const m = /^\s*\+?(\d+)(?:\.(\d*))?\s*$/.exec(text)
  return m ? { n: BigInt(m[1]! + (m[2] ?? '')), scale: 10n ** BigInt(m[2]?.length ?? 0) } : undefined
}

export class CameraParameter {
  readonly name: string
  readonly description: string
  readonly type: string
  /** MAV_PARAM_EXT_TYPE */
  readonly wireType: number
  /** shown in the settings window */
  readonly control: boolean
  readonly readOnly: boolean
  readonly writeOnly: boolean
  readonly min: CameraValue | undefined
  readonly max: CameraValue | undefined
  readonly step: string | undefined
  readonly options: CameraOption[] = []
  /** what changes with it and is read again */
  readonly updates: string[]

  constructor(e: Node, translate: (s: string) => string) {
    const flag = (name: string, values: string[]) => values.includes((attribute(e, name) ?? '').toLowerCase())
    this.name = attribute(e, 'name') ?? ''
    // eslint-disable-next-line no-control-regex
    if (!/^[\x01-\x7f]{1,16}$/.test(this.name)) invalid('Invalid camera parameter name')
    this.type = (attribute(e, 'type') ?? '').toLowerCase()
    this.wireType = types.indexOf(this.type === 'bool' ? 'uint8' : this.type) + 1
    if (this.wireType === 0) invalid(`Unsupported parameter type: ${this.type}`)
    this.description = translate(child(e, 'description') ? textOf(child(e, 'description')) : this.name)
    this.control = !flag('control', ['0', 'false']) && this.wireType !== CUSTOM
    this.readOnly = flag('readonly', ['1', 'true'])
    this.writeOnly = flag('writeonly', ['1', 'true'])
    this.updates = children(child(e, 'updates'), 'update').map(textOf)
    if (this.wireType === CUSTOM) return // a maker's own structure needs a window of its own
    const [min, max] = [attribute(e, 'min'), attribute(e, 'max')]
    if (min !== undefined) this.min = this.convert(min)
    if (max !== undefined) this.max = this.convert(max)
    if (this.min !== undefined && this.max !== undefined && this.min > this.max) invalid(`Invalid limits for ${this.name}`)
    this.step = attribute(e, 'step')
    if (this.step !== undefined && !(Number(this.step) > 0 && Number.isFinite(Number(this.step)))) invalid(`Invalid step for ${this.name}`)
    const option = (o: Node, value: CameraValue): CameraOption => ({ label: translate(attribute(o, 'name') ?? ''), value, exclusions: [], ranges: [] })
    for (const o of children(child(e, 'options'), 'option')) {
      if (this.options.length >= MAX_OPTIONS) invalid(`Too many options for ${this.name}`)
      const made = option(o, this.convert(attribute(o, 'value') ?? ''))
      made.exclusions.push(...descendants(o, 'exclude').map(textOf))
      for (const r of children(child(o, 'parameterranges'), 'parameterrange')) {
        const list = children(r, 'roption')
        if (list.length > MAX_OPTIONS) invalid(`Too many range options for ${this.name}`)
        // their values are of the parameter they limit, which may come later in the file: text until then
        made.ranges.push({ target: attribute(r, 'parameter') ?? '', condition: attribute(r, 'condition') ?? '', options: list.map((c) => option(c, (attribute(c, 'value') ?? '') as unknown as CameraValue)) })
      }
      this.options.push(made)
    }
    if (this.type === 'bool' && this.options.length === 0) {
      for (const [label, value] of [['Off', 0], ['On', 1]] as const) this.options.push({ label: translate(label), value, exclusions: [], ranges: [] })
    }
  }

  /** Text as this type holds it. Throws when it can't. */
  convert(text: string): CameraValue {
    if (this.wireType === CUSTOM) return invalid('Custom parameter has no numeric editor')
    if (isFloat(this.wireType)) {
      const n = text.trim() === '' ? NaN : Number(text)
      const v = this.wireType === 9 ? Math.fround(n) : n
      return Number.isFinite(v) ? v : invalid('Value must be finite')
    }
    const range = limits[this.wireType]!
    if (!/^\s*[+-]?\d+\s*$/.test(text)) invalid('Value must be a whole number')
    const n = BigInt(text.trim().replace(/^\+/, ''))
    if (n < range[0] || n > range[1]) invalid(`Value must be from ${range[0]} to ${range[1]}`)
    if (this.type === 'bool' && n > 1n) invalid('Boolean must be 0 or 1')
    return this.wireType >= 7 ? n : Number(n)
  }
  /** `options`: what may be chosen now */
  validate(text: string, options: readonly CameraOption[]): CameraValue {
    const value = this.convert(text) as number | bigint
    const { min, max, step } = this as { min?: number | bigint; max?: number | bigint; step?: string }
    if (min !== undefined && value < min) invalid(`Minimum: ${min}`)
    if (max !== undefined && value > max) invalid(`Maximum: ${max}`)
    if ((this.options.length > 0 || options.length > 0) && !options.some((o) => o.value === value)) invalid('Value is not an available option')
    if (step !== undefined && min !== undefined) {
      let valid: boolean
      if (!isFloat(this.wireType)) {
        const d = decimal(step)
        valid = d === undefined ? (Number(value) - Number(min)) % Number(step) === 0 : ((BigInt(value) - BigInt(min)) * d.scale) % d.n === 0n
      } else {
        const [v, low, by] = [Number(value), Number(min), Number(step)]
        const nearest = low + Math.round((v - low) / by) * by
        // what rounding to the wire's type may take, and no more: options that lie next to each other stay apart
        const tolerance = Math.max(Math.abs(v), Math.abs(low)) * (this.wireType === 9 ? 1.2e-7 : 4.5e-16)
        valid = Math.abs(v - nearest) <= Math.max(tolerance, this.wireType === 9 ? 1.4e-45 : Number.MIN_VALUE)
      }
      if (!valid) invalid(`Value must use steps of ${step}`)
    }
    return value
  }
  /** PARAM_EXT's 128 bytes, the number at their start */
  encode(value: CameraValue): Uint8Array {
    const out = new Uint8Array(128)
    const v = new DataView(out.buffer)
    if (value instanceof Uint8Array) throw new TypeError('Unsupported parameter type')
    switch (this.wireType) {
      case 1: v.setUint8(0, Number(value)); break
      case 2: v.setInt8(0, Number(value)); break
      case 3: v.setUint16(0, Number(value), true); break
      case 4: v.setInt16(0, Number(value), true); break
      case 5: v.setUint32(0, Number(value), true); break
      case 6: v.setInt32(0, Number(value), true); break
      case 7: v.setBigUint64(0, BigInt(value), true); break
      case 8: v.setBigInt64(0, BigInt(value), true); break
      case 9: v.setFloat32(0, Number(value), true); break
      case 10: v.setFloat64(0, Number(value), true); break
      default: throw new TypeError('Unsupported parameter type')
    }
    return out
  }
  decode(bytes: Uint8Array, type: number): CameraValue {
    if (type !== this.wireType || bytes.length !== 128) throw new TypeError('Unexpected parameter type or size')
    if (type === CUSTOM) return bytes
    const v = new DataView(bytes.buffer, bytes.byteOffset)
    const read = [
      () => v.getUint8(0), () => v.getInt8(0), () => v.getUint16(0, true), () => v.getInt16(0, true), () => v.getUint32(0, true), () => v.getInt32(0, true),
      () => v.getBigUint64(0, true), () => v.getBigInt64(0, true), () => v.getFloat32(0, true), () => v.getFloat64(0, true),
    ][type - 1]!
    return this.convert(formatValue(read()))
  }
}

/** The shortest text that is the same number in the value's type. */
export function formatValue(v: CameraValue | undefined, float = false): string {
  if (v === undefined) return ''
  if (v instanceof Uint8Array) return '(binary)'
  if (float && typeof v === 'number') for (let digits = 1; digits <= 9; digits++) {
    const short = Number(v.toPrecision(digits))
    if (Math.fround(short) === v) return String(short)
  }
  return String(v)
}
export const sameValue = (a: CameraValue | undefined, b: CameraValue | undefined): boolean =>
  a === b || (a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((x, i) => x === b[i]))

export type CameraValues = ReadonlyMap<string, CameraValue>
export class CameraDefinition {
  readonly parameters = new Map<string, CameraParameter>()
  readonly model: string

  /** `language`: "en_US", for a definition that has translations */
  constructor(data: Uint8Array, language = 'en_US') {
    if (data.length > MAX_DEFINITION) invalid('Camera definition is too large')
    const xml = new TextDecoder().decode(isXz(data) ? unxz(data, MAX_DEFINITION) : data).replace(/^\uFEFF/, '')
    if (/<!DOCTYPE/i.test(xml)) invalid('A camera definition may not have a document type')
    const ok = XMLValidator.validate(xml)
    if (ok !== true) invalid(`Not a MAVLink camera definition: ${ok.err.msg}`)
    const nodes = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false, parseAttributeValue: false, trimValues: false }).parse(xml) as Node[]
    const root = nodes.find((n) => nameOf(n) === 'mavlinkcamera')
    const about = child(root, 'definition')
    if (!root || !about) throw new Error('Not a MAVLink camera definition')
    this.model = child(about, 'model') ? textOf(child(about, 'model')) : 'Camera'
    const translate = translation(root, language)
    for (const e of children(child(root, 'parameters'), 'parameter')) {
      if (this.parameters.size >= MAX_PARAMETERS) invalid('Camera definition has too many parameters')
      const p = new CameraParameter(e, translate)
      if (this.parameters.has(p.name)) invalid(`Duplicate parameter ${p.name}`)
      this.parameters.set(p.name, p)
    }
    for (const p of this.parameters.values()) for (const o of p.options) for (const r of o.ranges) {
      const target = this.parameters.get(r.target)
      if (target && target.wireType !== CUSTOM) for (const c of r.options) c.value = target.convert(String(c.value))
    }
  }

  /** What is shown with these values, and what each may be set to. */
  controls(values: CameraValues): Map<string, readonly CameraOption[]> {
    const excluded = new Set<string>()
    const limited = new Map<string, readonly CameraOption[]>()
    for (const p of this.parameters.values()) {
      const value = values.get(p.name)
      if (value === undefined) continue
      for (const o of p.options) {
        if (!sameValue(o.value, value)) continue
        for (const x of o.exclusions) excluded.add(x)
        for (const r of o.ranges) if (!limited.has(r.target) && this.#holds(r.condition, values)) limited.set(r.target, r.options)
      }
    }
    return new Map([...this.parameters.values()].filter((p) => p.control && !excluded.has(p.name)).map((p) => [p.name, limited.get(p.name) ?? p.options]))
  }
  /** "GAIN>=2 AND ENABLED=1", from left to right */
  #holds(condition: string, values: CameraValues): boolean {
    if (condition.trim() === '') return true
    const parts = condition.trim().split(/\s+(AND|OR)\s+/i)
    let result = false
    for (let i = 0; i < parts.length; i += 2) {
      const m = /^\s*([A-Za-z0-9_]+)\s*(!=|==|>=|<=|=|>|<)\s*(\S+)\s*$/.exec(parts[i]!)
      const value = m && values.get(m[1]!)
      const p = m && this.parameters.get(m[1]!)
      if (!m || value === undefined || value === null || !p || value instanceof Uint8Array) return false
      let other: number | bigint
      try {
        other = p.convert(m[3]!) as number | bigint
      } catch {
        return false
      }
      const test = { '=': value === other, '==': value === other, '!=': value !== other, '>': value > other, '<': value < other, '>=': value >= other, '<=': value <= other }[m[2]!]!
      result = i === 0 ? test : parts[i - 1]!.toUpperCase() === 'AND' ? result && test : result || test
    }
    return result
  }
}

function translation(root: Node, language: string): (s: string) => string {
  const locales = children(child(root, 'localization'), 'locale')
  const want = language.replace('-', '_').toLowerCase()
  const named = (l: Node) => (attribute(l, 'name') ?? '').toLowerCase()
  const locale = locales.find((l) => named(l) === want) ?? locales.find((l) => named(l).split('_')[0] === want.split('_')[0])
  const words = new Map(children(locale, 'strings').map((s) => [attribute(s, 'original') ?? '', attribute(s, 'translated') ?? '']))
  return (s) => words.get(s) ?? s
}
