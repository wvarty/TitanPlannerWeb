/** A reading past a limit, as TP's warnings and preflight checks have it. ExtLibs/Utilities/Warnings/CustomWarning.cs, Controls/PreFlight/CheckListItem.cs. */
import { XMLParser } from 'fast-xml-parser'
import { formatDouble, formatFixed, tryParseDouble } from '../mission/dotnet.ts'
import { fieldInfo, itemList } from '../state/field-info.ts'
import { unitMultiplier, type DisplayUnits } from '../util/units.ts'

/** TP's names, as its files have them. NONE never holds. */
export const conditionTypes = ['NONE', 'LT', 'LTEQ', 'EQ', 'GT', 'GTEQ', 'NEQ'] as const
export type ConditionType = (typeof conditionTypes)[number]
/** In the editors' order. TP ReadingCells.cs. */
export const comparisons: readonly { type: Exclude<ConditionType, 'NONE'>; text: string }[] = [
  { type: 'LT', text: 'is below' }, { type: 'LTEQ', text: 'is at most' }, { type: 'EQ', text: 'is' },
  { type: 'GTEQ', text: 'is at least' }, { type: 'GT', text: 'is above' }, { type: 'NEQ', text: 'is not' },
]
export function holds(value: number, type: ConditionType, limit: number): boolean {
  switch (type) {
    case 'LT': return value < limit
    case 'LTEQ': return value <= limit
    case 'EQ': return value === limit
    case 'GT': return value > limit
    case 'GTEQ': return value >= limit
    case 'NEQ': return value !== limit
    default: return false
  }
}

/** The vehicle's value by its TP name: SI, or undefined when there is none. */
export type Read = (name: string) => unknown
const known = (name: string) => (Object.hasOwn(fieldInfo, name) ? fieldInfo[name] : undefined)
export const isFlag = (name: string): boolean => known(name)?.type === 'bool'
const isNumeric = (name: string) => ['float', 'int', 'bool'].includes(known(name)?.type ?? '')
/** What a warning or a check can look at, in the Status tab's order: numbers, and yes or no as 1 and 0. */
export const readingNames: readonly string[] = itemList(true).filter(isNumeric)

/**
 * The value as TP has it in its state: a number in the display's units, yes as 1 and no as 0. A float is compared as the
 * 32 bits it has there, so that 22.2 V is 22.2 V. Undefined for text, a time, a name that is not one, and before there is a value.
 */
export function reading(read: Read, name: string, units: DisplayUnits): number | undefined {
  const info = known(name)
  if (!info || !isNumeric(name)) return undefined
  const value = read(name)
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value !== 'number' || Number.isNaN(value)) return undefined
  return clean(value * unitMultiplier(units, info.unit))
}
/** TP compares a float widened to a double with the limit, so "is 22.2" was never true of 22.2 V. Seven digits are what a float has. */
const clean = (x: number) => (Number.isInteger(x) || Math.abs(x) >= 1e6 ? x : Number(x.toPrecision(7)))

/** TP's "0.##" */
export const shortNumber = (x: number): string => formatFixed(x, 2, 2)
/** The text with the value of each name in braces. */
export const fill = (text: string, values: Readonly<Record<string, string>>): string => text.replace(/\{(\w+)\}/g, (all, name: string) => values[name] ?? all)

// ---- TP's files: .NET's XmlSerializer of a List<T>, an element for each property and Child nested

const parser = new XMLParser({ parseTagValue: false, trimValues: false, ignoreAttributes: false, attributeNamePrefix: '@', ignoreDeclaration: true, ignorePiTags: true, removeNSPrefix: true, isArray: (_n, path) => String(path).split('.').length === 2 })
export type Fields = Record<string, unknown>
/** The items of `<ArrayOfX><X>`; throws for any other file. */
export function readItems(xml: string, name: string): Fields[] {
  const doc = parser.parse(xml.replace(/^\uFEFF/, '')) as Fields
  const root = doc[`ArrayOf${name}`]
  if (root === undefined) throw new Error(`This is not a list of ${name}`)
  const items = typeof root === 'object' && root !== null ? (root as Fields)[name] : undefined
  return (Array.isArray(items) ? items : []).map((i) => (typeof i === 'object' && i !== null ? (i as Fields) : {}))
}
export function text(f: Fields, name: string, otherwise = ''): string {
  const v = f[name]
  if (typeof v === 'string') return v
  // an element with attributes (xml:space="preserve") comes as an object
  return typeof v === 'object' && v !== null && typeof (v as Fields)['#text'] === 'string' ? ((v as Fields)['#text'] as string) : otherwise
}
export const number = (f: Fields, name: string, otherwise: number): number => tryParseDouble(text(f, name)) ?? otherwise
/** One of TP's enum's names; the first for what is not one. */
export function oneOf<T extends string>(f: Fields, name: string, of: readonly T[]): T {
  const v = text(f, name).trim()
  return of.find((t) => t === v) ?? of[0]!
}
export const child = (f: Fields): Fields | undefined => {
  const c = f['Child']
  return typeof c === 'object' && c !== null && (c as Fields)['@nil'] !== 'true' ? (c as Fields) : undefined
}

const escape = (s: string) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
export type Element = readonly [name: string, value: string | number | readonly Element[]]
const write = ([name, value]: Element, indent: string): string =>
  typeof value === 'object' ? `${indent}<${name}>\r\n${value.map((e) => write(e, `${indent}  `)).join('')}${indent}</${name}>\r\n`
    : value === '' ? `${indent}<${name} />\r\n` : `${indent}<${name}>${typeof value === 'number' ? formatDouble(value) : escape(value)}</${name}>\r\n`
export const writeItems = (name: string, items: readonly (readonly Element[])[]): string => {
  const head = '<?xml version="1.0" encoding="utf-8"?>\r\n'
  const root = `ArrayOf${name} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"`
  return items.length ? `${head}<${root}>\r\n${items.map((i) => write([name, i], '  ')).join('')}</ArrayOf${name}>` : `${head}<${root} />`
}
