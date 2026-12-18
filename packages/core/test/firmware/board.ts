/** A board in its bootloader, written from ArduPilot's Tools/AP_Bootloader/bl_protocol.cpp: the same checks, in the same order. */
import { crc32Small } from '../../src/firmware/crc.ts'
import { ByteQueue, type BytePort } from '../../src/firmware/port.ts'

const [OK, FAILED, INSYNC, INVALID, EOC] = [0x10, 0x11, 0x12, 0x13, 0x20]
export interface BoardOptions { revision?: number; boardId?: number; flash?: number; external?: number; /** a byte of flash that doesn't take what is written */ bad?: number; chip?: string }

export class FakeBoard {
  readonly o: Required<BoardOptions>
  flash: Uint8Array
  external: Uint8Array
  booted = false
  log: string[] = []
  #first = new Uint8Array(32).fill(0xff)
  #asked = new Set<number>()
  #synced = false
  #erased = false
  #at = 0
  #read = 0
  #extAt = 0
  #in: number[] = []
  readonly #out: (d: Uint8Array) => void

  constructor(out: (d: Uint8Array) => void, o: BoardOptions = {}) {
    this.o = { revision: 5, boardId: 1063, flash: 64 * 1024, external: 0, bad: -1, chip: 'STM32H7[4|5]x,V', ...o }
    this.flash = new Uint8Array(this.o.flash).fill(0x5a)
    this.external = new Uint8Array(this.o.external).fill(0x5a)
    this.#out = out
  }
  receive(d: Uint8Array): void {
    this.#in.push(...d)
    while (!this.booted && this.#in.length > 0 && this.#command()) { /* the next one */ }
  }
  #say(...b: number[]): void {
    this.#out(Uint8Array.from(b))
  }
  #word(n: number): void {
    this.#say(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24)
  }
  /** False when the rest of it hasn't come. */
  #command(): boolean {
    const b = this.#in
    const code = b[0]!
    const args = { 0x22: 1, 0x2b: 4, 0x34: 4, 0x37: 4, 0x28: 1 }[code] ?? 0
    const long = code === 0x27 || code === 0x35
    if (long && b.length < 2) return false
    const length = long ? b[1]! + 3 : args + 2
    if (b.length < length) return false
    const c = b.splice(0, length)
    if (c.at(-1) !== EOC) {
      this.#say(INSYNC, INVALID)
      return true
    }
    const u32 = () => (c[1]! | (c[2]! << 8) | (c[3]! << 16) | (c[4]! << 24)) >>> 0
    const r = this.#run(code, c, u32)
    if (r !== undefined) this.#say(INSYNC, r)
    return true
  }
  #run(code: number, c: number[], u32: () => number): number | undefined {
    const ready = this.#synced && [1, 2, 4].every((i) => this.#asked.has(i))
    switch (code) {
      case 0x21: this.#synced = true; return OK
      case 0x22: {
        const i = c[1]!
        const v = { 1: this.o.revision, 2: this.o.boardId, 3: 0, 4: this.o.flash, 6: this.o.external }[i]
        if (v === undefined || (i === 6 && this.o.revision < 5)) return INVALID
        this.#read = 0
        this.#asked.add(i)
        this.#word(v)
        return OK
      }
      case 0x23:
        if (!ready) return INVALID
        this.log.push('erase')
        this.flash.fill(0xff)
        this.#erased = true
        this.#at = 0
        return OK
      case 0x24: return OK
      case 0x27: {
        const data = Uint8Array.from(c.slice(2, -1))
        if (!ready || !this.#erased || data.length % 4 !== 0 || this.#at + data.length > this.o.flash) return INVALID
        // the first words wait until the board is told to start
        for (const [i, v] of data.entries()) {
          if (this.#at + i < 32 && this.o.revision > 2) this.#first[this.#at + i] = v
          else this.flash[this.#at + i] = this.#at + i === this.o.bad ? 0 : v
        }
        this.#at += data.length
        return OK
      }
      case 0x28: {
        if (this.#read + c[1]! > this.o.flash) return INVALID
        this.#say(...this.flash.subarray(this.#read, this.#read + c[1]!))
        this.#read += c[1]!
        return OK
      }
      case 0x29: {
        if (this.o.revision < 3) return INVALID
        const all = this.flash.slice()
        if (this.#first[0] !== 0xff) all.set(this.#first)
        this.#word(crc32Small(all))
        return OK
      }
      case 0x2b: this.#word(0x11223300 + u32()); return this.o.revision < 5 ? INVALID : OK
      case 0x2c: this.#word(0x450); return OK
      case 0x2e: this.#word(20); this.#say(...Array.from({ length: 20 }, (_, i) => this.o.chip.charCodeAt(i) || 0)); return OK
      case 0x30:
        if (this.#first[0] !== 0xff) this.flash.set(this.#first)
        this.booted = true
        this.log.push('boot')
        return OK
      case 0x34:
        if (!ready || this.o.external === 0 || u32() > this.o.external) return INVALID
        this.log.push('erase external')
        this.#say(INSYNC, OK, 0)
        this.external.fill(0xff)
        for (let i = 0; i < 100; i++) this.#say(i)
        this.#say(100)
        return OK
      case 0x35: {
        const data = c.slice(2, -1)
        if (this.o.external === 0 || this.#extAt + data.length > this.o.external) return INVALID
        this.external.set(data, this.#extAt)
        this.#extAt += data.length
        return OK
      }
      case 0x37:
        if (this.o.external === 0) return INVALID
        this.#word(crc32Small(this.external.subarray(0, u32())))
        return OK
      default: return INVALID
    }
  }
}
export { FAILED }

/** The board at the other end of a port, with no wire between. */
export function boardOn(o: BoardOptions = {}): { board: FakeBoard; port: BytePort; unplug: () => void } {
  const queue = new ByteQueue()
  const board = new FakeBoard((d) => queueMicrotask(() => queue.push(d)), o)
  let there = true
  return {
    board,
    port: {
      write: (d) => {
        if (!there) return Promise.reject(new Error('gone'))
        board.receive(d)
        return Promise.resolve()
      },
      read: (n, t) => queue.read(n, t), discard: () => queue.discard(),
    },
    unplug: () => {
      there = false
      queue.close(new Error('The board was unplugged.'))
    },
  }
}
