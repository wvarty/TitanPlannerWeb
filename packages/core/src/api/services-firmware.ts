/** The services process: ArduPilot's firmware list, boards on USB and putting firmware on them, and the files of secure boot. */
import { z } from 'zod'
import type { BoardInfo } from '../firmware/bootloader.ts'
import { FACETS, type Facet, type FirmwareInfo } from '../firmware/manifest.ts'
import type { NewerFirmware } from '../firmware/newer.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

/** A serial port of a USB device. */
export interface UsbBoard {
  path: string
  /** what it calls itself, "CubeOrange-BL", else the system's name for it */
  name: string
  vendorId: string
  productId: string
  /** a flight controller, by its vendor */
  known: boolean
  /** the board types it can be, by the firmware list; empty when that doesn't know it */
  boardIds: number[]
  /** the list's name for it, "CubeOrange" */
  platform?: string | undefined
}
/** A processor started in its ROM's DFU mode. */
export interface DfuBoard { id: string; name: string }
export interface FoundBoards { ports: UsbBoard[]; dfu: DfuBoard[] }

/** A board that came while the page was open and answered as a bootloader. */
export interface BoardSeen { path: string; name: string; info: BoardInfo }

export interface FirmwareList {
  /** by release ("OFFICIAL", "BETA", "DEV") and vehicle type, the newest version */
  versions: Record<'OFFICIAL' | 'BETA' | 'DEV', Record<string, string>>
  /** ms since 1970: when the list that is used was fetched */
  fetched: number
  /** the list couldn't be fetched now and is the one from then */
  old: boolean
}
export interface FirmwareChoice {
  options: Record<Facet, string[]>
  /** the first hundred */
  firmware: FirmwareInfo[]
  total: number
}
/** The board can be unplugged and Cancel works up to and including 'look'; from 'erase' on it has no firmware until the end. */
export type InstallStep = 'download' | 'restart' | 'look' | 'erase' | 'write' | 'verify'
export interface InstallProgress extends Progress { step: InstallStep; board?: BoardInfo | undefined }
export interface FirmwareFile {
  name: string
  size: number
  kind: 'bootloader' | 'dfu'
  boardId?: number
  /** the board it was built for */
  summary?: string
  version?: string
  signed?: boolean
}
const source = z.union([z.object({ url: z.string() }), z.object({ path: z.string() })])
export type FirmwareSource = z.infer<typeof source>
const facet = z.enum(FACETS)
const path = z.object({ path: z.string() })

const canNode = z.object({ name: z.string(), major: z.number().int(), minor: z.number().int(), commit: z.string().optional() })

export interface FirmwareHistory { folder: string; /** how many are there now */ files: number; /** addresses that had none */ failed: string[] }
export const firmwareMethods = {
  /** Fetches the list, or takes the last one when it can't. */
  'firmware.list': method(z.object({})).returns<FirmwareList, Progress>(),
  /** The "Select Firmware" picker: what is left of the list, and what each filter can still be. `boardIds` keeps to these boards. */
  'firmware.choose': method(z.object({ selection: z.partialRecord(facet, z.string()), boardIds: z.array(z.number()).optional() })).returns<FirmwareChoice>(),
  /** What is on USB now. Only looks at what the system says: nothing is sent to a port. */
  'firmware.boards': method(z.object({})).returns<FoundBoards>(),
  /** Until it is cancelled: each board that is plugged in from now on is asked whether it is a bootloader, and what board it is. */
  'firmware.watch': method(z.object({})).returns<void, BoardSeen | { gone: string } | { came: string }>(),
  'firmware.inspect': method(path).returns<FirmwareFile>(),
  /**
   * Puts a firmware on a board through its bootloader. `port` is the board the user chose; without one it is the first that
   * answers as a bootloader within 30 s. `same`: also when it has that firmware already, where the answer is otherwise 'same'.
   * Cancelling works until the erasing starts.
   */
  'firmware.install': method(z.object({ source, port: z.string().optional(), same: z.boolean().default(false) }))
    .returns<{ result: 'installed' | 'same'; board: BoardInfo }, InstallProgress>(),
  /** Puts a .hex, .bin or .dfu on a processor in DFU mode. */
  'firmware.installDfu': method(z.object({ source, device: z.string() })).returns<void, InstallProgress>(),
  /** Restarts a board into its bootloader. */
  'firmware.toBootloader': method(z.object({ port: z.string() })).returns<BoardInfo | null, Progress>(),

  /** Writes a new key as <path>.pem, _private_key.dat and _public_key.dat. */
  'secure.createKey': method(path).returns<{ key: string; publicKey: string; files: string[] }>(),
  /** Reads a private key. `key` is the file, for the two below. */
  'secure.openKey': method(path).returns<{ key: string; publicKey: string }>(),
  'secure.signBootloader': method(z.object({ key: z.string(), file: z.string() })).returns<{ file: string }>(),
  'secure.signFirmware': method(z.object({ key: z.string(), file: z.string() })).returns<{ file: string }>(),
  /** TP's APJ Tool: default parameters put into a copy of a firmware. */
  /** Every firmware on TP's list, into the History folder. What is there and current is not fetched again. */
  'firmware.history': method(z.object({})).returns<FirmwareHistory, Progress>(),
  'firmware.setDefaults': method(z.object({ firmware: z.string(), params: z.string() })).returns<{ file: string; /** it was signed, and isn't any more */ unsigned: boolean }>(),
  /** The CubeID's newest firmware, or a file's. */
  /** A newer firmware than a CAN node has, by the list of firmware; null when there is none. */
  'firmware.canNewer': method(canNode).returns<{ version: string } | null>(),
  /** The newest official firmware of a vehicle's type when it is newer than its version string says it runs; null when not. TP MainV2 doConnect. */
  'firmware.newer': method(z.object({ versionString: z.string() })).returns<NewerFirmware | null>(),
  /** The newest firmware for a CAN node, or a file's: null when there is none. */
  'firmware.canFile': method(z.union([canNode.extend({ hardware: z.string().regex(/^\d+\.\d+$/), beta: z.boolean() }), z.object({ path: z.string() })])).returns<{ name: string; data: Uint8Array } | null, Progress>(),
  /** The firmware for a SiK or RFD radio (its ATI2 number), downloaded, or a file's. */
  'firmware.radio': method(z.union([z.object({ board: z.number().int(), beta: z.boolean() }), z.object({ path: z.string() })])).returns<{ name: string; data: Uint8Array }, Progress>(),
  'firmware.cubeId': method(z.object({ path: z.string().optional() })).returns<{ name: string; data: Uint8Array }, Progress>(),
} as const
export interface FirmwareEvents {
  /** a board is being flashed: nothing else may open ports meanwhile */
  firmwareBusy: boolean
}
