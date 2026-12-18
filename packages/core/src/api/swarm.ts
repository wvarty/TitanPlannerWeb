import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { SwarmStatus } from '../swarm/run.ts'

const num = z.number()
const vehicle = z.string()
const offset = z.object({ x: num, y: num, z: num })
const placed = z.object({ vehicle, offset })
const waypoint = z.object({ separation: num.min(1), lead: num, offPath: num.positive(), takeoffSeparation: num.min(0), v: z.boolean(), altInterleave: z.boolean(), accel: num.positive() })

export const swarmMethods = {
  /**
   * Keeps a swarm together until it is canceled, or ends by itself: then it gives why. One at a time. Closing the window
   * that called it ends it too.
   */
  'swarm.run': method(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('formation'), leader: vehicle, followers: z.array(placed).min(1) }),
    z.object({ kind: z.literal('path'), leader: vehicle, followers: z.array(vehicle).min(1), gap: num.min(1) }),
    z.object({ kind: z.literal('waypoint'), ground: vehicle, air: vehicle, others: z.array(vehicle), options: waypoint }),
  ])).returns<{ ended: string; written: string[] }, SwarmStatus>(),
  /** Changes the one that runs. */
  'swarm.change': method(z.object({ offsets: z.array(placed).optional(), gap: num.min(1).optional(), options: waypoint.optional(), phase: z.enum(['idle', 'RTH', 'LandAlt']).optional() })).returns<void>(),
  /** Sends each to a place, once; the height is above its own home. */
  'swarm.goTo': method(z.object({ to: z.array(z.object({ vehicle, lat: num, lng: num, alt: num })) })).returns<void>(),
} as const
