/** Ships that a vehicle tells of with AIS_VESSEL, for the FLY map. TP ExtLibs/ArduPilot/AIS.cs. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

export interface AisVessel {
  mmsi: number
  lat: number
  lng: number
  /** degrees */
  heading: number
  /** cm/s, as sent */
  velocity: number
  /** as sent */
  turnRate: number
}
export const aisMethods = {
  /** those heard in the last 5 minutes */
  'ais.vessels': method(z.object({})).returns<AisVessel[]>(),
} as const
export interface AisEvents {
  /** once a second while there are any, and once when the last is gone */
  ais: AisVessel[]
}
