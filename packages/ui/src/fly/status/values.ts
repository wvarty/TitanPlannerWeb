import { formatDouble, formatFloat } from '@tpn/core/mission/dotnet.ts'
import { fieldInfo, itemList, nameAndUnit } from '@tpn/core/state/field-info.ts'
import { MIN_DATE } from '@tpn/core/state/fields.ts'
import { unitMultiplier, type DisplayUnits } from '@tpn/core/util/units.ts'

/** Every field, in TP's order. TP StatusControl.cs BuildItemList. */
export const names: readonly string[] = itemList(true)

/** The fields whose names contain the text, or whose descriptions do ("heading" finds yaw). TP looks at the names. */
export function search(text: string, units: DisplayUnits): readonly string[] {
  const t = text.trim().toLowerCase()
  return t ? names.filter((n) => n.toLowerCase().includes(t) || nameAndUnit(n, units).toLowerCase().includes(t)) : names
}

// TP has these as 64-bit numbers for their last digits; most others are 32-bit, and 7 digits are what there is to show
const isPlace = (name: string) => /(^|_)(lat|lng)\d?$/.test(name)
const two = (n: number) => String(n).padStart(2, '0')
function date(ms: number): string {
  if (ms === MIN_DATE) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

/** A field as text, in the display's units. As .NET's ToString, but for places and dates, which read better written out. */
export function valueText(name: string, value: unknown, units: DisplayUnits): string {
  if (value === undefined || value === null) return ''
  const info = fieldInfo[name]
  if (typeof value === 'number') {
    if (info?.type === 'date') return date(value)
    const x = value * unitMultiplier(units, info?.unit ?? '')
    return isPlace(name) || info?.type === 'int' ? formatDouble(x) : formatFloat(x)
  }
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value !== 'object') return String(value)
  const o = value as Record<string, unknown>
  if ('lat' in o) return [o['lat'], o['lng'], Number(o['alt'] ?? 0) * units.alt.multiplier].map((n) => formatDouble(Number(n))).join(', ')
  if ('major' in o) return [o['major'], o['minor'], o['build'], o['revision']].filter((n) => Number(n) >= 0).join('.')
  // the sensors: the names of those that are on
  return Object.entries(o).filter(([, v]) => v === true).map(([k]) => k).join(', ')
}
/** Whether it is words, which may be too long for its column. */
export const isLong = (name: string): boolean => ['string', 'object', 'date'].includes(fieldInfo[name]?.type ?? '')
