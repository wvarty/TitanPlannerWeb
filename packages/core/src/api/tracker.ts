/** An antenna that this computer turns to the vehicle. TP Antenna/TrackerUI. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Tone } from './outputs.ts'

const axis = z.object({
  range: z.number().min(0).max(360), pulses: z.number().min(0).max(2000), center: z.number().min(0).max(2500), trim: z.number().min(-360).max(360), reverse: z.boolean(),
  speed: z.number().int().min(0).max(16383), acceleration: z.number().int().min(0).max(255),
})
export interface TrackerState {
  running: boolean
  /** looking for the pan trim */
  finding: boolean
  status: string
  tone: Tone
  /** where the vehicle is from the antenna, degrees and meters; null when one of them isn't known */
  vehicle: { azimuth: number; elevation: number; distance: number } | null
  /** what goes out: µs, or tenths of a degree */
  output?: { pan: number; tilt: number }
}
export const trackerMethods = {
  /** Moves the servos: it turns to the vehicle at once. */
  'tracker.start': method(z.object({ path: z.string().min(1), baud: z.number().int().positive(), config: z.object({ type: z.enum(['maestro', 'ardutracker', 'degree']), pan: axis, tilt: axis }) })).returns<void>(),
  'tracker.trim': method(z.object({ pan: z.number(), tilt: z.number() })).returns<void>(),
  /** Turns the antenna around for the pan trim where the SiK radio hears the vehicle best, half a minute or more; it stays there. Progress: the angle, and dB. Cancelled, it goes back. */
  'tracker.find': method(z.object({})).returns<{ pan: number }, { pan: number; snr: number }>(),
  'tracker.stop': method(z.object({})).returns<void>(),
  'tracker.state': method(z.object({})).returns<TrackerState>(),
} as const
export interface TrackerEvents { tracker: TrackerState }
