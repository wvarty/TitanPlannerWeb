/** .param and .parm files, and how their values are sorted against a vehicle's. TP ParamFile.cs, ParamFileLoad.cs, paramcompare.cs. */
import { MAV_PARAM_TYPE } from '../mavlink/generated/enums.ts'
import { FormatError, formatDouble, formatFloat, splitLines, tryParseDouble } from '../mission/dotnet.ts'
import { compareNames, compareOrdinal } from './names.ts'
import { roundFloat, type Param } from './param.ts'

/** Values a vehicle keeps for itself (counts, versions, ground readings), never taken from a file. */
const NOT_LOADED: ReadonlySet<string> = new Set([
  'SYSID_SW_MREV', 'WP_TOTAL', 'CMD_TOTAL', 'FENCE_TOTAL', 'SYS_NUM_RESETS', 'ARSPD_OFFSET', 'GND_ABS_PRESS', 'GND_TEMP',
  'BARO1_GND_PRESS', 'BARO2_GND_PRESS', 'BARO3_GND_PRESS', 'BARO_GND_TEMP', 'CMD_INDEX', 'LOG_LASTFILE', 'FORMAT_VERSION',
])

/** @throws FormatError where a value isn't a number */
export function readParamFile(text: string): Map<string, number> {
  const params = new Map<string, number>()
  for (const line of splitLines(text)) {
    if (line.startsWith('#')) continue
    const [name, number] = line.split(/[ ,\t]/).filter(Boolean)
    if (name === undefined || number === undefined) continue
    const value = tryParseDouble(number)
    if (value === undefined) throw new FormatError(`Invalid number on param ${name} : ${number}`)
    if (!NOT_LOADED.has(name)) params.set(name, value)
  }
  return params
}
/** "NAME,value" a line, by name. */
export const writeParamFile = (params: Iterable<readonly [name: string, value: number]>): string =>
  [...params].sort((a, b) => compareNames(a[0], b[0])).map(([name, value]) => `${name},${formatDouble(value)}\r\n`).join('')

/** A parameter's value as the table shows it. TP MAVLinkParam.ToString. */
export const formatParam = (value: number, type: number = MAV_PARAM_TYPE.REAL32): string => (type === MAV_PARAM_TYPE.REAL32 ? formatFloat(value) : formatDouble(value))
/**
 * Whether a vehicle has a value already: a float only holds seven digits or so, so a file's 0.123456789 is its 0.1234568.
 * TP compares the texts, and reports that one as a change forever.
 */
export function sameParamValue(a: number, b: number, type: number = MAV_PARAM_TYPE.REAL32): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true
  return type === MAV_PARAM_TYPE.REAL32 && (Math.fround(a) === Math.fround(b) || roundFloat(Math.fround(a)) === roundFloat(Math.fround(b)))
}

// ---- compare ----

export interface ParamDifference {
  name: string
  value: number
  newValue: number
}
/** The parameters both have that differ, by name: what the Compare window lists, all ticked. */
export function compareParams(current: Iterable<Pick<Param, 'name' | 'value' | 'type'>>, other: ReadonlyMap<string, number>): ParamDifference[] {
  const out: ParamDifference[] = []
  for (const p of current) {
    const newValue = other.get(p.name)
    if (p.name && newValue !== undefined && !sameParamValue(p.value, newValue, p.type)) out.push({ name: p.name, value: p.value, newValue })
  }
  return out.sort((a, b) => compareNames(a.name, b.name))
}

// ---- loading a file over a vehicle's ----

// calibration, which belongs to the vehicle a file was saved from and doesn't carry over to another: its sensors'
// calibration and the IDs of the sensors it was made for (accelerometers and gyros with their temperature calibration,
// the level trim, compasses, barometers, airspeed)
const OWN = new RegExp('^('
  + 'INS\\d*_(ACC\\d*(OFFS|SCAL)_[XYZ]|GYR\\d*OFFS_[XYZ]|(ACC|GYR)\\d*_(ID|CALTEMP)|TCAL\\d+_.+)'
  + '|AHRS_TRIM_[XYZ]'
  + '|COMPASS_((OFS|DIA|ODI|MOT)\\d*_[XYZ]|SCALE\\d*|DEV_ID\\d*|PRIO\\d+_ID)'
  + '|BARO\\d*_(DEVID|GND_PRESS)'
  + '|ARSPD\\d*_OFFSET'
  + ')$')
/** Whether it is calibration, or a sensor's ID, which a file from another vehicle shouldn't overwrite. */
export const isCalibration = (name: string): boolean => OWN.test(name)

type Value = [name: string, value: number]
export interface SortedFile {
  /** Values that differ from the vehicle's and can go straight in the table. */
  load: Value[]
  /** On parameters marked read-only: not loaded. */
  readOnly: Value[]
  outOfRange: { name: string; value: number; min: number; max: number }[]
  /** Parameters the vehicle doesn't list. */
  missing: Value[]
  /** Calibration that differs from the vehicle's, listed or not. */
  own: Value[]
  /** The ones of `own` the vehicle doesn't list. */
  ownMissing: ReadonlySet<string>
  /** The vehicle's values of those reported. */
  vehicle: ReadonlyMap<string, string>
  unchanged: number
}
export interface SortFileOptions {
  current: (name: string) => Pick<Param, 'value' | 'type'> | undefined
  isReadOnly: (name: string) => boolean
  range: (name: string) => { min: number; max: number } | undefined
}
/** TP ParamFileLoad.Sort */
export function sortParamFile(file: ReadonlyMap<string, number>, { current, isReadOnly, range }: SortFileOptions): SortedFile {
  const ownMissing = new Set<string>()
  const vehicle = new Map<string, string>()
  const out: SortedFile = { load: [], readOnly: [], outOfRange: [], missing: [], own: [], ownMissing, vehicle, unchanged: 0 }
  for (const [name, value] of [...file].sort((a, b) => compareOrdinal(a[0], b[0]))) {
    if (NOT_LOADED.has(name)) continue
    const own = isCalibration(name)
    const now = current(name)
    if (!now) {
      if (own) ownMissing.add(name)
      ;(own ? out.own : out.missing).push([name, value])
      continue
    }
    if (sameParamValue(now.value, value, now.type)) {
      out.unchanged++
      continue
    }
    const limits = range(name)
    const outside = limits && (value < limits.min || value > limits.max)
    if (isReadOnly(name)) out.readOnly.push([name, value])
    else if (own) out.own.push([name, value])
    else if (outside) out.outOfRange.push({ name, value, ...limits })
    else {
      out.load.push([name, value])
      continue
    }
    vehicle.set(name, formatParam(now.value, now.type))
  }
  return out
}
/** Whether there is anything to decide: calibration, out-of-range or missing values. */
export const hasIssues = (s: SortedFile): boolean => s.own.length + s.outOfRange.length + s.missing.length > 0

export interface ReportSection {
  title: string
  columns: string[]
  rows: string[][]
}
/** In a vehicle's column, for one it doesn't list. */
export const NOT_LISTED = '\u2014'
/** What there is to decide, a table each. The read-only ones aren't shown: the vehicle keeps its value. */
export function reportSections(s: SortedFile): [calibration: ReportSection, outOfRange: ReportSection, missing: ReportSection] {
  const vehicle = (name: string) => s.vehicle.get(name) ?? NOT_LISTED
  return [
    { title: 'Calibration', columns: ['Parameter', 'File', 'Vehicle'], rows: s.own.map(([n, v]) => [n, formatDouble(v), vehicle(n)]) },
    {
      title: 'Out of range', columns: ['Parameter', 'File', 'Vehicle', 'Range'],
      rows: s.outOfRange.map((p) => [p.name, formatDouble(p.value), vehicle(p.name), `${formatDouble(p.min)} to ${formatDouble(p.max)}`]),
    },
    { title: 'Not on the vehicle', columns: ['Parameter', 'File'], rows: s.missing.map(([n, v]) => [n, formatDouble(v)]) },
  ]
}
