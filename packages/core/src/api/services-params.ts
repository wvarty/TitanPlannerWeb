/** The services process: ArduPilot's documentation of its parameters, kept on disk and fetched anew when it is a week old. */
import { z } from 'zod'
import type { MetaPack } from '../params/metadata.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export interface ParamDocs {
  /** the vehicle's own file under its name on autotest.ardupilot.org, and SITL's and AP_Periph's; those that aren't there yet are left out */
  pack: MetaPack
  /** whether the vehicle's file is the released version's that was asked for, or the latest */
  versioned: boolean
  /** when the vehicle's file was fetched, ms since 1970 */
  fetched: number | undefined
}
export const paramsServicesMethods = {
  /**
   * What is on disk now; null when nothing is, or for a firmware that has none. Files that are missing or old are fetched
   * after it, and `paramDocs` says when there is more. `firmware` as VehicleInfo has it, `version` as "4.6.0".
   */
  'paramDocs.get': method(z.object({ firmware: z.string(), version: z.string().regex(/^\d+(\.\d+)*$/).optional() })).returns<ParamDocs | null>(),
  /** Fetches every file again, whatever its age. Answers with the ones that could not be. TP ConfigAdvanced's "Param gen". */
  'paramDocs.refresh': method(z.object({})).returns<{ updated: string[]; failed: string[] }, Progress>(),
} as const
export interface ParamsServicesEvents {
  /** newer files are there, by their names on the server: ask again */
  paramDocs: { vehicles: string[] }
}
