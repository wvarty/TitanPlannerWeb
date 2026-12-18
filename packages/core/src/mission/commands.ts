/** The commands the waypoint table offers and what its columns hold for each. TP FlightPlanner.cs readCMDXML, updateCMDParams. */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import { SI_UNITS, type DisplayUnits } from '../util/units.ts'
import { MAVCMD } from './generated/mavcmd.ts'
import type { MissionType } from './item.ts'

/** The table's cells in the order of TP's columns and mavcmd.xml's: P1 to P4, X, Y and Z. */
export const CELLS = ['p1', 'p2', 'p3', 'p4', 'lat', 'lng', 'alt'] as const
export type Cell = (typeof CELLS)[number]

export interface CommandInfo {
  id: number
  /** TP's name of it, which is MAV_CMD's without the prefix: WAYPOINT */
  name: string
  /** One for each of CELLS, '' where the command has no use for it: "Alt (m)" */
  labels: readonly string[]
  /** What the cell shows is the item's value times this. */
  multipliers: readonly number[]
}
export const UNKNOWN = 'UNKNOWN'

/** TP's settings PlannerExtraCommand and PlannerExtraCommandIDs: labels and ids by name, for commands of the user's own. */
export interface ExtraCommands {
  labels: Readonly<Record<string, readonly string[]>>
  ids: Readonly<Record<string, number>>
}

export interface CommandTable {
  /** In the order of the Command cell's list. UNKNOWN comes after them there. */
  readonly commands: readonly CommandInfo[]
  byId(id: number): CommandInfo | undefined
  byName(name: string): CommandInfo | undefined
}

const ONES = [1, 1, 1, 1, 1, 1, 1]
const FENCE: Readonly<Record<string, readonly string[]>> = {
  FENCE_RETURN_POINT: ['', '', '', '', 'Lat', 'Long', ''],
  FENCE_POLYGON_VERTEX_INCLUSION: ['Points', '', '', '', 'Lat', 'Long', ''],
  FENCE_POLYGON_VERTEX_EXCLUSION: ['Points', '', '', '', 'Lat', 'Long', ''],
  // a fence's radius is in meters whatever the units
  FENCE_CIRCLE_EXCLUSION: ['Radius (m)', '', '', '', 'Lat', 'Long', ''],
  FENCE_CIRCLE_INCLUSION: ['Radius (m)', '', '', '', 'Lat', 'Long', ''],
  FENCE_HOME_CIRCLE_INCLUSION: ['Radius (m)', '', '', '', '', '', ''],
}

/** The list for a vehicle: planes have their own, rovers too, and any other has the copter's. */
export function commandTable(vehicle: VehicleClass, type: MissionType = 0, units: DisplayUnits = SI_UNITS, extra?: ExtraCommands): CommandTable {
  const commands: CommandInfo[] = []
  const add = (name: string, id: number | undefined, labels: readonly string[], multipliers: readonly number[] = ONES) => {
    if (id !== undefined) commands.push({ id, name, labels, multipliers })
  }
  const idOf = (name: string): number | undefined => (MAV_CMD as Readonly<Record<string, number>>)[name]

  if (type === 1) for (const [name, labels] of Object.entries(FENCE)) add(name, idOf(name), labels)
  else if (type === 2)
    add('RALLY_POINT', MAV_CMD.RALLY_POINT, ['', '', '', '', 'Lat', 'Long', `Alt (${units.alt.name})`], [1, 1, 1, 1, 1, 1, units.alt.multiplier])
  else {
    const list = MAVCMD[vehicle === 'Plane' ? 'APM' : vehicle === 'Rover' ? 'APRover' : 'AC2']
    for (const [name, [labels, kinds]] of Object.entries(list)) {
      if (extra && Object.hasOwn(extra.labels, name)) continue
      add(name, idOf(name), labels.map((l, i) => (kinds[i] ? `${l} (${units[kinds[i]].name})` : l)),
        kinds.map((k) => (k ? units[k].multiplier : 1)))
    }
    for (const [name, labels] of Object.entries(extra?.labels ?? {}))
      add(name, extra!.ids[name] ?? idOf(name), CELLS.map((_, i) => labels[i] ?? ''))
  }
  const ids = new Map(commands.map((c) => [c.id, c]))
  const names = new Map(commands.map((c) => [c.name, c]))
  return { commands, byId: (id) => ids.get(id), byName: (name) => names.get(name) }
}

export const hasPosition = (c: CommandInfo | undefined): boolean => c?.labels[4] === 'Lat' && c.labels[5] === 'Long'
export const hasAltitude = (c: CommandInfo | undefined): boolean => c?.labels[6]?.startsWith('Alt') ?? false

/** Whether a vehicle flies to it, so it's a point of its path and not something done on the way. TP FlightPlanner.cs FliesTo. */
export const fliesTo = (command: number): boolean => command <= MAV_CMD.LAST || command > MAV_CMD.DO_LAST
