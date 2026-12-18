/**
 * What ArduPilot's and PX4's documentation says of parameters. A vehicle's own file first, then SITL's and AP_Periph's and
 * at last the copy that comes with the program, each thing on its own: a parameter may have its description from one and
 * its range from another. TP ParameterMetaDataRepository.cs, ParameterMetaDataRepositoryAPMpdef.cs, ...APM.cs, ...PX4.cs.
 */
import { XMLParser } from 'fast-xml-parser'
import { parseChoices, type ParamChoices } from './choices.ts'

/** What a file says of one parameter, as text. */
export interface MetaEntry {
  humanName?: string
  description?: string
  units?: string
  range?: string
  increment?: string
  user?: string
  rebootRequired?: string
  readOnly?: string
  values?: ParamChoices
  bitmask?: ParamChoices
}
/** By the names the file has. */
export type MetaFile = ReadonlyMap<string, MetaEntry>

export interface ParamMeta {
  readonly name: string
  readonly vehicle: string
  readonly humanName: string
  readonly description: string
  readonly units: string
  readonly range: { readonly min: number; readonly max: number } | undefined
  /** The range as it is written, also where it isn't two numbers. */
  readonly rangeText: string
  readonly increment: number | undefined
  readonly values: ParamChoices | undefined
  readonly bitmask: ParamChoices | undefined
  /** "Standard", "Advanced" or "" */
  readonly user: string
  readonly rebootRequired: boolean
  readonly readOnly: boolean
}

// ---- reading them ----

const parser = (arrays: readonly string[]) =>
  new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false,
    isArray: (name) => arrays.includes(name),
    // the descriptions have more of these than the parser's limits, made for what strangers send, allow
    processEntities: { enabled: true, maxTotalExpansions: 1_000_000, maxExpandedLength: 50_000_000 },
  })
type Xml = Record<string, unknown>
const text = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : typeof v === 'object' && v !== null ? text((v as Xml)['#text']) : undefined
const list = (v: unknown): Xml[] => (Array.isArray(v) ? v : v === undefined || v === '' ? [] : [v]) as Xml[]
const at = (v: unknown, name: string): unknown => (typeof v === 'object' && v !== null ? (v as Xml)[name] : undefined)

/** An apm.pdef.xml of autotest.ardupilot.org: by name, with the vehicle's in front of its own, "ArduCopter:ACRO_YAW_P". */
export function parsePdef(xml: string): MetaFile {
  const root = parser(['param', 'parameters', 'field', 'value', 'bit']).parse(xml) as Xml
  const entries = new Map<string, MetaEntry>()
  for (const part of Object.values(at(root, 'paramfile') ?? {}))
    for (const parameters of list(at(part, 'parameters')))
      for (const param of list(at(parameters, 'param'))) {
        const name = text(param['@name'])
        // the first has it
        if (!name || entries.has(name)) continue
        const fields = new Map(list(param['field']).map((f) => [text(f['@name']), text(f) ?? '']))
        const codes = (v: unknown, areBits: boolean): ParamChoices | undefined => {
          const all = list(v).map((c) => ({ value: Number(text(c['@code'])), name: (text(c) ?? '').trim() })).filter((c) => !Number.isNaN(c.value))
          return all.length > 0 ? { all, areBits } : undefined
        }
        const entry: MetaEntry = {}
        const set = <K extends keyof MetaEntry>(key: K, value: MetaEntry[K]) => {
          if (value !== undefined) entry[key] = value
        }
        set('humanName', text(param['@humanName']))
        set('description', text(param['@documentation']))
        set('user', text(param['@user']))
        set('units', fields.get('Units'))
        set('range', fields.get('Range'))
        set('increment', fields.get('Increment'))
        set('rebootRequired', fields.get('RebootRequired'))
        set('readOnly', fields.get('ReadOnly'))
        set('values', codes(at(param['values'], 'value'), false))
        set('bitmask', codes(at(param['bitmask'], 'bit'), true) ?? parseChoices(fields.get('Bitmask'), true))
        entries.set(name, entry)
      }
  return entries
}

/** ParameterMetaDataBackup.xml: by vehicle, TP's firmware names. */
/** A pdef file's parameters by their own names, without its "Vehicle:" before them, as a backup file has them. */
export const unprefixed = (file: MetaFile, vehicle: string): MetaFile =>
  new Map([...file].map(([name, entry]) => [name.startsWith(`${vehicle}:`) ? name.slice(vehicle.length + 1) : name, entry]))

export function parseMetaDataBackup(xml: string): ReadonlyMap<string, MetaFile> {
  const root = parser([]).parse(xml) as Xml
  const files = new Map<string, MetaFile>()
  for (const [vehicle, params] of Object.entries(at(root, 'Params') ?? {})) {
    // "SERIAL2_PROTOCOL has the values of SERIAL1_PROTOCOL", which TP passes over
    const own = (p: unknown, what: string) => text(at(p, what)) ?? text(at(at(params, text(at(p, `Copy${what}From`)) ?? ''), what))
    files.set(vehicle, new Map(Object.entries(params as Xml).map(([name, p]) => {
      const entry: MetaEntry = {}
      for (const [key, from] of [['humanName', 'DisplayName'], ['description', 'Description'], ['units', 'Units'], ['range', 'Range'], ['increment', 'Increment'],
        ['user', 'User'], ['rebootRequired', 'RebootRequired'], ['readOnly', 'ReadOnly']] as const) {
        const v = text(at(p, from))
        if (v !== undefined) entry[key] = v
      }
      const values = parseChoices(own(p, 'Values'), false)
      const bitmask = parseChoices(own(p, 'Bitmask'), true)
      if (values) entry.values = values
      if (bitmask) entry.bitmask = bitmask
      return [name, entry] as const
    })))
  }
  return files
}

/** PX4's ParameterFactMetaData.xml: names in lower case, as they are looked up. */
export function parsePx4(xml: string): MetaFile {
  const root = parser(['group', 'parameter', 'value']).parse(xml) as Xml
  const entries = new Map<string, MetaEntry>()
  for (const group of list(at(at(root, 'parameters'), 'group')))
    for (const p of list(group['parameter'])) {
      const name = text(p['@name'])?.toLowerCase()
      if (!name || entries.has(name)) continue
      const entry: MetaEntry = { range: `${text(p['min']) ?? ''} ${text(p['max']) ?? ''}` }
      for (const [key, from] of [['humanName', 'short_desc'], ['description', 'long_desc'], ['units', 'unit'], ['increment', 'increment']] as const) {
        const v = text(p[from])
        if (v !== undefined) entry[key] = v
      }
      const values = list(at(p['values'], 'value')).map((v) => ({ value: Number(text(v['@code'])), name: (text(v) ?? '').trim() })).filter((v) => !Number.isNaN(v.value))
      if (values.length > 0) entry.values = { all: values, areBits: false }
      entries.set(name, entry)
    }
  return entries
}

// ---- handing them over, read already ----

/** Files as plain JSON, with what several of them say alike there once: ArduPilot's vehicles share most of their parameters. */
export interface MetaPack {
  entries: MetaEntry[]
  /** by file, then by name: which of the entries */
  files: Record<string, Record<string, number>>
}
export function packMetadata(files: Iterable<readonly [name: string, file: MetaFile]>): MetaPack {
  const pack: MetaPack = { entries: [], files: {} }
  const known = new Map<string, number>()
  for (const [name, file] of files) {
    const refs: Record<string, number> = (pack.files[name] = {})
    for (const [param, entry] of file) {
      const id = JSON.stringify(entry)
      let at = known.get(id)
      if (at === undefined) {
        known.set(id, (at = pack.entries.length))
        pack.entries.push(entry)
      }
      refs[param] = at
    }
  }
  return pack
}
export const unpackMetadata = ({ entries, files }: MetaPack): Map<string, MetaFile> =>
  new Map(Object.entries(files).map(([name, refs]) => [name, new Map(Object.entries(refs).map(([param, at]) => [param, entries[at]!]))]))

// ---- looking one up ----

/** The name of a firmware's file on autotest.ardupilot.org, for the names TP has otherwise. */
export const pdefVehicle = (firmware: string): string =>
  ({ ArduCopter2: 'ArduCopter', ArduRover: 'Rover', ArduTracker: 'AntennaTracker' })[firmware] ?? firmware
/** The files TP has, and where each is from. */
export const PDEF_VEHICLES = ['SITL', 'AP_Periph', 'ArduSub', 'Rover', 'ArduCopter', 'ArduPlane', 'AntennaTracker', 'Blimp', 'Heli'] as const
export const pdefUrl = (vehicle: string): string => `https://autotest.ardupilot.org/Parameters/${vehicle}/apm.pdef.xml.gz`
/** A released version's: its file takes the place of the vehicle's. `vehicle`: one of the keys of VERSIONED. */
export const pdefUrlVersioned = (vehicle: string, version: string): string =>
  `https://autotest.ardupilot.org/Parameters/versioned/${vehicle}/stable-${version}/apm.pdef.xml`
export const VERSIONED: Readonly<Record<string, string>> = { Copter: 'ArduCopter', Plane: 'ArduPlane', Rover: 'Rover', Sub: 'ArduSub', Tracker: 'AntennaTracker' }

const isTrue = (v: string | undefined): boolean => v?.trim().toLowerCase() === 'true'
const numberOf = (v: string): number => (v.trim() === '' ? NaN : Number(v))

export class ParamMetadata {
  #pdefs = new Map<string, MetaFile>()
  #backup: ReadonlyMap<string, MetaFile> = new Map()
  #px4: MetaFile = new Map()
  #cache = new Map<string, ParamMeta | undefined>()

  /** `vehicle`: one of PDEF_VEHICLES. Each of the three takes the file's text, or the file as it was read already. */
  setPdef(vehicle: string, file: string | MetaFile): void {
    this.#pdefs.set(vehicle, typeof file === 'string' ? parsePdef(file) : file)
    this.#cache.clear()
  }
  setBackup(files: string | ReadonlyMap<string, MetaFile>): void {
    this.#backup = typeof files === 'string' ? parseMetaDataBackup(files) : files
    this.#cache.clear()
  }
  setPx4(file: string | MetaFile): void {
    this.#px4 = typeof file === 'string' ? parsePx4(file) : file
    this.#cache.clear()
  }

  /** `firmware`: TP's name of it, such as ArduCopter2 or PX4. Undefined where nothing is known of the parameter. */
  get(name: string, firmware: string): ParamMeta | undefined {
    const id = `${firmware}:${name}`
    if (!this.#cache.has(id)) this.#cache.set(id, this.#find(name, firmware))
    return this.#cache.get(id)
  }
  #find(name: string, firmware: string): ParamMeta | undefined {
    const entries = (firmware === 'PX4'
      ? [this.#px4.get(name.toLowerCase())]
      : [...[pdefVehicle(firmware), 'SITL', 'AP_Periph'].map((v) => {
          const file = this.#pdefs.get(v)
          return file?.get(`${v}:${name}`) ?? file?.get(name)
        }), this.#backup.get(firmware)?.get(name)]).filter((e) => e !== undefined)
    if (entries.length === 0) return undefined
    const first = (key: Exclude<keyof MetaEntry, 'values' | 'bitmask'>): string => entries.find((e) => e[key])?.[key] ?? ''
    const rangeText = first('range').trim()
    const [min, max, ...more] = rangeText.split(' ').map(numberOf)
    const increment = numberOf(first('increment'))
    return {
      name, vehicle: firmware, rangeText,
      humanName: first('humanName'), description: first('description'), units: first('units'), user: first('user'),
      range: min === undefined || max === undefined || Number.isNaN(min) || Number.isNaN(max) || more.length > 0 ? undefined : { min, max },
      increment: Number.isNaN(increment) ? undefined : increment,
      values: entries.find((e) => e.values)?.values,
      bitmask: entries.find((e) => e.bitmask)?.bitmask,
      rebootRequired: isTrue(first('rebootRequired')),
      readOnly: isTrue(first('readOnly')),
    }
  }
}
/** What its numbers stand for: its bits where it has any, else its options. TP ParamChoices.Of. */
export const choicesOf = (meta: ParamMeta | undefined): ParamChoices | undefined => meta?.bitmask ?? meta?.values

/**
 * How a number without choices is stepped, undefined where it has no range. The step is the documentation's, or else a
 * thousandth of the range, rounded down to a power of ten. TP ConfigRawParams.cs Params_RowEnter.
 */
export function numberStep(meta: ParamMeta | undefined): { min: number; max: number; increment: number; decimals: number } | undefined {
  if (!meta?.range) return undefined
  const { min, max } = meta.range
  const increment = meta.increment ?? 10 ** Math.floor(Math.log10((max - min) / 1000))
  if (!(increment > 0)) return { min, max, increment: 1, decimals: 0 }
  // TP rounds the logarithm instead, which leaves a step of 0.5 no decimals
  const decimalsOf = (x: number) => {
    let n = 0
    while (n < 9 && Math.abs(Number(x.toFixed(n)) - x) > 1e-10) n++
    return n
  }
  // a smallest value finer than the step needs its own
  const decimals = decimalsOf(Math.abs(min) < increment && Math.abs(min) >= 1e-9 ? min : increment)
  const round = (x: number) => Number(x.toFixed(decimals))
  return { min: round(min), max: round(max), increment: round(increment), decimals }
}
