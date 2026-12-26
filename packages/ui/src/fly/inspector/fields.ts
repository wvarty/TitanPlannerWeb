import { MAV_COMPONENT } from '@tgcs/core/mavlink/generated/enums.ts'
import { messageById, type FieldDef, type MessageDef } from '@tgcs/core/mavlink/payload.ts'
import { formatG } from '@tgcs/core/mission/dotnet.ts'

/** A longer array, a payload, isn't graphed; each element of a shorter one is a line. */
export const MAX_SERIES = 32
const MAX_LISTED = 16

const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const sorted = new Map<MessageDef, readonly FieldDef[]>()
/** A message's fields by name. TP Utilities/MAVLinkFields.cs, as the rest here. */
export function fieldsOf(def: MessageDef): readonly FieldDef[] {
  let list = sorted.get(def)
  if (!list) sorted.set(def, (list = [...def.fields].sort((a, b) => ordinal(a.name, b.name))))
  return list
}
export const isText = (f: FieldDef): boolean => f.type === 'char'
export const isGraphable = (f: FieldDef): boolean => !isText(f) && f.array <= MAX_SERIES

const pad = (n: number, width = 2) => String(n).padStart(width, '0')
/** "2023-11-14 22:13:20.000", in UTC or where the computer is */
export function dateText(ms: number, utc: boolean): string {
  const d = new Date(utc ? ms : ms - new Date(ms).getTimezoneOffset() * 60_000)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}`
}
function numberText(f: FieldDef, value: unknown): string {
  if (typeof value !== 'number') return String(value)
  return f.type === 'float' ? formatG(value, 7) : f.type === 'double' ? formatG(value, 10) : String(value)
}
/** The field's value as text; "" when there is none. */
export function formatField(f: FieldDef, data: Readonly<Record<string, unknown>> | undefined): string {
  const value = data?.[f.name]
  if (value === undefined || value === null) return ''
  if (isText(f)) return String(value).split('\0')[0]!
  if (f.name === 'time_unix_usec' && (typeof value === 'bigint' || typeof value === 'number') && value > 0) {
    const ms = Number(BigInt(value) / 1000n)
    // the last date there is; past it, the number
    if (ms <= Date.UTC(9999, 11, 31)) return `${dateText(ms, true)} UTC`
  }
  if (Array.isArray(value)) {
    const text = value.slice(0, MAX_LISTED).map((v) => numberText(f, v)).join(', ')
    return value.length > MAX_LISTED ? `${text}, … (${value.length})` : text
  }
  return numberText(f, value)
}
/** The numbers to graph: the value, or each element of an array. Undefined when it isn't numbers, or too many. */
export function fieldValues(f: FieldDef, data: Readonly<Record<string, unknown>>): number[] | undefined {
  if (!isGraphable(f)) return undefined
  const value = data[f.name]
  if (Array.isArray(value)) return value.length > 0 && value.length <= MAX_SERIES ? value.map(Number) : undefined
  return typeof value === 'number' || typeof value === 'bigint' ? [Number(value)] : undefined
}

const components = new Map<number, string>(Object.entries(MAV_COMPONENT).map(([name, id]) => [id, name]))
/** "AUTOPILOT1" for MAV_COMP_ID_AUTOPILOT1; "" for one MAVLink doesn't name. */
export const componentName = (compid: number): string => components.get(compid)?.replace(/^(MAV_)?COMP_ID_/, '') ?? ''

/** One field of one message from one component: what a graph follows. */
export interface FieldKey { vehicle: string; sysid: number; compid: number; msgid: number; message: string; field: string }
export const fieldKeyName = (k: FieldKey): string => `${k.message}.${k.field}`
/** "ATTITUDE.roll, System 1, Comp 1 AUTOPILOT1" */
export const fieldKeyTitle = (k: FieldKey): string => `${fieldKeyName(k)}, System ${k.sysid}, Comp ${k.compid} ${componentName(k.compid)}`.trimEnd()
export const fieldDef = (k: FieldKey): FieldDef | undefined => messageById(k.msgid)?.fields.find((f) => f.name === k.field)

export const formatRate = (hz: number): string => `${hz.toFixed(1)} Hz`
/** TP MAVLinkInspectorControl: whole bytes to 1000, then kB. */
export const formatBandwidth = (bytes: number): string => (bytes < 1000 ? `${bytes.toFixed(0)} B/s` : `${(bytes / 1000).toFixed(1)} kB/s`)

/** What a search leaves of a message: all of it when its name has the text, else the fields that do. Undefined for none. */
export function matches(name: string, fields: readonly FieldDef[], search: string): readonly FieldDef[] | undefined {
  const text = search.trim().toLowerCase()
  if (text === '' || name.toLowerCase().includes(text)) return fields
  const found = fields.filter((f) => f.name.toLowerCase().includes(text))
  return found.length ? found : undefined
}
