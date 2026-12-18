/** MAVFtp's jobs: files and folders from the vehicle to this computer's disk, and files to the vehicle with their copy checked. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

const vehicle = z.string()
export interface FtpProgress {
  /** 0..100, or -1 when unknown */
  percent: number
  text: string
  /** bytes of all that is asked for; total 0 until it is known */
  done: number
  total: number
}
export const ftpMethods = {
  /** A folder comes with all that is in it. What is on the disk already stays: the new file is "name (2).bin". */
  'ftp.download': method(z.object({
    vehicle, folder: z.string(), burst: z.boolean().default(true),
    items: z.array(z.object({ path: z.string(), isDirectory: z.boolean(), size: z.number() })),
  })).returns<{ files: string[]; refused: string[] }, FtpProgress>(),
  /** Replaces the file there, then has the vehicle sum it up and compares. */
  'ftp.upload': method(z.object({ vehicle, path: z.string(), data: z.instanceof(Uint8Array) })).returns<void, FtpProgress>(),
  'ftp.crc': method(z.object({ vehicle, path: z.string() })).returns<number>(),
} as const
