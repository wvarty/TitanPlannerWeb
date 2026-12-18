import { expect, it } from 'vitest'
import { ascii, concat, u32 } from '../../src/firmware/bytes.ts'
import { crc32 } from '../../src/firmware/crc.ts'
import { DfuDevice, parseDfu, parseMemory, type DfuPort } from '../../src/firmware/dfu.ts'
import { noise } from './image.ts'

const MEMORY = '@Internal Flash  /0x08000000/04*016Kg,01*064Kg,03*128Kg'
/** An STM32's ROM as AN3156 has it: a command is carried out when its status is asked for. */
class Rom implements DfuPort {
  flash = new Uint8Array(512 * 1024).fill(0x5a)
  erased: number[] = []
  started: number | undefined
  #state = 10
  #status = 14
  #pointer = 0
  #todo: (() => void) | undefined
  out(request: number, value: number, data = new Uint8Array()): Promise<void> {
    if (request === 4 && this.#state === 10) [this.#state, this.#status] = [2, 0]
    else if (request === 6) this.#state = 2
    else if (request === 1 && data.length === 0) [this.started, this.#state] = [this.#pointer, 7]
    else if (request === 1 && (this.#state === 2 || this.#state === 5)) {
      this.#state = 3
      const address = data.length === 5 ? new DataView(data.buffer, data.byteOffset).getUint32(1, true) : 0
      if (value === 0 && data[0] === 0x21) this.#todo = () => (this.#pointer = address)
      else if (value === 0 && data[0] === 0x41) this.#todo = () => {
        const s = parseMemory(MEMORY).find((x) => x.address === address)!
        this.erased.push(address)
        this.flash.fill(0xff, address - 0x08000000, address - 0x08000000 + s.size)
      }
      else if (value >= 2) this.#todo = () => {
        const at = this.#pointer + (value - 2) * 1024 - 0x08000000
        if (this.flash.subarray(at, at + data.length).some((b) => b !== 0xff)) [this.#state, this.#status] = [10, 6]
        else this.flash.set(data, at)
      }
    } else throw new Error('stall')
    return Promise.resolve()
  }
  in(): Promise<Uint8Array> {
    if (this.started !== undefined) return Promise.reject(new Error('gone'))
    if (this.#state === 3) {
      this.#state = 4
      this.#todo!()
      return Promise.resolve(Uint8Array.of(this.#status, 1, 0, 0, this.#state, 0))
    }
    if (this.#state === 4) this.#state = 5
    return Promise.resolve(Uint8Array.of(this.#status, 0, 0, 0, this.#state, 0))
  }
}
it('reads what memory a board has', () => {
  expect(parseMemory(MEMORY).map((s) => s.size / 1024)).toEqual([16, 16, 16, 16, 64, 128, 128, 128])
  expect(parseMemory('@Option Bytes  /0x1FFFC000/01*016 e')[0]).toEqual({ address: 0x1fffc000, size: 16, erasable: false, writable: true })
  expect(parseMemory('something else')).toEqual([])
})
it('erases only the sectors the file needs, writes it and starts it', async () => {
  const rom = new Rom()
  const [a, b] = [noise(20_000), noise(3_001, 3)]
  const steps: string[] = []
  await new DfuDevice(rom, parseMemory(MEMORY), 1024).flash([{ address: 0x08000000, data: a }, { address: 0x08020000, data: b }], (p) => steps.push(p.step))
  expect(rom.erased).toEqual([0x08000000, 0x08004000, 0x08020000])
  expect(rom.flash.subarray(0, a.length)).toEqual(a)
  expect(rom.flash.subarray(0x20000, 0x20000 + b.length)).toEqual(b)
  // a sector between them, such as the one with the parameters, stays
  expect(rom.flash[0x10000]).toBe(0x5a)
  expect(rom.started).toBe(0x08000000)
  expect([...new Set(steps)]).toEqual(['erase', 'write'])
})
it('refuses a file for memory the board lacks', async () => {
  const rom = new Rom()
  await expect(new DfuDevice(rom, parseMemory(MEMORY)).flash([{ address: 0x08000000 + 512 * 1024, data: noise(4) }])).rejects.toThrow('0x8080000, where this board has no flash')
  expect(rom.erased).toEqual([])
})
it('says what the board reports', async () => {
  const rom = new Rom()
  const keep = parseMemory(MEMORY).map((s) => ({ ...s, erasable: false }))
  await expect(new DfuDevice(rom, keep, 1024).flash([{ address: 0x08000000, data: noise(100) }])).rejects.toThrow("The board stopped: it couldn't write its memory.")
})
it('reads a .dfu file', () => {
  const data = noise(100)
  const element = concat(u32(0x08000000), u32(data.length), data)
  const target = concat(ascii('Target'), Uint8Array.of(0), u32(1), new Uint8Array(255), u32(element.length), u32(1), element)
  const body = concat(ascii('DfuSe'), Uint8Array.of(1), u32(11 + target.length), Uint8Array.of(1), target, Uint8Array.of(0, 0, 0x11, 0xdf, 0x83, 0x04, 0x1a, 1), ascii('UFD'), Uint8Array.of(16))
  const file = concat(body, u32(~crc32(body)))
  expect(parseDfu(file)).toEqual({ vendorId: 0x483, productId: 0xdf11, segments: [{ address: 0x08000000, data }] })
  file[400]! ^= 1
  expect(() => parseDfu(file)).toThrow('damaged')
})
