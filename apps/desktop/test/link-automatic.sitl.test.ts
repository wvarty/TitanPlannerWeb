/** As a copter arms, the link host reads its home back from it, mission item 0, as TP MainV2.cs SerialReader does. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { sitlMissing } from '../../../packages/transports/test/sitl.ts'
import { Bench, sleep } from './bench.ts'

const missing = await sitlMissing('copter')

describe.skipIf(missing)(missing ? `SKIPPED, ${missing}` : 'home when it arms', () => {
  const b = new Bench()
  /** item 0 as it came from the vehicle: only asked for by the read on arming */
  const items: { lat: number; lng: number; alt: number }[] = []
  const tap: FeatureFactory<Record<never, never>> = (ctx) => {
    ctx.onLink((link) => link.onFrame(({ frame }) => {
      if (frame.is('MISSION_ITEM_INT') && frame.data.seq === 0) items.push({ lat: frame.data.x / 1e7, lng: frame.data.y / 1e7, alt: frame.data.z })
    }))
    return { handlers: {} }
  }
  beforeAll(() => {
    b.extra = { tap }
    return b.start({ vehicle: 'copter', speedup: 1 })
  }, 180_000)
  afterAll(async () => {
    if (b.state['armed'] === true) await b.client.call('vehicle.arm', { vehicle: b.key, arm: false, force: false }).catch(() => undefined)
    await b.stop()
  })

  it('reads mission item 0 once it is armed, and that is its home', async () => {
    expect(items).toEqual([])
    // a deliberate arm by the test, retried while the simulator's checks still fail
    for (let i = 0; b.state['armed'] !== true && i < 180; i++) {
      await b.client.call('vehicle.arm', { vehicle: b.key, arm: true, force: false }).catch(() => undefined)
      await sleep(500)
    }
    await b.until('it is armed', () => b.state['armed'] === true, 5000)
    await b.until('item 0 is read', () => items.length > 0, 10_000)
    const item = items[0]!
    // the simulator's home, CMAC
    expect(Math.abs(item.lat + 35.363261)).toBeLessThan(1e-4)
    expect(Math.abs(item.lng - 149.16523)).toBeLessThan(1e-4)
    await b.until('the state has it as home', () => {
      const h = b.state['HomeLocation'] as { lat: number; lng: number; alt: number } | undefined
      return !!h && Math.abs(h.lat - item.lat) < 1e-7 && Math.abs(h.lng - item.lng) < 1e-7 && Math.abs(h.alt - item.alt) < 0.01
    }, 5000)
  }, 150_000)
})
