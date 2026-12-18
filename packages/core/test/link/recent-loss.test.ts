import { describe, expect, it } from 'vitest'
import { qualityOf, RecentLoss } from '../../src/link/recent-loss.ts'

describe('the link quality is of the last two seconds', () => {
  it('counts what came and what was lost in them, and forgets what is older', () => {
    const r = new RecentLoss()
    for (let t = 0; t < 1000; t += 20) {
      r.received(t)
      if (t === 500) r.lost(t, 3)
    }
    expect(r.counts(999)).toEqual({ received: 50, lost: 3 })
    // two seconds on, the loss has gone out of the window
    for (let t = 1000; t < 2600; t += 20) r.received(t)
    expect(r.counts(2599).lost).toBe(0)
    expect(qualityOf(r.counts(2599).received, 0)).toBe(100)
    // nothing heard for longer than the window
    expect(r.counts(6000)).toEqual({ received: 0, lost: 0 })
  })
  it('takes back a late packet from the newest loss', () => {
    const r = new RecentLoss()
    r.lost(0, 1)
    r.lost(600, 2)
    r.found(700)
    expect(r.counts(700).lost).toBe(2)
  })
  it('starts over when the clock goes back, as a log played again', () => {
    const r = new RecentLoss()
    r.lost(10_000, 5)
    // a little back counts as now
    r.received(9900)
    expect(r.counts(10_000)).toEqual({ received: 1, lost: 5 })
    r.received(3000)
    expect(r.counts(3000)).toEqual({ received: 1, lost: 0 })
  })
  it('is 100 only with nothing lost, never rounded up to it', () => {
    expect(qualityOf(999, 1)).toBe(99)
    expect(qualityOf(90, 10)).toBe(90)
    expect(qualityOf(5, 0)).toBe(100)
    expect(qualityOf(0, 0)).toBe(0)
  })
})
