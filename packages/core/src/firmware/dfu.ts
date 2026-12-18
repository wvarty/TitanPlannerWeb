/**
 * DfuSe, what the ROM of an STM32 speaks over USB: ST AN3156, and UM0391 for .dfu files. TP ExtLibs/Utilities/DFU.cs, with the
 * DeviceProgramming library.
 */
import { concat, u32, view } from './bytes.ts'
import { crc32 } from './crc.ts'
import { merge, type Segment } from './hex.ts'

/** Class requests to the DFU interface. */
export interface DfuPort {
  out(request: number, value: number, data?: Uint8Array): Promise<void>
  in(request: number, value: number, length: number): Promise<Uint8Array>
}
const REQUEST = { dnload: 1, getStatus: 3, clearStatus: 4, abort: 6 } as const
const STATE = { idle: 2, dnloadSync: 3, dnloadBusy: 4, dnloadIdle: 5, manifest: 7, error: 10 } as const
const ERRORS: Record<number, string> = {
  1: "the file isn't for this board", 2: "the file doesn't pass its check", 3: "it can't write its memory", 4: "it couldn't erase its memory", 5: "its memory isn't empty after erasing",
  6: "it couldn't write its memory", 7: "what it wrote isn't what it got", 8: 'the address is outside its memory', 9: 'the file was cut short', 10: "its firmware is damaged: it can't start",
  11: 'its memory is protected against reading or writing', 13: 'it lost power', 14: "it doesn't know why", 15: "it didn't expect that request",
}

export interface Sector { address: number; size: number; erasable: boolean; writable: boolean }
/** An interface's name says what memory it has: "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg". */
export function parseMemory(name: string): Sector[] {
  const out: Sector[] = []
  const [, ...parts] = name.split('/')
  for (let i = 0; i + 1 < parts.length; i += 2) {
    let address = Number(parts[i])
    if (!Number.isInteger(address)) return []
    for (const block of parts[i + 1]!.split(',')) {
      const m = /^\s*(\d+)\*(\d+)([ KM])([a-g])\s*$/.exec(block)
      if (!m) return []
      const size = Number(m[2]) * (m[3] === 'K' ? 1024 : m[3] === 'M' ? 1024 * 1024 : 1)
      const access = m[4]!.charCodeAt(0) - 96
      for (let n = Number(m[1]); n > 0; n--) {
        out.push({ address, size, erasable: (access & 2) !== 0, writable: (access & 4) !== 0 })
        address += size
      }
    }
  }
  return out
}

export interface DfuFile { vendorId: number; productId: number; segments: Segment[] }
export function parseDfu(d: Uint8Array): DfuFile {
  const v = view(d)
  const text = (at: number, n: number) => String.fromCharCode(...d.subarray(at, at + n))
  // the checksum isn't inverted at its end, and leaves itself out
  if (d.length < 27 || text(d.length - 8, 3) !== 'UFD' || (~crc32(d.subarray(0, -4)) >>> 0) !== v.getUint32(d.length - 4, true)) throw new Error('The DFU file is damaged.')
  if (text(0, 5) !== 'DfuSe') throw new Error("This DFU file doesn't say where in the board's memory it goes.")
  const segments: Segment[] = []
  let at = 11
  for (let t = d[10]!; t > 0; t--) {
    if (at + 274 > d.length || text(at, 6) !== 'Target') throw new Error('The DFU file is damaged.')
    // the others are the option bytes and the one-time memory, which firmware never goes to
    const flash = d[at + 6] === 0
    const elements = v.getUint32(at + 270, true)
    at += 274
    for (let e = 0; e < elements; e++) {
      const [address, size] = at + 8 <= d.length ? [v.getUint32(at, true), v.getUint32(at + 4, true)] : [0, Infinity]
      at += 8
      if (at + size > d.length - 16) throw new Error('The DFU file is damaged.')
      if (flash) segments.push({ address, data: d.slice(at, at + size) })
      at += size
    }
  }
  if (segments.length === 0) throw new Error('The DFU file is empty.')
  return { vendorId: v.getUint16(d.length - 12, true), productId: v.getUint16(d.length - 14, true), segments: merge(segments) }
}

export interface DfuProgress { step: 'erase' | 'write'; percent: number }
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const LONGEST = 60_000

export class DfuDevice {
  readonly #port: DfuPort
  readonly #sectors: Sector[]
  readonly #block: number
  /** `block`: the most it takes at once, wTransferSize of its DFU descriptor. */
  constructor(port: DfuPort, sectors: Sector[], block = 2048) {
    this.#port = port
    this.#sectors = sectors
    this.#block = block
  }

  async #status(): Promise<{ status: number; wait: number; state: number }> {
    const d = await this.#port.in(REQUEST.getStatus, 0, 6)
    if (d.length < 6) throw new Error("The board didn't say how it is doing.")
    return { status: d[0]!, wait: d[1]! | (d[2]! << 8) | (d[3]! << 16), state: d[4]! }
  }
  /** Sends a command or a block and waits until it is done. Asking for the status is what starts it. */
  async #download(block: number, data: Uint8Array): Promise<void> {
    await this.#port.out(REQUEST.dnload, block, data)
    const end = performance.now() + LONGEST
    let s = await this.#status()
    while ((s.state === STATE.dnloadBusy || s.state === STATE.dnloadSync) && performance.now() < end) {
      await sleep(s.wait)
      s = await this.#status()
    }
    if (s.status !== 0 || s.state !== STATE.dnloadIdle) throw new Error(`The board stopped: ${ERRORS[s.status] ?? `it is in state ${s.state}`}.`)
  }
  #address = (address: number) => this.#download(0, concat(Uint8Array.of(0x21), u32(address)))

  async #toIdle(): Promise<void> {
    const s = await this.#status()
    if (s.state === STATE.error) await this.#port.out(REQUEST.clearStatus, 0)
    else if (s.state !== STATE.idle) await this.#port.out(REQUEST.abort, 0)
    else return
    if ((await this.#status()).state !== STATE.idle) throw new Error("The board isn't ready for new firmware. Unplug it, start it in DFU mode again and try once more.")
  }

  /** Why it can't take this; undefined when it can. */
  refusal(segments: readonly Segment[]): string | undefined {
    if (this.#sectors.length === 0) return "The board doesn't say what memory it has."
    for (const s of segments) {
      for (let at = s.address; at < s.address + s.data.length;) {
        const sector = this.#sectorAt(at)
        if (!sector?.writable) return `The file has something for address 0x${at.toString(16).toUpperCase()}, where this board has no flash.`
        at = sector.address + sector.size
      }
    }
    return undefined
  }
  #sectorAt = (address: number) => this.#sectors.find((s) => address >= s.address && address < s.address + s.size)

  /** Erases the sectors the file needs, writes it, and starts it. */
  async flash(segments: readonly Segment[], progress: (p: DfuProgress) => void = () => {}): Promise<void> {
    const why = this.refusal(segments)
    if (why) throw new Error(why)
    await this.#toIdle()
    const erase = this.#sectors.filter((x) => x.erasable && segments.some((s) => s.address < x.address + x.size && s.address + s.data.length > x.address))
    for (const [i, s] of erase.entries()) {
      progress({ step: 'erase', percent: (i / erase.length) * 100 })
      await this.#download(0, concat(Uint8Array.of(0x41), u32(s.address)))
    }
    const total = segments.reduce((n, s) => n + s.data.length, 0)
    let done = 0
    for (const s of segments) {
      // a block goes to the address plus its number, from 2, times the size of a block: the number has 16 bits
      const most = 0xfffd * this.#block
      for (let at = 0; at < s.data.length; at += this.#block) {
        if (at % most === 0) await this.#address(s.address + at)
        progress({ step: 'write', percent: (done / total) * 100 })
        const part = s.data.subarray(at, at + this.#block)
        await this.#download(2 + (at % most) / this.#block, part)
        done += part.length
      }
    }
    progress({ step: 'write', percent: 100 })
    await this.#leave(segments[0]!.address)
  }
  /** An empty block makes it start the firmware, and leave USB without an answer. */
  async #leave(address: number): Promise<void> {
    await this.#address(address)
    try {
      await this.#port.out(REQUEST.dnload, 0)
      await this.#status()
    } catch {
      // gone already
    }
  }
}

export interface DfuInterface { number: number; alternate: number; /** index of its name */ name: number; transferSize: number }
/** The DFU interfaces in a configuration descriptor: USB DFU 1.1, 4.1.3 and 4.2. */
export function dfuInterfaces(configuration: Uint8Array): DfuInterface[] {
  const out: DfuInterface[] = []
  let size = 0
  for (let at = 0; at + 2 <= configuration.length && configuration[at]! >= 2; at += configuration[at]!) {
    const d = configuration.subarray(at, at + configuration[at]!)
    // an interface of class 0xFE, subclass 1, protocol 2: in DFU mode
    if (d[1] === 4 && d.length >= 9 && d[5] === 0xfe && d[6] === 1 && d[7] === 2) out.push({ number: d[2]!, alternate: d[3]!, name: d[8]!, transferSize: 0 })
    if (d[1] === 0x21 && d.length >= 7) size = d[5]! | (d[6]! << 8)
  }
  return out.map((i) => ({ ...i, transferSize: size || 1024 }))
}
