/** Dowding: its contacts on the FLY map, and an antenna tracker that follows one of them. TP Plugins/Dowding. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Tick } from '../outputs/dowding.ts'
import { endpoint, type Tone } from './outputs.ts'

const server = z.string().trim().min(1)
const place = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), alt: z.number() })
export interface DowdingPart { running: boolean; status: string; tone: Tone }
export interface DowdingState extends DowdingPart {
  /** heard of, newest first; the map shows those of the last 120 s within 100 km */
  ticks: Tick[]
  /** what the tracker follows: a contact's key, or a vehicle's */
  target: { tick: string } | { vehicle: string } | null
  tracker: DowdingPart
  cot: DowdingPart
}
export const dowdingMethods = {
  /** TP but_verify: logs in; the token the service gives back */
  'dowding.verify': method(z.object({ server, username: z.string(), password: z.string() })).returns<{ token: string }>(),
  /** TP DowdingPlugin.Start: with the user name and password where given, else the token */
  'dowding.start': method(z.object({ server, username: z.string().optional(), password: z.string().optional(), token: z.string().optional() })).returns<void>(),
  'dowding.stop': method(z.object({})).returns<void>(),
  'dowding.state': method(z.object({})).returns<DowdingState>(),
  /** What the tracker follows from now on; null: nothing */
  'dowding.track': method(z.object({ target: z.union([z.object({ tick: z.string() }), z.object({ vehicle: z.string() }), z.null()]) })).returns<void>(),
  /** TP "Dowding Point At": the tracker turns to a place once */
  'dowding.pointAt': method(place).returns<void>(),
  /** The antenna tracker, a MAVLink one: waits for its heartbeat */
  'dowding.trackerConnect': method(z.object({ to: endpoint, home: place })).returns<void>(),
  'dowding.trackerStop': method(z.object({})).returns<void>(),
  /** TP but_setathome: the tracker's place, as its mission item 0. What the tracker answered. */
  'dowding.trackerHome': method(place).returns<string>(),
  /** Cursor on Target messages as contacts */
  'dowding.cotStart': method(z.object({ from: endpoint })).returns<void>(),
  'dowding.cotStop': method(z.object({})).returns<void>(),
} as const
export interface DowdingEvents { dowding: DowdingState }
