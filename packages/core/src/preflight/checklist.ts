/** The checks before a flight: ticked by a reading, or by hand. TP Controls/PreFlight/CheckListItem.cs and CheckListControl.cs. */
import { formatDouble } from '../mission/dotnet.ts'
import { fieldInfo } from '../state/field-info.ts'
import { unitMultiplier, type DisplayUnits } from '../util/units.ts'
import { conditionTypes, child, fill, holds, number, oneOf, reading, readItems, shortNumber, text, writeItems, type ConditionType, type Element, type Fields, type Read } from '../warnings/conditions.ts'

/** the reading that is a parameter of the vehicle, named in the check's name in braces: "Battery {BATT_CAPACITY}" */
export const PARAM = 'PARAM'
export interface Check {
  /** the check's name */
  description: string
  /** what it shows, with {value}, {trigger} and {name} */
  text: string
  /** a field of CurrentState by TP's name, or PARAM */
  name: string
  /** NONE for one ticked by hand */
  condition: ConditionType
  /** in the display's units, as TP's are */
  limit: number
  /** the color's .NET name when ticked, and when not */
  trueColor: string
  falseColor: string
  /** ticked only when this holds too */
  and?: Check | undefined
}
export const newCheck = (): Check => ({ description: '', text: '', name: 'gpsstatus', condition: 'NONE', limit: 0, trueColor: 'Green', falseColor: 'Red' })

function read(f: Fields): Check {
  const and = child(f)
  return {
    description: text(f, 'Description'), text: text(f, 'Text'), name: text(f, 'Name').trim(), condition: oneOf(f, 'ConditionType', conditionTypes), limit: number(f, 'TriggerValue', 0),
    trueColor: text(f, 'TrueColor').trim(), falseColor: text(f, 'FalseColor').trim(), ...(and && { and: read(and) }),
  }
}
/** TP's checklist.xml. Throws for a file that isn't one. */
export const parseChecklist = (xml: string): Check[] => readItems(xml, 'CheckListItem').map(read)
const elements = (c: Check): Element[] => [
  ...(c.and ? [['Child', elements(c.and)] as const] : []),
  ['TrueColor', c.trueColor], ['FalseColor', c.falseColor], ['Description', c.description], ['Text', c.text], ['TriggerValue', c.limit], ['Name', c.name], ['ConditionType', c.condition],
]
export const formatChecklist = (list: readonly Check[]): string => writeItems('CheckListItem', list.map(elements))

export interface Values {
  read: Read
  /** a parameter of the vehicle, if it has it */
  param(name: string): number | undefined
  units: DisplayUnits
}
/** Undefined for text, and for what the vehicle doesn't have. `named`: the check itself, for a further condition, which has no name. */
function valueOf(c: Check, v: Values, named = c): number | undefined {
  if (c.name !== PARAM) return reading(v.read, c.name, v.units)
  const name = /\{(.+)\}/.exec(c.description || named.description)?.[1]
  return name === undefined ? undefined : v.param(name)
}
/** Whether the readings tick it. One ticked by hand never is by them. TP checkCond. */
export function isTicked(c: Check, v: Values): boolean {
  for (let at: Check | undefined = c; at; at = at.and) {
    const value = valueOf(at, v, c)
    if (value === undefined || !holds(value, at.condition, at.limit)) return false
  }
  return true
}
/** What it shows. TP DisplayText. */
export function checkText(c: Check, v: Values): string {
  const raw = c.name === PARAM ? valueOf(c, v) : Object.hasOwn(fieldInfo, c.name) ? v.read(c.name) : undefined
  if (raw === undefined || raw === null) return ''
  const info = fieldInfo[c.name]
  const value = typeof raw === 'number' ? (info?.type === 'int' ? formatDouble(raw * unitMultiplier(v.units, info.unit)) : shortNumber(raw * unitMultiplier(v.units, info?.unit ?? '')))
    : typeof raw === 'boolean' ? (raw ? 'True' : 'False') : typeof raw === 'string' ? raw : ''
  return fill(c.text, { trigger: shortNumber(c.limit), value, ...(c.name !== PARAM && { name: c.name }) })
}

const given = (description: string, text: string, name: string, condition: ConditionType, limit: number, colored = true): Check =>
  ({ description, text, name, condition, limit, trueColor: colored ? 'Green' : 'White', falseColor: colored ? 'Red' : 'White' })
const byHand = (description: string) => given(description, '', 'roll', 'NONE', 0, false)
/** TP's checklistDefault.xml, for who has no list of their own. */
export const defaultChecklist: readonly Check[] = [
  given('Verify GPS', '{value} >= 3', 'gpsstatus', 'GTEQ', 3), given('GPS Sat Count', '{value} Sats', 'satcount', 'GTEQ', 5),
  given('Telemetry Signal', '{value}%', 'linkqualitygcs', 'GT', 95), given('Battery Level', '{value} V', 'battery_voltage', 'GT', 22),
  given('Mode', '{value}', 'mode', 'NONE', 0, false), given('Check Altitude', '{value} < {trigger}', 'alt', 'LT', 5, false),
  byHand('Tail and wings secured?'), byHand('All servos respond to input?'), byHand('All servos respond to pitch and roll?'),
  byHand('Center of gravity at indicated point?'), byHand('Servo linkages are secure?'), byHand('Camera is on and ready to fly?'),
]
