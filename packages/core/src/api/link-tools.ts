import { z } from 'zod'
import { method } from '../rpc/index.ts'

const vehicle = z.string()
/** Small things sent to a vehicle, and how a link frames what it sends. host/link-tools.ts */
export const linkToolsMethods = {
  /** STATUSTEXT, which the vehicle keeps in its log; over 50 characters the rest is left out, as in TP */
  'vehicle.sendText': method(z.object({ vehicle, severity: z.number().int().min(0).max(7), text: z.string().min(1) })).returns<void>(),
  /** SYSTEM_TIME with the computer's clock */
  'vehicle.sendSystemTime': method(z.object({ vehicle })).returns<void>(),
  /** Taken off every altitude above home that is shown, in meters: TP's cs.altoffsethome. Nothing is sent. */
  'vehicle.setAltOffset': method(z.object({ vehicle, offset: z.number() })).returns<void>(),
  /** For every vehicle on the link. Signing needs a key that was set before. */
  'link.setProtocol': method(z.object({ linkId: z.string(), mavlink2: z.boolean().optional(), signing: z.boolean().optional() })).returns<void>(),
  /** The names of NAMED_VALUE_FLOAT's values by the field that has them: { customfield0: 'MAV_WINDSPD' }. Given ones are taken first, as TP reads its settings. */
  'state.customFields': method(z.object({ known: z.record(z.string().regex(/^customfield1?\d$/), z.string()).default({}) })).returns<Record<string, string>>(),
} as const
export interface LinkToolsEvents {
  /** a value that had no field was given one */
  customFields: Record<string, string>
}
/** Stands for this station among a link's vehicles, for the inspector's methods: what we send. */
export const sentKey = (linkId: string): string => `${linkId}/sent`
