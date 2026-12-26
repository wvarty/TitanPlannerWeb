/** The user's own commands of the PLAN screen, as TP keeps them. TP Controls/MavCommandSelection.cs. */
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'

export interface ExtraCommand { id: number; name: string; /** what param 1 to 7 are called */ params: string[] }

const parse = (text: string): Record<string, unknown> => {
  try {
    const o: unknown = JSON.parse(text || '{}')
    return typeof o === 'object' && o !== null && !Array.isArray(o) ? (o as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
export const known = (id: number): string | undefined => Object.entries(MAV_CMD).find(([, v]) => v === id)?.[0]
/** PlannerExtraCommand: names to labels; PlannerExtraCommandIDs: the IDs of those MAVLink has none of. A name with no ID at all can't be used, so it is left out. */
export function readCommands(commands: string, ids: string): ExtraCommand[] {
  const own = parse(ids)
  return Object.entries(parse(commands)).flatMap(([name, labels]) => {
    const id = (MAV_CMD as Record<string, number>)[name] ?? own[name]
    if (typeof id !== 'number' || !Array.isArray(labels)) return []
    return [{ id, name, params: Array.from({ length: 7 }, (_, i) => (typeof labels[i] === 'string' ? labels[i] : '')) }]
  })
}
export const writeCommands = (list: readonly ExtraCommand[]): { commands: string; ids: string } => ({
  commands: JSON.stringify(Object.fromEntries(list.map((c) => [c.name, c.params]))),
  ids: JSON.stringify(Object.fromEntries(list.filter((c) => known(c.id) === undefined).map((c) => [c.name, c.id]))),
})
export const newCommand = (id: number, name: string): ExtraCommand => ({ id, name, params: ['', '', '', '', 'Lat', 'Long', 'Alt'] })
