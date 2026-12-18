/** The dataflash logs on the vehicle. The logs on the computer are in services-logs.ts. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

export interface VehicleLog {
  id: number
  /** bytes */
  size: number
  /** ms since 1970; null for a log made without a GPS, which the vehicle dates 1970 or 1980 (TP: "No date") */
  time: number | null
  /** some of it is on the computer already, from a download that was stopped */
  partial?: boolean
}
export interface LogDownloadProgress extends Progress { received: number; total: number; /** bytes a second */ rate: number }
export interface DownloadedLog { path: string; size: number; seconds: number }

const vehicle = z.string()
export const vehicleLogsMethods = {
  /** Asks for the list. Not while armed: ArduPilot answers with none then. */
  'dataflash.list': method(z.object({ vehicle })).returns<VehicleLog[], Progress>(),
  /**
   * Downloads a log into `<log folder>/<type>/<system id>/`, named after the time of its first GPS fix. What is lost on the
   * way is asked for again. Stopped or cut off, the part that came is kept and the next download of the same log goes on
   * from there.
   */
  'dataflash.download': method(z.object({ vehicle, id: z.number().int().min(0), size: z.number().int().min(0), time: z.number().nullable() }))
    .returns<DownloadedLog, LogDownloadProgress>(),
  /** Erases every log on the vehicle. It says nothing back, and takes 30 to 90 seconds. */
  'dataflash.erase': method(z.object({ vehicle })).returns<void>(),
  /** TP's Remote DataFlash Log: the vehicle sends its log as it flies (LOG_BACKEND_TYPE with MAVLink). Runs until cancelled, which is its end and not an error. */
  'dataflash.stream': method(z.object({ vehicle })).returns<DownloadedLog, LogDownloadProgress>(),
} as const
