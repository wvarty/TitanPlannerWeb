/** Flight mode lists. TP ExtLibs/ArduPilot/Common.cs getModesList. */
import { MAV_TYPE, SUB_MODE } from '../mavlink/generated/enums.ts'
import type { Firmware, VehicleContext } from './context.ts'
import { MODE_VALUES } from './generated/modes.ts'

export interface Mode {
  /** HEARTBEAT's custom_mode */
  readonly id: number
  readonly name: string
}

const ACRONYMS = new Set(['RTL', 'FBWA', 'FBWB', 'QRTL', 'QLAND', 'QLOITER', 'QHOVER', 'QSTABILIZE', 'QACRO', 'QAUTOTUNE'])

const word = (s: string): string =>
  ACRONYMS.has(s.toUpperCase()) ? s.toUpperCase() : s.slice(0, 1).toUpperCase() + s.slice(1).toLowerCase()

/** Title case, keeping the known acronyms: "POSITION_HOLD" to "Position Hold", "qrtl" to "QRTL". */
export const formatModeName = (name: string): string => name.split(name.includes('_') ? '_' : ' ').map(word).join(' ')

const formatAndSort = (modes: readonly Mode[]): readonly Mode[] =>
  modes.map((m) => ({ id: m.id, name: formatModeName(m.name) })).sort((a, b) => a.name.localeCompare(b.name, 'en'))

/** A parameter's "0:Manual,1:CIRCLE" values. TP ParameterMetaDataRepository.cs GetParameterOptionsInt. */
export function parseModeValues(values: string): Mode[] {
  const out: Mode[] = []
  for (const value of values.split(',')) {
    const [id = '', name] = value.split(':').map((s) => s.trim())
    if (/^[+-]?\d+$/.test(id)) out.push({ id: Number(id), name: name ?? id })
  }
  return out
}

// px4_custom_mode has the main mode in byte 2 and the sub mode in byte 3
const main = (mode: number): number => mode << 16
// TP's `(AUTO << 16) + sub << 24` shifts the main mode out of the number too, so these never match a PX4 in AUTO
const auto = (sub: number): number => ((4 << 16) + sub) << 24
const PX4: readonly Mode[] = [
  { id: main(1), name: 'Manual' },
  { id: main(5), name: 'Acro' },
  { id: main(7), name: 'Stabalized' },
  { id: main(8), name: 'Rattitude' },
  { id: main(2), name: 'Altitude Control' },
  { id: main(3), name: 'Position Control' },
  { id: main(6), name: 'Offboard Control' },
  { id: auto(1), name: 'Auto: Ready' },
  { id: auto(2), name: 'Auto: Takeoff' },
  { id: auto(3), name: 'Loiter' },
  { id: auto(4), name: 'Auto' },
  { id: auto(5), name: 'RTL' },
  { id: auto(6), name: 'Auto: Landing' },
]
const TRACKER: readonly Mode[] = [
  { id: 0, name: 'MANUAL' },
  { id: 1, name: 'STOP' },
  { id: 2, name: 'SCAN' },
  { id: 3, name: 'SERVO_TEST' },
  { id: 10, name: 'AUTO' },
  { id: 16, name: 'INITIALISING' },
]
// TP has no list for a sub, and so can neither name nor change its mode: MAVLink's SUB_MODE, with the names of ArduSub/mode.h
const SUB: readonly Mode[] = [
  { id: SUB_MODE.STABILIZE, name: 'Stabilize' },
  { id: SUB_MODE.ACRO, name: 'Acro' },
  { id: SUB_MODE.ALT_HOLD, name: 'Depth Hold' },
  { id: SUB_MODE.AUTO, name: 'Auto' },
  { id: SUB_MODE.GUIDED, name: 'Guided' },
  { id: SUB_MODE.CIRCLE, name: 'Circle' },
  { id: SUB_MODE.SURFACE, name: 'Surface' },
  { id: SUB_MODE.POSHOLD, name: 'Position Hold' },
  { id: SUB_MODE.MANUAL, name: 'Manual' },
  { id: SUB_MODE.MOTORDETECT, name: 'Motor Detection' },
  { id: SUB_MODE.SURFTRAK, name: 'Surftrak' },
]
// The modes ArduPilot 4.7 has over TP's backup file, as its FLTMODE1 and MODE1 describe them: TP has them once it has
// downloaded the metadata, and until then shows the mode the vehicle was in before.
const NEWER = { ArduPlane: ',26:AUTOLAND', ArduCopter2: ',28:Turtle', ArduRover: ',8:Dock,9:Circle', Ateryx: '' } as const
const known = (firmware: keyof typeof NEWER) => MODE_VALUES[firmware] + NEWER[firmware]

function build(firmware: Firmware, values: string | undefined): readonly Mode[] | null {
  switch (firmware) {
    case 'PX4': return formatAndSort(PX4)
    case 'ArduTracker': return formatAndSort(TRACKER)
    case 'ArduSub': return formatAndSort(SUB)
    case 'ArduPlane': return formatAndSort([...parseModeValues(values ?? known('ArduPlane')), { id: 16, name: 'INITIALISING' }])
    case 'ArduCopter2':
    case 'ArduRover':
    case 'Ateryx': return formatAndSort(parseModeValues(values ?? known(firmware)))
    default: return null
  }
}

const cache = new Map<string, readonly Mode[] | null>()
/**
 * Every mode of a firmware, by name; null for one without (Gimbal, Other). `values` is the Values of
 * the vehicle's FLTMODE1 (MODE1 for a rover) from downloaded parameter metadata, which TP prefers to its backup file.
 */
export function getModesList(firmware: Firmware, values?: string): readonly Mode[] | null {
  const key = `${firmware}/${values ?? ''}`
  let list = cache.get(key)
  if (list === undefined) cache.set(key, (list = build(firmware, values || undefined)))
  return list
}

/** ArduPlane's VTOL modes, which only a quadplane has: QSTABILIZE, QHOVER, QLOITER, QLAND, QRTL, QAUTOTUNE, QACRO and Loiter to QLand. */
const QUADPLANE_MODES = new Set([17, 18, 19, 20, 21, 22, 23, 25])
const VTOL_TYPES = new Set<number>(Object.entries(MAV_TYPE).flatMap(([name, type]) => (name.startsWith('VTOL_') ? [type] : [])))

type QuadPlaneFacts = Pick<VehicleContext, 'firmware' | 'params' | 'aptype'>

/** An ArduPlane with Q_ENABLE set or, before its parameters arrive, one reporting a VTOL type. */
export function isQuadPlane(vehicle: QuadPlaneFacts): boolean {
  if (vehicle.firmware !== 'ArduPlane') return false
  const enabled = vehicle.params.value('Q_ENABLE')
  return enabled === undefined ? VTOL_TYPES.has(vehicle.aptype) : enabled !== 0
}

/**
 * The modes the vehicle can be put in: its firmware's, without a plane's VTOL modes unless it is a quadplane.
 * To name a mode the vehicle reports, use getModesList, which has them all.
 */
export function getVehicleModes(vehicle: QuadPlaneFacts, values?: string): readonly Mode[] | null {
  const modes = getModesList(vehicle.firmware, values)
  if (!modes || vehicle.firmware !== 'ArduPlane' || isQuadPlane(vehicle)) return modes
  return modes.filter((m) => !QUADPLANE_MODES.has(m.id))
}
