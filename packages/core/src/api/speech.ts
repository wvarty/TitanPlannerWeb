/** What is said out loud. The link host decides it, from the vehicles; a window says it, with the system's voices. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { VehicleKey } from './link.ts'

const num = z.number()
/** TP's settings of ConfigPlanner.cs, under their keys. Numbers are SI. */
export const speechConfig = z.object({
  speechenable: z.boolean(), speech_armed_only: z.boolean(),
  speechcustomenabled: z.boolean(), speechcustom: z.string(),
  speechbatteryenabled: z.boolean(), speechbattery: z.string(), speechbatteryvolt: num, speechbatterypercent: num,
  speechlowspeedenabled: z.boolean(), speechlowgroundspeed: z.string(), speechlowgroundspeedtrigger: num, speechlowairspeed: z.string(), speechlowairspeedtrigger: num,
  speechaltenabled: z.boolean(), speechalt: z.string(), speechaltheight: num,
  speecharmenabled: z.boolean(), speecharm: z.string(), speechdisarm: z.string(),
  speechmodeenabled: z.boolean(), speechmode: z.string(),
  speechwaypointenabled: z.boolean(), speechwaypoint: z.string(),
  speechadsbenabled: z.boolean(),
  /** the display's units, for the numbers in the texts */
  distunits: z.string(), altunits: z.string(), speedunits: z.string(),
})
export type SpeechConfig = z.infer<typeof speechConfig>

/** What TP starts with, and what its questions offer. */
export const speechDefaults: SpeechConfig = {
  speechenable: false, speech_armed_only: false,
  speechcustomenabled: false, speechcustom: 'Heading to Waypoint {wpn}, altitude is {alt}, Ground speed is {gsp} ',
  speechbatteryenabled: false, speechbattery: 'WARNING, Battery at {batv} Volt, {batp} percent', speechbatteryvolt: 9.6, speechbatterypercent: 20,
  speechlowspeedenabled: false, speechlowgroundspeed: 'Low Ground Speed {gsp}', speechlowgroundspeedtrigger: 0, speechlowairspeed: 'Low Air Speed {asp}', speechlowairspeedtrigger: 0,
  speechaltenabled: false, speechalt: 'WARNING, low altitude {alt}', speechaltheight: 2,
  speecharmenabled: false, speecharm: 'Armed', speechdisarm: 'Disarmed',
  speechmodeenabled: false, speechmode: 'Mode changed to {mode}',
  speechwaypointenabled: false, speechwaypoint: 'Heading to Waypoint {wpn}',
  speechadsbenabled: false, distunits: 'Meters', altunits: 'Meters', speedunits: 'meters_per_second',
}

export const speechMethods = {
  'speech.configure': method(speechConfig.partial()).returns<void>(),
  /** A text with the selected vehicle's values in it, as it would be said. Without a vehicle the names stay. */
  'speech.preview': method(z.object({ text: z.string() })).returns<string>(),
  /** Aircraft known from elsewhere than the vehicle's own ADS-B receiver, every few seconds; `alt` is above sea level. */
  'speech.traffic': method(z.object({ aircraft: z.array(z.object({ id: z.string(), lat: num, lng: num, alt: num })) })).returns<void>(),
} as const

export interface SpeechEvents {
  /** Of those with the same `key` only the newest waits its turn. */
  say: { text: string; key?: string | undefined; vehicle?: VehicleKey | undefined }
  /** nothing more of what was waiting: the link went, or speech was switched off */
  hush: Record<string, never>
}
