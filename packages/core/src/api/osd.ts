/** The slots of the OSD's screens 5 and 6, each of which shows a parameter. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

const vehicle = z.string()
const screen = z.number().int().min(5).max(6), index = z.number().int().min(1).max(9)
const slot = z.object({
  screen, index, name: z.string().min(1).max(16),
  /** OSD_PARAM_CONFIG_TYPE; the range and step count only for 0, none */
  type: z.number().int().min(0).max(255), min: z.number(), max: z.number(), increment: z.number(),
})
export type OsdSlotChange = z.infer<typeof slot>
export interface OsdSlot {
  screen: number
  index: number
  /** "" for one that shows none */
  name: string
}
export const osdMethods = {
  /** Those the vehicle answered for. */
  'osd.slots': method(z.object({ vehicle })).returns<OsdSlot[], Progress>(),
  /** Each is sent once; `ok` is the vehicle's answer, and an `error` without one. */
  'osd.setSlots': method(z.object({ vehicle, slots: z.array(slot).max(18) })).returns<{ screen: number; index: number; ok: boolean; error?: string }[], Progress>(),
} as const
