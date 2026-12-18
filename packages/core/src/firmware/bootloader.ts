/**
 * The bootloader of PX4 and ArduPilot boards. TP ExtLibs/px4uploader/Uploader.cs; ArduPilot Tools/AP_Bootloader/bl_protocol.cpp
 * and Tools/scripts/uploader.py.
 *
 * A command is its code, its arguments and EOC; the answer is the data asked for, INSYNC, and OK or what was wrong.
 */
import { hex, concat, u32, view } from './bytes.ts'
import { crc32Small } from './crc.ts'
import type { Apj } from './apj.ts'
import type { BytePort } from './port.ts'

const CODE = {
  ok: 0x10, failed: 0x11, insync: 0x12, invalid: 0x13, badSilicon: 0x14, eoc: 0x20,
  getSync: 0x21, getDevice: 0x22, chipErase: 0x23, chipVerify: 0x24, progMulti: 0x27, readMulti: 0x28, getCrc: 0x29, getSerial: 0x2b, getChip: 0x2c, getChipText: 0x2e,
  reboot: 0x30, extErase: 0x34, extProgMulti: 0x35, extGetCrc: 0x37,
} as const
const INFO = { revision: 1, boardId: 2, boardRevision: 3, flashSize: 4, externalSize: 6 } as const
const REVISIONS = { min: 2, max: 20 }
/** the protocol's most is 255, in words of 4 */
const CHUNK = 252

const ANSWER = 1000
const SYNC = 250
const ERASE = 20_000
/** A checksum of 2 MB takes a slow board more than a second; TP gives it one. */
const CHECKSUM = 10_000
const EXTERNAL = 30_000

export interface BoardInfo {
  /** the bootloader's protocol */
  revision: number
  boardId: number
  boardRevision: number
  /** bytes of flash the firmware can have */
  flashSize: number
  /** of the board's external flash; 0 when it has none */
  externalSize: number
  /** "STM32H7[4|5]x,V": the processor */
  chip: string
  /** its 12-byte id, in hex */
  serial: string
}

export type UploadStep = 'erase' | 'write' | 'verify'
export interface UploadProgress { step: UploadStep; percent: number; external: boolean }

export class BootloaderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BootloaderError'
  }
}
/** Why this firmware can't go on this board; undefined when it can. */
export function unsuitable(board: BoardInfo, fw: Pick<Apj, 'boardId' | 'image' | 'external'>): string | undefined {
  // TP's one exception: an AUAV X2.1 takes the Pixhawk's
  if (board.boardId !== fw.boardId && !(board.boardId === 33 && fw.boardId === 9)) return `This firmware is for board type ${fw.boardId}, and the board is type ${board.boardId}.`
  if (board.flashSize !== 0 && fw.image.length > board.flashSize) return `The firmware is too large for this board: ${fw.image.length} bytes, and it has room for ${board.flashSize}.`
  if (fw.external.length > 0 && board.externalSize === 0) return 'This firmware needs external flash, and the board has none.'
  if (fw.external.length > board.externalSize) return `The firmware is too large for the board's external flash: ${fw.external.length} bytes, and it has room for ${board.externalSize}.`
  if (fw.image.length === 0 && fw.external.length === 0) return 'The firmware file is empty.'
  return undefined
}

const EMPTY = Uint8Array.of(0xff, 0xff, 0xff, 0xff)
/** The checksum of all its flash once this image is on it: what comes after the image is erased. */
export function flashCrc(image: Uint8Array, flashSize: number): number {
  let c = crc32Small(image)
  for (let i = image.length; i < flashSize; i += 4) c = crc32Small(EMPTY, c)
  return c
}

export class Bootloader {
  readonly #port: BytePort
  #board: BoardInfo | undefined
  constructor(port: BytePort) {
    this.#port = port
  }
  get board(): BoardInfo {
    if (!this.#board) throw new Error('Not identified')
    return this.#board
  }

  #send(...bytes: (number | Uint8Array)[]): Promise<void> {
    return this.#port.write(concat(...bytes.map((b) => (typeof b === 'number' ? Uint8Array.of(b) : b)), Uint8Array.of(CODE.eoc)))
  }
  async #sync(timeout = ANSWER): Promise<void> {
    const insync = (await this.#port.read(1, timeout))[0]!
    if (insync !== CODE.insync) throw new BootloaderError(`The bootloader answered ${insync.toString(16)} where it should say it is in sync.`)
    const code = (await this.#port.read(1, ANSWER))[0]!
    if (code === CODE.ok) return
    throw new BootloaderError(code === CODE.invalid ? "The bootloader doesn't take that command." : code === CODE.failed ? 'The bootloader says it failed.'
      : code === CODE.badSilicon ? "The board's processor is a revision this firmware can't use all the flash of." : `The bootloader answered ${code.toString(16)} where it should say OK.`)
  }
  async #word(timeout = ANSWER): Promise<number> {
    const d = await this.#port.read(4, timeout)
    if (d[0] === CODE.insync && d[1] === CODE.invalid) throw new BootloaderError("The bootloader doesn't take that command.")
    return view(d).getUint32(0, true)
  }
  async #ask(timeout: number, ...command: (number | Uint8Array)[]): Promise<number> {
    await this.#send(...command)
    const w = await this.#word(timeout)
    await this.#sync()
    return w
  }
  async #resync(timeout = ANSWER): Promise<void> {
    this.#port.discard()
    await this.#send(CODE.getSync)
    await this.#sync(timeout)
  }
  /** Some are refused by older bootloaders, which leaves two bytes where four were awaited. */
  async #optional<T>(get: () => Promise<T>, otherwise: T): Promise<T> {
    try {
      return await get()
    } catch {
      await this.#resync()
      return otherwise
    }
  }

  /** Says what the board is. It fails in a moment on a port that has no bootloader on it. */
  async identify(): Promise<BoardInfo> {
    await this.#resync(SYNC)
    const revision = await this.#ask(SYNC, CODE.getDevice, INFO.revision)
    if (revision < REVISIONS.min || revision > REVISIONS.max) throw new BootloaderError(`The bootloader speaks protocol ${revision}, which this program doesn't know.`)
    const boardId = await this.#ask(ANSWER, CODE.getDevice, INFO.boardId)
    const boardRevision = await this.#ask(ANSWER, CODE.getDevice, INFO.boardRevision)
    const flashSize = await this.#ask(ANSWER, CODE.getDevice, INFO.flashSize)
    let [chip, serial, externalSize] = ['', '', 0]
    if (revision >= 5) {
      chip = await this.#optional(async () => {
        await this.#ask(SYNC, CODE.getChip)
        await this.#send(CODE.getChipText)
        const length = await this.#word(SYNC)
        const d = await this.#port.read(Math.min(length, 256), ANSWER)
        await this.#sync()
        // "STM32F76x,Z" with zeros after it
        return String.fromCharCode(...d).replace(/\0.*$/s, '')
      }, '')
      serial = await this.#optional(async () => {
        const words: Uint8Array[] = []
        for (const at of [0, 4, 8]) {
          await this.#send(CODE.getSerial, u32(at))
          words.push((await this.#port.read(4, SYNC)).reverse())
          await this.#sync()
        }
        return hex(concat(...words))
      }, '')
      externalSize = await this.#optional(() => this.#ask(SYNC, CODE.getDevice, INFO.externalSize), 0)
    }
    this.#board = { revision, boardId, boardRevision, flashSize, externalSize, chip, serial }
    return this.#board
  }

  async #flashMatches(fw: Apj): Promise<boolean> {
    return (await this.#ask(CHECKSUM, CODE.getCrc)) === flashCrc(fw.image, this.board.flashSize)
  }
  async #externalMatches(fw: Apj): Promise<boolean> {
    return (await this.#ask(EXTERNAL, CODE.extGetCrc, u32(fw.external.length))) === crc32Small(fw.external)
  }
  /** Whether the board has this very firmware already. Revision 2 has no way to tell. */
  async hasSame(fw: Apj): Promise<boolean> {
    if (this.board.revision < 3) return false
    await this.#resync()
    if (this.board.flashSize > 0 && !(await this.#flashMatches(fw))) return false
    return fw.external.length === 0 || this.board.externalSize === 0 || await this.#externalMatches(fw)
  }

  /**
   * Erases, writes and verifies. Once the erasing has started there is no firmware on the board until it ends well; a board
   * that is stopped or unplugged waits in its bootloader, and takes another upload.
   */
  async upload(fw: Apj, progress: (p: UploadProgress) => void = () => {}): Promise<void> {
    const why = unsuitable(this.board, fw)
    if (why) throw new BootloaderError(why)
    // the processor's own first: should the board lose power while the external flash is written, it then stays in the bootloader
    if (fw.image.length > 0) await this.#erase(progress)
    if (fw.external.length > 0) {
      await this.#eraseExternal(fw.external.length, progress)
      await this.#program(fw.external, CODE.extProgMulti, true, progress)
      progress({ step: 'verify', percent: -1, external: true })
      if (!(await this.#externalMatches(fw))) throw new BootloaderError('What is on the external flash is not what was written.')
    }
    if (fw.image.length > 0) {
      await this.#program(fw.image, CODE.progMulti, false, progress)
      progress({ step: 'verify', percent: -1, external: false })
      const good = this.board.revision === 2 ? await this.#compare(fw.image, progress) : await this.#flashMatches(fw)
      if (!good) throw new BootloaderError('What is on the board is not what was written.')
    }
    await this.reboot()
  }
  /** A bootloader ignores an erase until it has been asked for its sync, revision, board and flash size since it started. */
  async #beforeErase(): Promise<void> {
    await this.#resync()
    for (const i of [INFO.revision, INFO.boardId, INFO.flashSize]) await this.#ask(ANSWER, CODE.getDevice, i)
  }
  async #erase(progress: (p: UploadProgress) => void): Promise<void> {
    await this.#beforeErase()
    progress({ step: 'erase', percent: -1, external: false })
    await this.#send(CODE.chipErase)
    await this.#sync(ERASE)
  }
  async #eraseExternal(size: number, progress: (p: UploadProgress) => void): Promise<void> {
    await this.#beforeErase()
    progress({ step: 'erase', percent: 0, external: true })
    await this.#send(CODE.extErase, u32(size))
    await this.#sync()
    // then a byte now and then with the percentage, and the answer. INSYNC is 18 as a percentage is.
    for (let last = 0, b; ; last = b) {
      b = (await this.#port.read(1, ERASE))[0]!
      if (b === CODE.insync && last >= 90) break
      if (b === CODE.failed && last === CODE.insync) throw new BootloaderError("The bootloader couldn't erase the external flash.")
      if (b !== last && b <= 100) progress({ step: 'erase', percent: b, external: true })
    }
    const end = (await this.#port.read(1, ANSWER))[0]!
    if (end !== CODE.ok) throw new BootloaderError("The bootloader couldn't erase the external flash.")
  }
  async #program(image: Uint8Array, code: number, external: boolean, progress: (p: UploadProgress) => void): Promise<void> {
    for (let at = 0; at < image.length; at += CHUNK) {
      progress({ step: 'write', percent: (at / image.length) * 100, external })
      const part = image.subarray(at, at + CHUNK)
      await this.#send(code, part.length, part)
      await this.#sync()
    }
    progress({ step: 'write', percent: 100, external })
  }
  /** Revision 2 gives the flash back instead of its checksum. */
  async #compare(image: Uint8Array, progress: (p: UploadProgress) => void): Promise<boolean> {
    await this.#send(CODE.chipVerify)
    await this.#sync()
    for (let at = 0; at < image.length; at += CHUNK) {
      const part = image.subarray(at, at + CHUNK)
      await this.#send(CODE.readMulti, part.length)
      const got = await this.#port.read(part.length, ANSWER)
      if (got.some((b, i) => b !== part[i])) return false
      await this.#sync()
      progress({ step: 'verify', percent: ((at + part.length) / image.length) * 100, external: false })
    }
    return true
  }
  /**
   * Starts the firmware. Its first words are only written now, so that one that was cut short never starts; TP doesn't
   * look whether that worked. Boards leave USB at once, so there may be no answer.
   */
  async reboot(): Promise<void> {
    try {
      await this.#send(CODE.reboot)
      await this.#sync()
    } catch (e) {
      if (e instanceof BootloaderError) throw e
    }
  }
}
