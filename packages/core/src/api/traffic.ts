/** What the maps show beside the vehicles: aircraft, US TFRs, no-fly zones and airports. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Plane } from '../outputs/adsb/plane.ts'
import type { Airport } from '../outputs/airports.ts'
import type { NoFlyZone } from '../outputs/nofly.ts'
import type { TfrNotice } from '../outputs/tfr.ts'

const place = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }
export interface TrafficState {
  on: boolean
  planes: Plane[]
  /** where they come from, or what is wrong */
  status: string
  failed: boolean
}
export const trafficMethods = {
  /** `server`: the base address of an ADSBExchange-style service, or the name of a receiver, whose TCP port is `port`. */
  'traffic.configure': method(z.object({ on: z.boolean(), server: z.string(), port: z.number().int().min(1).max(65535) })).returns<void>(),
  /** The middle of the map, where no vehicle says where it is. */
  'traffic.center': method(z.object(place)).returns<void>(),
  'traffic.state': method(z.object({})).returns<TrafficState>(),
  /** Asks the FAA when those held are old, and only for a place in or near the US. `dataDir` keeps them. */
  'tfr.notices': method(z.object({ ...place, dataDir: z.string() })).returns<{ notices: TfrNotice[]; status: string }>(),
  /** Within 100 km. `hongKong`: also those of its aviation department, from the internet. */
  'nofly.zones': method(z.object({ ...place, dataDir: z.string(), hongKong: z.boolean() })).returns<NoFlyZone[]>(),
  'airports.near': method(z.object(place)).returns<Airport[]>(),
} as const
export interface TrafficEvents {
  /** once a second while it is on and there is something to say */
  traffic: TrafficState
}
