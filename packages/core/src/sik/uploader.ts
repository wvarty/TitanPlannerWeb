/** Writes firmware through the SiK bootloader, and reads it back. TP Radio/Uploader.cs; the radio's side is in ArduPilot/SiK Firmware/bootloader. */
import { isKnownBoard } from './boards.ts'
import type { HexImage } from './ihex.ts'
import type { BytePort } from './port.ts'

export const Code = {
  OK: 0x10, FAILED: 0x11, INSYNC: 0x12, EOC: 0x20, GET_SYNC: 0x21, GET_DEVICE: 0x22, CHIP_ERASE: 0x23, LOAD_ADDRESS: 0x24,
  PROG_FLASH: 0x25, READ_FLASH: 0x26, PROG_MULTI: 0x27, READ_MULTI: 0x28, REBOOT: 0x30,
} as const
/** the most a PROG_MULTI takes, and a READ_MULTI gives */
const PROG_MAX = 32
const READ_MAX = 255
/** longer than erasing the whole chip takes */
const TIMEOUT = 2000

export class SikBootloader {
  readonly #port: BytePort
  constructor(port: BytePort) {
    this.#port = port
  }

  async #byte(): Promise<number> {
    const b = await this.#port.read(TIMEOUT)
    if (b === undefined) throw new Error("The radio's bootloader stopped answering.")
    return b
  }
  async #answered(): Promise<void> {
    if ((await this.#byte()) !== Code.INSYNC) throw new Error("The radio's bootloader lost its place.")
    if ((await this.#byte()) !== Code.OK) throw new Error("The radio's bootloader refused a step.")
  }
  #send(...bytes: number[]): Promise<void> {
    return this.#port.write(Uint8Array.from([...bytes, Code.EOC]))
  }

  async #trySync(): Promise<boolean> {
    this.#port.discard()
    await this.#send(Code.GET_SYNC)
    return (await this.#port.read(TIMEOUT)) === Code.INSYNC && (await this.#port.read(TIMEOUT)) === Code.OK
  }
  async sync(): Promise<void> {
    for (let i = 0; i < 4; i++) if (await this.#trySync()) return
    throw new Error("The radio's bootloader doesn't answer.")
  }
  /** Which radio this is, and its band. TP getDevice and checkDevice. */
  async device(): Promise<{ board: number; frequency: number }> {
    await this.#send(Code.GET_DEVICE)
    const board = await this.#byte()
    const frequency = await this.#byte()
    await this.#answered()
    return { board, frequency }
  }
  async reboot(): Promise<void> {
    await this.#port.write(Uint8Array.of(Code.REBOOT))
  }

  async #address(address: number, banked: boolean): Promise<void> {
    await this.#send(Code.LOAD_ADDRESS, address & 0xff, (address >> 8) & 0xff, ...(banked ? [(address >> 16) & 0xff] : []))
    await this.#answered()
  }
  /** Erases the radio, writes the image, reads it back, and starts it. `progress` is 0 to 1. Once it has begun it must not be stopped. */
  async program(image: HexImage, progress: (done: number) => void = () => {}): Promise<void> {
    progress(0)
    await this.sync()
    const { board } = await this.device()
    if (!isKnownBoard(board)) throw new Error(`The radio is of a kind that isn't known: ${board}. Nothing was written.`)
    // boards from 0x80 on have more flash than 16 bits reach
    const banked = (board & 0x80) !== 0
    if (image.banked && !banked) throw new Error("This firmware is too big for this radio. Nothing was written.")

    await this.#send(Code.CHIP_ERASE)
    await this.#port.sleep(2000)
    await this.#answered()

    const total = 2 * image.blocks.reduce((n, b) => n + b.data.length, 0)
    let done = 0
    for (const { address, data } of image.blocks) {
      await this.#address(address, banked)
      for (let i = 0; i < data.length; i += PROG_MAX) {
        const part = data.subarray(i, i + PROG_MAX)
        await this.#send(Code.PROG_MULTI, part.length, ...part)
        await this.#answered()
        progress((done += part.length) / total)
      }
    }
    for (const { address, data } of image.blocks) {
      await this.#address(address, banked)
      for (let i = 0; i < data.length; i += READ_MAX) {
        const part = data.subarray(i, i + READ_MAX)
        await this.#send(Code.READ_MULTI, part.length)
        for (const b of part) if ((await this.#byte()) !== b) throw new Error('The radio has other firmware than was written to it.')
        await this.#answered()
        progress((done += part.length) / total)
      }
    }
    await this.reboot()
  }
}
