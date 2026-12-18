/** What the PLAN screen asks of the link host besides mission.*: the ways to transfer a plan, and the places it knows. */
import { z } from 'zod'
import type { MissionItem } from '../mission/item.ts'
import { method } from '../rpc/index.ts'

/** TP's three ways, as its progress window names them */
export type TransferMethod = 'Standard' | 'Fast' | 'MAVFTP'
export interface TransferProgress {
  percent: number
  text: string
  /** How it goes now: MAVFTP turns to Standard when the vehicle doesn't take it */
  method: TransferMethod
  done: number
  /** undefined while the vehicle hasn't said how many */
  total: number | undefined
}
const num = z.union([z.number(), z.nan()])
const missionItem: z.ZodType<MissionItem> = z.object({ command: num, frame: num, p1: num, p2: num, p3: num, p4: num, lat: num, lng: num, alt: num })
const vehicle = z.string()
const type = z.union([z.literal(0), z.literal(1), z.literal(2)])
const place = z.object({ lat: z.number(), lng: z.number(), alt: z.number() })
export const planMethods = {
  'plan.read': method(z.object({ vehicle, type, ftp: z.boolean() })).returns<MissionItem[], TransferProgress>(),
  /** `items` as the vehicle keeps them: an ArduPilot mission has home first. */
  'plan.write': method(z.object({ vehicle, type, items: z.array(missionItem), method: z.enum(['Standard', 'Fast', 'MAVFTP']) })).returns<void, TransferProgress>(),
  /** Takes a mission as the vehicle's without sending it: TP's Ctrl+M. */
  'plan.take': method(z.object({ vehicle, type, items: z.array(missionItem) })).returns<void>(),
  /** The plan's home, which the state shows distances from until the vehicle has its own, and where the antenna tracker stands. Nothing is sent. */
  'plan.places': method(z.object({ vehicle, home: place.optional(), tracker: place.optional() })).returns<void>(),
} as const
