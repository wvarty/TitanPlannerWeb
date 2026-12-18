import { describe, expect, it } from 'vitest'
import { byteCount, LinkCounter, shownSeconds } from '../src/windows/link-stats.ts'
import { EKF_LIMITS, ekfEstimates, level, prearmFailures, prearmSince, VIBRATION_LIMITS } from '../src/windows/thresholds.ts'

describe('EKF Status and Vibration', () => {
  it('turns yellow past the first limit and red past the second, not at them', () => {
    expect([0, 0.5, 0.51, 0.8, 0.81].map((v) => level(v, EKF_LIMITS))).toEqual(['good', 'good', 'caution', 'caution', 'bad'])
    expect([30, 31, 60, 61].map((v) => level(v, VIBRATION_LIMITS))).toEqual(['good', 'caution', 'caution', 'bad'])
  })
  it('says what the estimator can tell, and which answers are wrong', () => {
    const wrong = (flags: number) => ekfEstimates(flags).filter((e) => e.wrong).map((e) => e.name)
    expect(ekfEstimates(0)).toHaveLength(11)
    // attitude, speeds, positions, height, and both predictions
    expect(wrong(1 | 2 | 4 | 8 | 16 | 32 | 256 | 512)).toEqual([])
    expect(wrong(0)).toEqual(['Attitude', 'Horizontal speed', 'Position on the map', 'Height'])
    expect(wrong(1 | 2 | 16 | 32 | 128 | 1024)).toEqual(['Has no position to go by', "Hasn't started yet"])
    expect(ekfEstimates(64).find((e) => e.yes)?.name).toBe('Height over the ground below')
  })
})

describe('Prearm Checks', () => {
  it('counts what the vehicle says by itself, and once it was asked only what came of that', () => {
    expect(prearmSince(0, 100_000)).toBe(65_000)
    expect(prearmSince(99_500, 100_000)).toBe(65_000)
    expect(prearmSince(98_000, 100_000)).toBe(98_000)
    expect(prearmSince(10_000, 100_000)).toBe(65_000)
  })
  it('has each failure once, and nothing else', () => {
    const m = (time: number, text: string) => ({ time, text })
    expect(prearmFailures([m(1, 'PreArm: old'), m(6, 'PreArm: GPS'), m(7, 'prearm: Compass'), m(8, 'PreArm: GPS'), m(9, 'EKF3 active')], 5)).toEqual(['PreArm: GPS', 'prearm: Compass'])
  })
})

describe('Link Stats', () => {
  const counts = (s: number, lost = 0) => ({ bytesIn: 1000 + s * 2000, bytesOut: 100 + s * 50, packetsIn: 10 + s * 40, packetsLost: lost })
  it('counts from when it was opened, and averages the last seconds', () => {
    const c = new LinkCounter()
    expect(c.stats.inPerSecond).toBeUndefined()
    for (let s = 0; s <= 10; s++) c.add(s * 1000, counts(s, s > 8 ? 40 : 0))
    expect(c.stats).toEqual({ inPerSecond: 2000, outPerSecond: 50, packetsPerSecond: 40, quality: 0.75, received: 20000, sent: 500, packets: 400, lost: 40 })
    expect(c.graph.t).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
  it('graphs whole seconds, as TP, so counts that come close together make no spike', () => {
    const c = new LinkCounter()
    // opened 4 ms before the link's next counts: 1500 bytes in 4 ms is not 375 KB/s
    c.add(0, { bytesIn: 50_000, bytesOut: 500, packetsIn: 300, packetsLost: 0 })
    c.add(4, { bytesIn: 51_500, bytesOut: 520, packetsIn: 310, packetsLost: 0 })
    expect(c.graph.in).toEqual([])
    for (let s = 1; s <= 3; s++) c.add(4 + s * 1000, { bytesIn: 51_500 + s * 1500, bytesOut: 520 + s * 20, packetsIn: 310 + s * 48, packetsLost: 0 })
    expect(c.graph.in.length).toBe(3)
    expect(Math.max(...c.graph.in)).toBeLessThan(3000)
    // the counts between points are not lost: a point covers all since the last
    c.add(3504, { bytesIn: 56_750, bytesOut: 590, packetsIn: 470, packetsLost: 0 })
    c.add(4004, { bytesIn: 57_500, bytesOut: 600, packetsIn: 478, packetsLost: 0 })
    expect(c.graph.in.at(-1)).toBe(1500)
  })
  it('has no quality when nothing came', () => {
    const c = new LinkCounter()
    for (let s = 0; s < 5; s++) c.add(s * 1000, counts(0))
    expect(c.stats).toMatchObject({ quality: undefined, inPerSecond: 0 })
  })
  it('keeps a minute, and starts over when asked or when the counts do', () => {
    const c = new LinkCounter()
    for (let s = 0; s < 100; s++) c.add(s * 1000, counts(s))
    expect(c.graph.t.length).toBe(61)
    c.add(100_000, counts(0))
    expect(c.graph.t).toEqual([])
    expect(c.stats.received).toBe(0)
    c.add(101_000, counts(1))
    c.reset()
    expect(c.stats.packets).toBe(0)
  })
  it('writes bytes as TP does, and 0 as well', () => {
    expect([0, 612, 1024, 18862, 4.31 * 1024 ** 2, 2 * 1024 ** 3].map(byteCount)).toEqual(['0B', '612B', '1024B', '18.42KB', '4.31MB', '2.00GB'])
  })
  it('shows 30 s, moving on 5 s before the end', () => {
    expect(shownSeconds(25, 30)).toEqual([0, 30])
    expect(shownSeconds(26, 30)).toEqual([1, 31])
  })
})
