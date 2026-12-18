/** What the table and the waypoint's card show of a row. TP GCSViews/FlightPlanner.Table.cs, FlightPlanner.cs Commands_*. */
import type { CommandInfo, Cell } from '@tpn/core/mission/commands.ts'
import type { PlanProblem } from '@tpn/core/mission/editor.ts'
import type { MissionType } from '@tpn/core/mission/item.ts'

export const PLAN_NAMES = ['Mission', 'Fence', 'Rally'] as const
export const nameOfPlan = (type: MissionType): string => ['mission', 'fence', 'rally points'][type]!
export type Coordinates = 'GEO' | 'UTM' | 'MGRS'

/** One column of text boxes: a value of the item, or the parts of its position in another system. */
export interface TextColumn {
  id: Cell | 'zone' | 'easting' | 'northing' | 'mgrs'
  width: number
  fallback: string
}
const P: readonly TextColumn[] = [
  { id: 'p1', width: 62, fallback: 'P1' }, { id: 'p2', width: 50, fallback: 'P2' }, { id: 'p3', width: 62, fallback: 'P3' }, { id: 'p4', width: 50, fallback: 'P4' },
]
const PLACES: Readonly<Record<Coordinates, readonly TextColumn[]>> = {
  GEO: [{ id: 'lat', width: 104, fallback: 'Lat' }, { id: 'lng', width: 104, fallback: 'Lon' }],
  UTM: [{ id: 'zone', width: 44, fallback: 'Zone' }, { id: 'easting', width: 84, fallback: 'Easting' }, { id: 'northing', width: 90, fallback: 'Northing' }],
  MGRS: [{ id: 'mgrs', width: 170, fallback: 'MGRS' }],
}
export const textColumns = (type: MissionType, system: Coordinates): TextColumn[] =>
  [...P, ...PLACES[system], ...(type === 1 ? [] : [{ id: 'alt' as const, width: 60, fallback: 'Alt' }])]

const INDEX: Readonly<Record<string, number>> = { p1: 0, p2: 1, p3: 2, p4: 3, lat: 4, lng: 5, alt: 6 }
/** A column's heading for the current row's command; without one, or where the command doesn't use it, the plain name. */
export function heading(column: TextColumn, info: CommandInfo | undefined): string {
  const label = info?.labels[INDEX[column.id] ?? -1]
  // the unit is in the bar; the heading has no room for it
  return column.id === 'lng' || !label ? column.fallback : label.replace(/ \((m|ft)\)$/, '')
}
/** The same for a reader that hears one box: "Alt (m) of 3". */
export const cellLabel = (column: TextColumn, info: CommandInfo | undefined, number: number): string => `${info?.labels[INDEX[column.id] ?? -1] || column.fallback} of ${number}`

export function problemText(p: PlanProblem): string {
  if (p.kind === 'no home') return 'Your home location is invalid'
  if (p.kind === 'absolute') return 'Absolute Alt is selected'
  return p.kind === 'low' ? `Low alt on WP#${p.number}` : `WP# ${p.number} has zero altitude`
}
