/** Warnings of one's own: when a reading passes a limit, say something or color the reading. TP ExtLibs/Utilities/Warnings. */
import { conditionTypes, child, fill, holds, number, oneOf, reading, readItems, shortNumber, text, writeItems, type ConditionType, type Element, type Fields, type Read } from './conditions.ts'
import type { DisplayUnits } from '../util/units.ts'

export const warningColors = ['NoColor', 'Red', 'OrangeRed', 'Maroon', 'Yellow', 'Gold', 'Goldenrod', 'LawnGreen', 'Green', 'DarkGreen'] as const
export type WarningColor = (typeof warningColors)[number]
export interface Warning {
  /** the reading: a field of CurrentState by TP's name */
  name: string
  condition: ConditionType
  /** in the display's units, as TP's are */
  limit: number
  type: 'SpeakAndText' | 'Coloring'
  color: WarningColor
  /** seconds */
  repeat: number
  /** with {warning}, {value} and {name} */
  text: string
  /** holds only when this does too */
  and?: Warning | undefined
}
export const defaultText = 'WARNING: {name} is {value}'
export const newWarning = (): Warning => ({ name: 'battery_remaining', condition: 'NONE', limit: 0, type: 'SpeakAndText', color: 'NoColor', repeat: 10, text: defaultText })

function read(f: Fields): Warning {
  const and = child(f)
  const type = oneOf(f, 'type', ['SpeakAndText', 'Coloring'])
  return {
    name: text(f, 'Name').trim(), condition: oneOf(f, 'ConditionType', conditionTypes), limit: number(f, 'Warning', 0), type, color: oneOf(f, 'color', warningColors),
    repeat: Math.max(0, Math.trunc(number(f, 'RepeatTime', 10))), text: text(f, 'Text', 'Text' in f ? '' : defaultText), ...(and && { and: read(and) }),
  }
}
/** TP's warnings.xml. Throws for a file that isn't one. */
export const parseWarnings = (xml: string): Warning[] => readItems(xml, 'CustomWarning').map(read)
const elements = (w: Warning): Element[] => [
  ...(w.and ? [['Child', elements(w.and)] as const] : []),
  ['Name', w.name], ['Warning', w.limit], ['type', w.type], ...(w.color === 'NoColor' ? [] : [['color', w.color] as const]),
  ['RepeatTime', w.repeat], ['ConditionType', w.condition], ['Text', w.text],
]
export const formatWarnings = (list: readonly Warning[]): string => writeItems('CustomWarning', list.map(elements))

/** All of the conditions hold now. A reading there isn't holds nothing. */
export function isOver(w: Warning, values: Read, units: DisplayUnits): boolean {
  for (let at: Warning | undefined = w; at; at = at.and) {
    const value = reading(values, at.name, units)
    if (value === undefined || !holds(value, at.condition, at.limit)) return false
  }
  return true
}
/** TP CustomWarning.SayText */
export const sayText = (w: Warning, values: Read, units: DisplayUnits): string =>
  fill(w.text, { warning: shortNumber(w.limit), value: shortNumber(reading(values, w.name, units) ?? 0), name: w.name })

export interface Fired {
  say: string[]
  /** the background of each reading that has one now */
  colors: Record<string, WarningColor>
}
/** Runs the list on one vehicle, every 250 ms. TP WarningEngine.MainLoop. */
export class WarningEngine {
  #list: readonly Warning[] = []
  #last = new WeakMap<Warning, number>()
  set list(list: readonly Warning[]) {
    // one that stays as it was doesn't start over
    const before = new Map(this.#list.map((w) => [JSON.stringify(w), w]))
    this.#list = list.map((w) => before.get(JSON.stringify(w)) ?? w)
  }
  get list(): readonly Warning[] { return this.#list }
  /** Another vehicle: what was said of the last one says nothing of it. */
  reset(): void { this.#last = new WeakMap() }

  check(values: Read, units: DisplayUnits, now: number): Fired {
    const fired: Fired = { say: [], colors: {} }
    for (const w of this.#list) {
      if (w.type === 'SpeakAndText' && now < (this.#last.get(w) ?? -Infinity) + Math.max(w.repeat * 1000, saidIn(w.text))) continue
      if (!isOver(w, values, units)) continue
      if (w.type === 'Coloring') {
        if (w.color !== 'NoColor') fired.colors[w.name] = w.color
        continue
      }
      this.#last.set(w, now)
      fired.say.push(sayText(w, values, units))
    }
    return fired
  }
}
/** TP waits until the voice is done with the last one; about how long that takes, for one that repeats after 0 s. */
const saidIn = (s: string) => 1000 + s.length * 70
