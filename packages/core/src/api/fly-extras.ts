/** Warnings of one's own, the summary after a flight, and the transponder. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { FlightProperties } from '../state/flight-record.ts'
import type { VehicleKind } from '../state/flight-info.ts'
import type { WarningColor } from '../warnings/warnings.ts'
import type { CommandResult, VehicleKey } from './link.ts'

const vehicle = z.string()
export const flyExtrasMethods = {
  /** TP's warnings.xml as text ('' for none), and the units its limits are in. Throws when it can't be read, and keeps the list it has. */
  'warnings.configure': method(z.object({ xml: z.string(), distunits: z.string(), altunits: z.string(), speedunits: z.string() })).returns<void>(),
  /** the readings of the selected vehicle that a warning colors now, for a window that has just opened */
  'warnings.colors': method(z.object({})).returns<WarningColors>(),
  /**
   * Has the vehicle send the transponder's status every second, and waits 3 s for one. `seen` is whether one came; from then
   * on xpdr_status_pending is true while they do.
   */
  'transponder.connect': method(z.object({ vehicle })).returns<{ answer: CommandResult; seen: boolean }>(),
  /** What the transponder is to do, all of it at once. It has no answer but the next status. */
  'transponder.control': method(z.object({
    vehicle, modeA: z.boolean(), modeC: z.boolean(), modeS: z.boolean(), es1090: z.boolean(), ident: z.boolean(),
    /** as it is read: 1200 is 1200. Four octal digits. */
    squawk: z.number().int().min(0).max(7777).refine((n) => !/[89]/.test(String(n)), 'A squawk code has the digits 0 to 7'),
    flightId: z.string().max(8).regex(/^[\x20-\x7e]*$/),
  })).returns<void>(),
} as const

export interface WarningColors { key?: VehicleKey | undefined; colors: Record<string, WarningColor> }
export interface FlightEnded {
  vehicle: VehicleKey
  sysid: number
  kind: VehicleKind
  /** "ArduPlane V4.6.0" */
  version: string
  /** more than one vehicle is connected, so it wants saying which */
  several: boolean
  /** ms since 1970 */
  start: number
  end: number
  /** disarmed, disconnected or app_closed */
  reason: string
  /** long and far enough to show a summary of */
  worthShowing: boolean
  summary: FlightProperties
  /** the modes flown one after the other */
  modes: { mode: string; seconds: number }[]
  /** what FlightRecord calls alerts, the first of each */
  alerts: { name: string; time: number }[]
  /** where it went, thinned out */
  path: { lat: number; lng: number }[]
}
export interface FlyExtrasEvents {
  warningColors: WarningColors
  /** of a live link, once for a vehicle heard on two */
  flightEnded: FlightEnded
}
