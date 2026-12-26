import { expect, it } from 'vitest'
import type { Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { SI_UNITS, displayUnits } from '@tgcs/core/util/units.ts'
import { factsFrom, planeFacts } from '../src/map/airspace/traffic.ts'

const plane = (more: Partial<Plane> = {}) => ({ id: 'A07C05', callsign: 'N130JM', type: 'P28A', category: 'A1', squawk: 472, lat: 34, lng: -118, alt: 376, speed: 44, verticalSpeed: 3.6, heading: 273, trackKnown: true, onGround: false, threat: 0, time: 0, ...more }) as unknown as Plane

it('says how far a plane is and how much higher before all else, then what TP\u2019s tooltip has', () => {
  expect(planeFacts(plane({ threat: 2 }), SI_UNITS, { away: 12_510, altasl: 0 })).toEqual({
    away: '12.5 km', above: '+376 m', name: 'N130JM', kind: 'P28A / Light', lines: ['Alt 376 m, 44 m/s, 273\u00b0', 'Climb +3.6 m/s', 'Squawk 0472, ICAO A07C05'], risk: 'Danger',
  })
  expect(planeFacts(plane(), displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' }), { away: 100, altasl: 400 })).toMatchObject({ away: '328 ft', above: '-79 ft' })
})
it('leaves out what is not known', () => {
  const f = planeFacts(plane({ callsign: '', type: '', onGround: true, trackKnown: false }), SI_UNITS, { away: 10, altasl: 0 })
  expect(f).toMatchObject({ away: '10 m', name: 'A07C05', lines: ['On ground, 44 m/s, heading unknown', 'Squawk 0472, ICAO A07C05'] })
  expect([f.above, f.risk, factsFrom(plane(), SI_UNITS, 0, { lat: 0, lng: 0, altasl: 0 }).away, factsFrom(plane(), SI_UNITS, 0).away]).toEqual([undefined, undefined, undefined, undefined])
})
