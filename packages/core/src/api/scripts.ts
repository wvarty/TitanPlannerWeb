import { z } from 'zod'
import { method } from '../rpc/index.ts'

export interface ScriptRun {
  id: number
  path: string
  /** ms since 1970 */
  started: number
  ended?: number | undefined
  outcome: 'running' | 'finished' | 'aborted' | 'error'
  /** Python's traceback */
  error?: string | undefined
}
const path = z.string().regex(/\.py$/i, 'Please select a valid script')
/** Python scripts, one at a time. TP Script.cs; run by packages/outputs/src/scripts.ts. */
export const scriptsMethods = {
  /** `vehicle`: the one the script's cs and MAV are; without one it runs as TP's does with nothing connected. The units are the settings'. */
  'scripts.run': method(z.object({ path, vehicle: z.string().optional(), units: z.object({ distunits: z.string(), altunits: z.string(), speedunits: z.string() }).partial().default({}) })).returns<ScriptRun>(),
  /** Stops it wherever it is. False when none was running: nothing happens then. */
  'scripts.abort': method(z.object({})).returns<boolean>(),
  /** The one running or the last one, and the last of what it printed. */
  'scripts.state': method(z.object({})).returns<{ run: ScriptRun | null; output: string }>(),
  'scripts.read': method(z.object({ path })).returns<string>(),
  'scripts.save': method(z.object({ path, text: z.string() })).returns<void>(),
} as const
/** What a script asks of the windows. */
export type ScriptAsks = { speak: string } | { speech: boolean } | { readMission: true }
export interface ScriptsEvents {
  script: ScriptRun
  scriptOutput: { id: number; text: string }
  scriptAsks: ScriptAsks
}
