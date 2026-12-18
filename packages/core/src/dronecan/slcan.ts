/**
 * CAN frames as lines of text over a serial port, or whatever else carries bytes. TP DroneCAN.cs StartSLCAN, ReadMessageSLCAN,
 * PackageMessageSLCAN.
 */
import type { Transport } from '../link/transport.ts'
import { Emitter } from '../util/event.ts'
import { dlcToLength, lengthToDlc, type CanBus, type CanFrame } from './frame.ts'

const hex = (n: number, digits: number) => n.toString(16).toUpperCase().padStart(digits, '0')

/** Without the '\r' that ends it. */
export const frameLine = ({ id, data, fd }: CanFrame): string =>
  `${fd ? 'B' : 'T'}${hex(id, 8)}${hex(lengthToDlc(data.length), 1)}${[...data].map((b) => hex(b, 2)).join('')}`

/** Undefined for a line that isn't a frame of DroneCAN's, which all have 29 bit ids. What follows the data is a time. */
export function parseLine(line: string): CanFrame | undefined {
  const [, kind, id, dlc, rest] = /^([TDB])([0-9a-f]{8})([0-9a-f])([0-9a-f]*)/i.exec(line) ?? []
  if (kind === undefined || id === undefined || dlc === undefined || rest === undefined) return undefined
  const length = dlcToLength(parseInt(dlc, 16))
  if (rest.length < length * 2 || (kind === 'T' && length > 8)) return undefined
  return { id: parseInt(id, 16), fd: kind !== 'T', data: Uint8Array.from({ length }, (_, i) => parseInt(rest.slice(i * 2, i * 2 + 2), 16)) }
}

/** A CAN bus behind an SLCAN adapter, which an autopilot's USB port can be too. */
export class SlcanBus implements CanBus {
  #transport: Transport
  #frame = new Emitter<CanFrame>()
  #line = ''
  #answer: (() => void) | undefined
  #off: () => void
  readonly onFrame = this.#frame.event
  /** whether it answered any of the commands that open it */
  answered = false

  /** `transport` is open already. */
  constructor(transport: Transport) {
    this.#transport = transport
    this.#off = transport.onData((data) => {
      for (const b of data) {
        if (b === 13 || b === 7) {
          const line = this.#line
          this.#line = ''
          const frame = parseLine(line)
          if (frame) this.#frame.emit(frame)
          // "Z" and "z" only say a frame went out
          else if (!/^z/i.test(line)) this.#answer?.()
        } else if (this.#line.length < 200) this.#line += String.fromCharCode(b)
      }
    })
  }
  async #command(text: string, ms = 1100): Promise<void> {
    const answered = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ms)
      this.#answer = () => {
        clearTimeout(timer)
        resolve(true)
      }
    })
    await this.#write(text)
    if (await answered) this.answered = true
    this.#answer = undefined
  }
  #write = (line: string) => this.#transport.write(new TextEncoder().encode(`${line}\r`))

  async open(signal?: AbortSignal): Promise<void> {
    await this.#write('\r\r')
    // what was on its way from before
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    this.#line = ''
    // close, 1 Mbit, serial number, version, open, status. TP sends the speed as the byte 8, which adapters refuse; it is the digit.
    for (const command of ['C', 'S8', 'N', 'V', 'O', 'F']) {
      signal?.throwIfAborted()
      await this.#command(command)
    }
  }
  send(frame: CanFrame): void {
    // a port that fails closes, and its state says so
    this.#write(frameLine(frame)).catch(() => {})
  }
  /** `exit`: it goes back to what it was before SLCAN, MAVLink on an autopilot. */
  async close(exit: boolean): Promise<void> {
    if (exit) await this.#write('C').catch(() => {})
    this.#off()
  }
}
