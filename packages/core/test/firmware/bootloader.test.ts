import { expect, it } from 'vitest'
import { parseApj } from '../../src/firmware/apj.ts'
import { Bootloader, type UploadProgress } from '../../src/firmware/bootloader.ts'
import { boardOn } from './board.ts'
import { apj, noise } from './image.ts'

const image = noise(10_001)
const fw = parseApj(apj(image))

it('says what the board is', async () => {
  const { port } = boardOn()
  expect(await new Bootloader(port).identify()).toEqual({
    revision: 5, boardId: 1063, boardRevision: 0, flashSize: 65536, externalSize: 0, chip: 'STM32H7[4|5]x,V', serial: '112233001122330411223308',
  })
})
it('gives up on a port without a bootloader', async () => {
  const { port, board } = boardOn()
  board.booted = true
  await expect(new Bootloader(port).identify()).rejects.toThrow("The board didn't answer.")
})
for (const revision of [2, 3, 4, 5]) {
  it(`erases, writes, verifies and starts, bootloader revision ${revision}`, async () => {
    const { port, board } = boardOn({ revision })
    const b = new Bootloader(port)
    await b.identify()
    const seen: UploadProgress[] = []
    await b.upload(fw, (p) => seen.push(p))
    expect(board.flash.subarray(0, image.length)).toEqual(image)
    expect(board.flash.subarray(fw.image.length).every((x) => x === 0xff)).toBe(true)
    expect(board.log).toEqual(['erase', 'boot'])
    expect([...new Set(seen.map((p) => p.step))]).toEqual(['erase', 'write', 'verify'])
    expect(Math.max(...seen.map((p) => p.percent))).toBe(100)
  })
}
it('writes the external flash between erasing and writing the other', async () => {
  const { port, board } = boardOn({ external: 100_000 })
  const b = new Bootloader(port)
  await b.identify()
  const external = noise(50_003, 9)
  const both = parseApj(apj(image, JSON.parse(apj(external).replace('"image"', '"extf_image"').replace('"image_size"', '"extf_image_size"')) as object))
  await b.upload(both)
  expect(board.log).toEqual(['erase', 'erase external', 'boot'])
  expect(board.external.subarray(0, external.length)).toEqual(external)
  expect(board.flash.subarray(0, image.length)).toEqual(image)
})
it('knows when the board has the firmware already', async () => {
  const { port, board } = boardOn()
  const b = new Bootloader(port)
  await b.identify()
  expect(await b.hasSame(fw)).toBe(false)
  board.flash.fill(0xff).set(fw.image)
  expect(await b.hasSame(fw)).toBe(true)
})
it('refuses a firmware for another board and touches nothing', async () => {
  const { port, board } = boardOn({ boardId: 9 })
  const b = new Bootloader(port)
  await b.identify()
  await expect(b.upload(fw)).rejects.toThrow('This firmware is for board type 1063, and the board is type 9.')
  expect(board.log).toEqual([])
})
it('lets an AUAV X2.1 have the firmware of a Pixhawk', async () => {
  const { port, board } = boardOn({ boardId: 33 })
  const b = new Bootloader(port)
  await b.identify()
  await b.upload({ ...fw, boardId: 9 })
  expect(board.booted).toBe(true)
})
it('refuses one that is too large, and one that needs external flash the board lacks', async () => {
  const { port, board } = boardOn({ flash: 8192 })
  const b = new Bootloader(port)
  await b.identify()
  await expect(b.upload(fw)).rejects.toThrow('too large for this board')
  await expect(b.upload({ ...fw, image: noise(8), external: noise(8) })).rejects.toThrow('needs external flash')
  expect(board.log).toEqual([])
})
it('says so when the flash is not what was written, and does not start it', async () => {
  const { port, board } = boardOn({ bad: 5000 })
  const b = new Bootloader(port)
  await b.identify()
  await expect(b.upload(fw)).rejects.toThrow('What is on the board is not what was written.')
  expect(board.booted).toBe(false)
})
it('ends when the board is unplugged', async () => {
  const { port, unplug } = boardOn()
  const b = new Bootloader(port)
  await b.identify()
  await expect(b.upload(fw, (p) => { if (p.step === 'write' && p.percent > 50) unplug() })).rejects.toThrow()
})
