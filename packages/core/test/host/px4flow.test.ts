import { describe, expect, it } from 'vitest'
import { FlowPictures } from '../../src/host/px4flow.ts'

// TP OpticalFlow.ReceviedPacket
describe('a PX4Flow\'s picture', () => {
  const packet = (seqnr: number, value: number) => ({ seqnr, data: Array<number>(253).fill(value) })
  it('comes in packets, in any order', () => {
    const p = new FlowPictures()
    p.begin({ width: 20, height: 20, size: 400, packets: 2, payload: 253 })
    expect(p.add(packet(1, 7))).toBeUndefined()
    const picture = p.add(packet(0, 9))!
    expect([picture.width, picture.height, picture.pixels.length, picture.pixels[252], picture.pixels[253], picture.pixels[399]]).toEqual([20, 20, 400, 9, 7, 7])
  })
  it('one with a packet missing is left out, and so is what is no picture', () => {
    const p = new FlowPictures()
    expect(p.add(packet(0, 1))).toBeUndefined()
    p.begin({ width: 20, height: 20, size: 400, packets: 2, payload: 253 })
    p.add(packet(1, 7))
    p.begin({ width: 20, height: 20, size: 400, packets: 2, payload: 253 })
    expect(p.add(packet(1, 7))).toBeUndefined()
    p.begin({ width: 0, height: 0, size: 60_000, packets: 1, payload: 253 })
    expect(p.add(packet(0, 1))).toBeUndefined()
  })
})
