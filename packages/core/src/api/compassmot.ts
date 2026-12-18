import { z } from 'zod'
import { method } from '../rpc/index.ts'

/** COMPASSMOT_STATUS: throttle and interference in percent, current in A */
export interface CompassMotStatus { throttle: number; current: number; interference: number; x: number; y: number; z: number }
export const compassmotMethods = {
  /** Compass/motor calibration, which spins the motors. Runs until the vehicle says how it ended; cancelling tells the vehicle to stop. */
  'compassmot.run': method(z.object({ vehicle: z.string() })).returns<{ ok: boolean; text: string }, CompassMotStatus | 'started'>(),
  /** Tells the vehicle that the throttle has been up and down: it works out the result and ends. */
  'compassmot.finish': method(z.object({ vehicle: z.string() })).returns<void>(),
} as const
