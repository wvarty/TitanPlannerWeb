import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BingoResult, BingoRow } from '@tgcs/core/lrh/bingo.ts'
import { bingoBanner } from '../src/lrh/Bingo.tsx'
import { signed } from '../src/lrh/Compare.tsx'
import { axisOf, LiveFlight, mean } from '../src/lrh/flight.ts'
import { useLinks, useVehicles } from '../src/stores/vehicles.ts'

const row = (r: Partial<BingoRow>): BingoRow => ({ label: 'WP 3', item: 3, alongKm: 1, homeKm: 1, arrival: 40, bingo: 25, slack: 15, status: 'ok', airspeed: 18, arrivalVolts: 22, bingoVolts: 21, ...r })
const result = (r: Partial<BingoResult>): BingoResult => ({ rows: [row({})], now: undefined, pointOfNoReturn: undefined, moMode: false, rangeHomeKm: 30, problem: undefined, notes: [], ...r })

describe('the LRH Dashboard', () => {
  it('says the worst first on the bingo banner', () => {
    expect(bingoBanner(result({}))).toEqual({ level: 'ok', text: 'Every waypoint stays above bingo; 40% left at WP 3' })
    expect(bingoBanner(result({ pointOfNoReturn: row({ status: 'below' }) })).text).toBe('Point of no return at WP 3: arrives below bingo')
    expect(bingoBanner(result({ now: row({ status: 'below', arrival: 18 }), pointOfNoReturn: row({}) }))).toEqual({ level: 'short', text: 'BELOW BINGO: 18% left, 25% needed to get home' })
    expect(bingoBanner(result({ moMode: true })).text).toBe('MO MODE: no reserve, no regrets')
    expect(bingoBanner(result({ moMode: true, pointOfNoReturn: row({ status: 'unreachable' }) })).text).toBe('MO MODE  ·  Point of no return at WP 3: the wind is stronger than the airspeed')
    expect(bingoBanner(result({ rows: [] })).text).toBe('The mission has no waypoints')
  })
  it('signs a difference as TP does, with +0 for what rounds to nothing', () => {
    expect([signed(3.26, 1), signed(-3.26, 1), signed(-0.04, 1), signed(NaN, 1)]).toEqual(['+3.3', '-3.3', '+0.0', '–'])
  })
  it('gives a chart at least its height, from 0 where it counts from 0', () => {
    const list = [{ t: 0, v: 23.8 }, { t: 1, v: 23.9 }]
    const [low, high] = axisOf([list], 1, false)!
    expect((low + high) / 2).toBeCloseTo(23.85)
    expect(high - low).toBeCloseTo(1.16)
    expect(axisOf([list], 2, true)![0]).toBe(0)
    expect(axisOf([[]], 2, true)).toBeUndefined()
    expect(mean(list)).toBeCloseTo(23.85)
  })
  describe('sampling', () => {
    const before = [useLinks.getState(), useVehicles.getState()] as const
    beforeEach(() => {
      useLinks.setState({ links: { l: { id: 'l', state: 'open', vehicles: ['a'], packetsIn: 100, packetsOut: 10 } as never } })
      useVehicles.setState({ selected: 'a' })
    })
    afterEach(() => {
      useLinks.setState(before[0], true)
      useVehicles.setState(before[1], true)
    })
    it('keeps 60 s, works out the packets a second, and forgets the flight as the link goes', () => {
      const live = new LiveFlight()
      for (let t = 0; t <= 70; t++) {
        useLinks.setState({ links: { l: { id: 'l', state: 'open', vehicles: ['a'], packetsIn: 100 + t * 50, packetsOut: 10 + t * 2 } as never } })
        live.sample(t, undefined)
      }
      expect(live.points.volts[0]!.t).toBe(10)
      expect([live.points.down.at(-1)!.v, live.points.up.at(-1)!.v]).toEqual([50, 2])
      useLinks.setState({ links: { l: { id: 'l', state: 'lost', vehicles: ['a'], packetsIn: 1 } as never } })
      live.sample(71, undefined)
      expect(live.connected).toBe(false)
      expect(live.estimate).toBeUndefined()
      expect(live.points.volts.at(-1)!.t).toBe(70)
    })
  })
})
