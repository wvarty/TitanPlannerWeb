/** What SETUP's mandatory pages have the vehicle do: calibrations, motor tests, driving outputs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { AccelEnd, AccelStep } from '../setup/accel-cal.ts'
import type { CompassCalState } from '../setup/compass-cal.ts'
import type { LiveFit } from '../setup/mag-fit.ts'
import type { CommandResult } from './link.ts'

const vehicle = z.string()
const num = z.number()
const servo = z.number().int().min(1).max(32)
const pulse = num.min(400).max(2700)

/** How driving outputs ended. */
export interface DriveEnd {
  how: 'done' | 'stopped' | 'armed' | 'failed'
  /** what went wrong */
  error?: string | undefined
  /** outputs whose function couldn't be set back: [output, function] */
  left: [number, number][]
}
export interface Transponder { flightId?: string | undefined; registration?: string | undefined }

export const calibrationMethods = {
  /** The six-position calibration, until it ends. Each step is reported as progress; cancelling leaves the vehicle where it got to. */
  'accel.calibrate': method(z.object({ vehicle })).returns<AccelEnd, AccelStep>(),
  /** The vehicle is in the position it asked for. */
  'accel.confirm': method(z.object({ vehicle })).returns<void>(),

  /** What is known of the compasses' calibration. Sends nothing. Changes follow as `compassCal` events. */
  'compass.state': method(z.object({ vehicle })).returns<CompassCalState>(),
  'compass.calibrate': method(z.object({ vehicle, action: z.enum(['start', 'accept', 'cancel']) })).returns<CommandResult>(),
  /** Calibrates by what this app hears, for a vehicle that can't: the offsets of each compass as they are fitted. Ends when cancelled... */
  'compass.live': method(z.object({ vehicle })).returns<LiveFit[], LiveFit[]>(),
  /** ...or with this, which keeps what was found. */
  'compass.liveDone': method(z.object({ vehicle })).returns<void>(),

  /** DO_MOTOR_TEST, sent once: one that is sent again would spin the motor again. `count` motors one after another. */
  'motor.test': method(z.object({
    vehicle, motor: z.number().int().min(1), throttle: num.min(-100).max(100), seconds: num.min(0).max(999), count: z.number().int().min(0).default(0),
  })).returns<CommandResult>(),
  /** Tells each of the motors to stop. Accepted once the vehicle took the first. */
  'motor.stop': method(z.object({ vehicle, motors: z.number().int().min(1).max(32) })).returns<CommandResult>(),

  /**
   * Drives outputs with DO_SET_SERVO, each along its path: [ms, pulse], straight in between. An output with a function is
   * borrowed: its function is set to none for as long, then set back. Again for an output that is being driven, its path is
   * replaced. `rest`: what to leave it at.
   */
  'outputs.drive': method(z.object({
    vehicle, outputs: z.array(z.object({ servo, path: z.array(z.tuple([num.min(0), pulse])).min(1), rest: pulse.optional() })).min(1),
  })).returns<DriveEnd, { driving: boolean }>(),
  'outputs.stop': method(z.object({ vehicle })).returns<void>(),

  /** Reads parameters the vehicle doesn't list, such as those behind an enable that was just turned on. Those it has come as `params` events; the answer is their names. */
  'params.readNames': method(z.object({ vehicle, names: z.array(z.string()).max(200) })).returns<string[]>(),

  /** hz of RC_CHANNELS while a radio is calibrated; null for the usual */
  'rc.rate': method(z.object({ vehicle, hz: num.min(1).max(50).nullable() })).returns<void>(),

  /** What a uAvionix transponder has for itself, after asking it. It need not answer. */
  'transponder.ask': method(z.object({ vehicle })).returns<Transponder>(),
  /** Saves one in the transponder, and what it has then; undefined where it doesn't say. */
  'transponder.save': method(z.object({ vehicle, what: z.enum(['flightId', 'registration']), id: z.string().max(8) })).returns<{ has?: string | undefined }>(),
} as const
export interface CalibrationEvents {
  compassCal: { key: string; state: CompassCalState }
  /** the vehicle started again, by whatever made it */
  rebooted: { key: string }
}
