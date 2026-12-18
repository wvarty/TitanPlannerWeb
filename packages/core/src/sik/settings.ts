/** What a radio says of its settings, and what each can be. TP SikRadio/RFD900.cs TSession.GetSettings; Radio/Sikradio.cs. */
import { bandOf, SikBoard } from './boards.ts'

export interface Choice { value: number; name?: string | undefined }
export interface Setting {
  /** the radio's number for it: "S3" */
  id: string
  /** "NETID", "RATE/FREQBAND" */
  name: string
  value: number
  /** What it can be, in order, the value it has included; a long run of numbers is only its ends. Undefined: the radio doesn't say and it isn't known, so it can't be changed. */
  choices?: Choice[] | { min: number; max: number } | undefined
  /** its value isn't one the radio should have */
  odd?: boolean | undefined
}

/** As parsed from one line of ATI5?: S2:AIR_SPEED(L)[4..1000]=125{4,64,125,250,500,} */
interface Parsed { id: string; name: string; value: number; min?: number; max?: number; options?: string[] }

/** A line of ATI5 or ATI5?, or of a radio in a network of several, which starts with its number: "[1] S3:NETID=25". */
export function parseLine(line: string): Parsed | undefined {
  const m = /^(?:[^A-Za-z]*)([A-Za-z]\d+):\s*([^(=]+?)\s*(?:\([^)]*\)\[(\d+)\.\.(\d+)\])?=(\d+)\s*(?:\{([^}]*)\}.*)?$/.exec(line.replace(/[\0\r\n]/g, ''))
  const name = m?.[2]
  if (!m || !name || name === 'RESERVED') return undefined
  return {
    id: m[1]!, name, value: Number(m[5]), ...(m[3] !== undefined ? { min: Number(m[3]), max: Number(m[4]) } : {}),
    ...(m[6] !== undefined ? { options: m[6].split(',').filter((o) => o !== '') } : {}),
  }
}
export function parseSettings(text: string): Map<string, Parsed> {
  const found = new Map<string, Parsed>()
  for (const line of text.split(/[\r\n]+/)) {
    const s = parseLine(line)
    if (s) found.set(s.name, s)
  }
  return found
}

/** Some RFD firmware (3.07) cuts its list short: what it leaves out is known. TP TSession's constructor. */
const missed = parseSettings([
  'S21:GPO1_3STATLED(N)[0..1]=0{Off,On,}', 'S22:GPO1_0TXEN485(N)[0..1]=0{Off,On,}', 'S20:ANT_MODE(N)[0..3]=0{Ant1&2,Ant1,Ant2,Ant1=TX;2=RX,}',
  'S23:RATE/FREQBAND(N)[0..3]=0{LoAus,HiAus,StdNZ,LoUSA,HiUSA,StdEU,LbtEU,StdPRC,StdINS,HiLbtJAP,HiStdJAP,LoLbtJAP,LoStdJAP,}',
].join('\n'))

/** From `start` by `step` to `end`, which is always in. TP Sikradio.Range and TSimpleRange.GetOptions. */
export function range(start: number, step: number, end: number): number[] {
  const list: number[] = []
  for (let n = start; n < end; n += step) list.push(n)
  return [...list, Math.max(start, end)]
}
const steps: Record<string, number> = { MIN_FREQ: 500, MAX_FREQ: 500, MAX_WINDOW: 20 }

/** "StdEU" and "LbtEU" are for one country, "EU": the capitals at its end. TP SplitOptionName. */
const country = (option: string): string => /(?:[A-Z][a-z]+|[A-Z]+)$/.exec(option)?.[0] ?? option

/** What the radio calls each value. TP CreateOptions and GetScaleFactor. */
export function namedChoices(name: string, value: number, values: readonly number[], options: readonly string[]): Choice[] | undefined {
  if (options.length === 0) return undefined
  if (options.every((o) => /^\d+$/.test(o))) {
    const n = options.map(Number)
    // some list 57600 and mean 57
    const thousands = name === 'SERIAL_SPEED' ? n.every((x) => x >= 1000) : value !== 0 && !n.includes(value) && n.some((x) => Math.trunc(x / 1000) === value)
    return n.map((x, i) => ({ value: thousands ? Math.trunc(x / 1000) : x, name: options[i]! }))
  }
  if (options.length === 2) return [{ value: values[0]!, name: options[0]! }, { value: values.at(-1)!, name: options[1]! }]
  if (options.length === values.length) return values.map((v, i) => ({ value: v, name: options[i]! }))
  if (options.length < values.length) return undefined
  // a band has as many names as there are countries with it: the first of each country's is for 0
  const names: string[][] = values.map(() => [])
  let last: string | undefined
  let index = 0
  let full = false
  for (const o of options) {
    const c = country(o)
    index = c === last ? index + 1 : 0
    last = c
    if (index >= values.length - 1) full = true
    names[index]?.push(o)
  }
  return full ? values.map((v, i) => ({ value: v, name: names[i]!.join('/') })) : undefined
}

export interface RadioKind {
  board: number
  /** its band's code, as ATI3 gives it */
  frequency: number
  version: string
  /** it is one of several, not of two */
  multipoint: boolean
}
const onOff = [0, 1]
/** What a setting can be when the radio doesn't say. TP Sikradio.cs BUT_getcurrent_Click and Models.cs SetModel. */
export function usualValues(name: string, k: RadioKind): readonly number[] | { min: number; max: number } | undefined {
  const x = k.board === SikBoard.RFD900X
  const band = bandOf(k.frequency)
  const async = k.version.includes('ASYNC')
  switch (name) {
    case 'SERIAL_SPEED': return x ? [1, 2, 4, 9, 19, 38, 57, 115, 230, 460] : [1, 2, 4, 9, 19, 38, 57, 111, 115]
    case 'AIR_SPEED': return x ? [4, 64, 125, 250, 500] : [2, 4, 8, 16, 19, 24, 32, 48, 64, 96, 128, 192, 250]
    case 'NETID': return { min: 0, max: !x ? 499 : async ? 255 : 65535 }
    case 'MIN_FREQ':
    case 'MAX_FREQ': {
      const high = name === 'MAX_FREQ' ? 1000 : 0
      if (band === 915 || (x && band === undefined)) return range(902000 + high, 1000, 927000 + high)
      if (band === 433) return { min: 414000, max: 460000 }
      if (band === 868) return range(849000, 1000, 889000)
      return [433050, 434040, 434790, 435000, 902000, 907500, 915000, 921000, 928000]
    }
    case 'NUM_CHANNELS': return x ? range(1, 1, 50) : [...range(5, 1, 20), 30, 40, 50]
    case 'MAX_WINDOW': return x ? range(20, 1, 400) : range(33, 1, 131)
    case 'DUTY_CYCLE': return range(10, 10, 100)
    case 'TXPOWER': return range(0, 1, x || k.board === SikBoard.RFD900 || k.board === SikBoard.RFD900A || k.board === SikBoard.RFD900P ? 30 : 20)
    case 'LBT_RSSI': return x ? range(0, 25, 220) : onOff
    case 'MAVLINK': return k.multipoint ? onOff : [0, 1, 2]
    case 'ECC': case 'OPPRESEND': case 'RTSCTS': case 'ENCRYPTION_LEVEL': case 'GPI1_1R_CIN': case 'GPO1_1R_COUT':
    case 'GPO1_3SBUSIN': case 'GPO1_3SBUSOUT': case 'GPO1_1SBUSIN': case 'GPO1_1SBUSOUT': return onOff
    default:
  }
  if (async) {
    if (name === 'NODEID') return { min: 1, max: 32767 }
    if (name === 'DESTID') return { min: 1, max: 65535 }
    if (name === 'TX_ENCAP_METHOD' || name === 'RX_ENCAP_METHOD') return [0, 1, 2]
  } else if (k.multipoint || k.version.includes('MP on')) {
    if (name === 'NODEID') return range(0, 1, 29)
    if (name === 'NODEDESTINATION') return [...range(0, 1, 29), 65535]
    if (name === 'SYNCANY' || name === 'MASTERBACKUP' || name === 'NETCOUNT') return onOff
    if (name === 'NODECOUNT') return x ? onOff : range(2, 1, 30)
    if (name === 'SERBREAKMS10') return range(2, 1, 30)
  }
  return undefined
}

/** As many as this that follow on each other are typed as a number, not picked. TP Sikradio.Layout.cs NumberOf. */
const LONG = 400
function choicesOf(p: Parsed, value: number, kind: RadioKind, destinations: readonly number[] | undefined): Pick<Setting, 'choices' | 'odd'> {
  let values: readonly number[] | undefined = destinations
  let named: Choice[] | undefined
  if (p.min !== undefined && p.max !== undefined) {
    const step = steps[p.name] ?? 1
    if (!destinations && step === 1 && p.max - p.min >= LONG && !p.options) return { choices: { min: p.min, max: p.max }, odd: value < p.min || value > p.max }
    values ??= range(p.min, step, p.max)
    if (p.options) named = namedChoices(p.name, value, withValue(values, value), p.options)
  }
  if (!named && !values) {
    if (p.name === 'SERIAL_SPEED') named = speeds(kind.board === SikBoard.RFD900X ? 460_800 : 115_200)
    else {
      const usual = usualValues(p.name, kind)
      if (usual && 'min' in usual) return { choices: usual, odd: value < usual.min || value > usual.max }
      values = usual
    }
  }
  if (!named && !values) return {}
  const list = named ?? values!.map((v) => ({ value: v }))
  if (list.some((c) => c.value === value)) return { choices: list }
  // one that isn't listed is added, or a save would give the radio the one that shows in its place
  const all: Choice[] = [...list, { value }]
  return { choices: all.every((c) => c.name === undefined || /^\d+$/.test(c.name)) ? all.sort((a, b) => a.value - b.value) : all, odd: true }
}
/** Into its place in the list. TP TRange.GetOptionsIncludingValue. */
const withValue = (values: readonly number[], v: number): number[] => (values.includes(v) ? [...values] : [...values, v].sort((a, b) => a - b))
const speeds = (max: number): Choice[] =>
  [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800].filter((b) => b <= max).map((b) => ({ value: Math.trunc(b / 1000), name: String(b) }))

/**
 * The settings of a radio from its answers to ATI5 and ATI5? (or ATI10:n). A radio that doesn't say what its settings can be
 * is given what `like`, one with the same firmware, said.
 */
export function readSettings(values: string, ranges: string, kind: RadioKind, like?: ReadonlyMap<string, Parsed>): { settings: Setting[]; parsed: Map<string, Parsed>; guessed: boolean } {
  const now = parseSettings(values)
  const parsed = parseSettings(ranges)
  const guessed = parsed.size === 0
  for (const [name, v] of now) {
    const known = parsed.get(name) ?? (guessed ? like?.get(name) : undefined) ?? missed.get(name)
    parsed.set(name, known ? { ...known, value: v.value } : v)
  }
  // a radio in a network sends to any of the others, or, by the last number there is, to all
  const own = parsed.get('NODEID')
  const to = parsed.get('NODEDESTINATION')
  const destinations = own?.max !== undefined && to?.max !== undefined && to.max > own.max ? [...range(own.min!, 1, own.max), to.max] : undefined
  const settings = [...parsed.values()].map((p) => ({ id: p.id, name: p.name, value: p.value, ...choicesOf(p, p.value, kind, p.name === 'NODEDESTINATION' ? destinations : undefined) }))
  return { settings, parsed, guessed }
}

/** The encryption key's length in hex digits at a level: "128b" has 32. TP GetEncryptionMaxKeyLength. */
export function keyDigits(level: Setting | undefined, value = level?.value ?? 0): number {
  if (!level || value === 0) return 0
  const name = Array.isArray(level.choices) ? level.choices.find((c) => c.value === value)?.name : undefined
  const bits = /^(\d+)b/.exec(name ?? '')?.[1]
  return bits === undefined ? 32 : Number(bits) / 4
}

export interface Change { id: string; name: string; value: number }
export interface RadioChanges { changes: Change[]; /** to be written; undefined leaves the radio's */ key?: string | undefined }
/** What to write to give a radio these values, and why it can't be. `key`: null for a radio that can't encrypt. TP GetUpdatedSettingsFromGroupBox, CheckValid and BUT_savesettings_Click. */
export function plan(settings: readonly Setting[], values: Readonly<Record<string, number>>, key: string | null): { write: RadioChanges; errors: string[] } {
  const of = (name: string) => values[name] ?? settings.find((s) => s.name === name)?.value
  const errors: string[] = []
  const [min, max] = [of('MIN_FREQ'), of('MAX_FREQ')]
  if (min !== undefined && max !== undefined && min > max) errors.push("MIN_FREQ can't be more than MAX_FREQ")
  const write: RadioChanges = {
    changes: settings.filter((s) => s.name !== 'FORMAT' && s.choices && of(s.name) !== s.value).map((s) => ({ id: s.id, name: s.name, value: of(s.name)! })),
  }
  if (key !== null) {
    const level = settings.find((s) => s.name === 'ENCRYPTION_LEVEL')
    const digits = keyDigits(level, of('ENCRYPTION_LEVEL'))
    const typed = key.trim()
    if (digits > 0) {
      if (!/^[0-9a-f]+$/i.test(typed) || typed.length > digits) errors.push(`The encryption key has to be up to ${digits} hex digits: 0 to 9 and A to F`)
      else write.key = typed.padEnd(digits, '0')
    }
  }
  return { write, errors }
}

/** What has to be the same on both radios. TP BUT_Syncoptions_Click. */
export const SYNCED = ['AIR_SPEED', 'NETID', 'ECC', 'MAVLINK', 'MIN_FREQ', 'MAX_FREQ', 'NUM_CHANNELS', 'MAX_WINDOW', 'ENCRYPTION_LEVEL'] as const

// ---- settings in a file

/** TP TSettings.SaveToFile: one "NAME = value" a line, in alphabetical order. */
export const formatSettingsFile = (values: Readonly<Record<string, number | string>>): string =>
  Object.keys(values).sort().map((n) => `${n} = ${values[n]}\r\n`).join('')
/** Those the radio has too. TP TSettings.LoadFromFile. */
export function parseSettingsFile(text: string, known: (name: string) => boolean): Map<string, string> {
  const found = new Map<string, string>()
  for (const line of text.split(/\r\n|\n|\r/)) {
    const parts = line.split(/[;#]/)[0]!.split('=')
    const name = parts[0]!.trim()
    if (parts.length === 2 && known(name)) found.set(name, parts[1]!.trim())
  }
  return found
}

/** RFD SiK firmware only: what comes between "RFD" and "on" in its version. TP ATIResponseToFWVersion. */
export const firmwareVersion = (ati: string): string | undefined => /RFD(.*?)on/.exec(ati)?.[1]?.trim()
