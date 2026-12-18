/** SETUP's Sik Radio. TP Radio/Sikradio.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { RadioPair, Saved, Signal } from '../sik/radio.ts'
import { transportSpec, type Progress } from './link.ts'

/** `vehicle`: the radio on the vehicle's first telemetry port, through the link it has over another one */
export const portWay = z.discriminatedUnion('kind', [z.object({ kind: z.literal('port'), transport: z.lazy(() => transportSpec) }), z.object({ kind: z.literal('vehicle'), vehicle: z.string() })])
export type PortWay = z.infer<typeof portWay>
const changes = z.object({ changes: z.array(z.object({ id: z.string().regex(/^[A-Z]\d+$/), name: z.string(), value: z.number().int() })), key: z.string().regex(/^[0-9a-f]*$/i).optional() })
const way = z.object({ way: portWay })

export const sikMethods = {
  'sik.load': method(way).returns<RadioPair, Progress>(),
  'sik.save': method(way.extend({ local: changes, remote: changes.optional() })).returns<Saved, Progress>(),
  /** Both radios as they came. */
  'sik.reset': method(way).returns<{ remote: boolean; problems: string[] }, Progress>(),
  /** The R/C signal as it is now is given out when the link is lost. */
  'sik.failsafe': method(way.extend({ remote: z.boolean() })).returns<void, Progress>(),
  'sik.identify': method(way).returns<{ board: number; dinio: boolean }, Progress>(),
  /** Writes a firmware file to the local radio. It can't be stopped once "Writing the firmware" shows. */
  'sik.program': method(way.extend({ name: z.string(), data: z.custom<Uint8Array>((v) => v instanceof Uint8Array && v.length > 0) })).returns<void, Progress>(),
  /** How well the two hear each other, until it is canceled. */
  'sik.signal': method(way).returns<void, Signal>(),
} as const
