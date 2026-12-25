/** What the HUD holds in its picture: which place it is, and where that is from the vehicle. */
import { expect, test } from 'vitest'
import { goingTo, seenFrom } from '../src/fly/hud/destination.ts'

const home = { lat: -27.7654, lng: 153.3301, alt: 12 }
const north = (m: number) => ({ lat: home.lat + m / 111_194.93, lng: home.lng })
const item = (m: number, alt: number, frame = 3) => ({ command: 16, frame, p1: 0, p2: 0, p3: 0, p4: 0, ...north(m), alt })
const items = [{ seq: 0, item: item(0, 12, 0) }, { seq: 1, item: { ...item(0, 50), command: 22, lat: 0, lng: 0 } }, { seq: 2, item: item(1000, 180) }]
const state = (mode: string, wpno = 2) => ({ mode, wpno, HomeLocation: home })
const at = { ...north(0), alt: 80 }
const none = () => undefined

test('is the mission’s waypoint in Auto, where Guided was sent, and home on the way back', () => {
  expect(goingTo(state('Auto'), items, undefined)).toMatchObject({ label: '2', alt: 180 })
  // a takeoff is nowhere, and the waypoint's number is also said in other modes
  expect([goingTo(state('Auto', 1), items, undefined), goingTo(state('Loiter'), items, undefined), goingTo(state('Land'), items, undefined)]).toEqual([undefined, undefined, undefined])
  expect(goingTo(state('Guided'), items, item(500, 60))).toMatchObject({ kind: 'guided', alt: 60 })
  expect(goingTo(state('RTL'), [], undefined)).toMatchObject({ kind: 'home', lat: home.lat })
  expect(goingTo({ mode: 'Auto', wpno: 2 }, items, undefined)).toBeUndefined()
})
test('is seen up or down by its height over the vehicle, whatever its altitude counts from', () => {
  const seen = (alt: number, frame: number, ground: (lat: number) => number | undefined = none) => seenFrom(at, goingTo(state('Auto'), [{ seq: 2, item: item(1000, alt, frame) }], undefined)!, home, ground)
  const up = expect.closeTo((Math.atan2(100, 1000) * 180) / Math.PI, 2) as number
  // over home, over the sea, and over ground that is 30 m higher there than at home
  expect(seen(180, 3)).toEqual({ bearing: expect.closeTo(0) as number, elevation: up })
  expect(seen(192, 0)!.elevation).toEqual(up)
  expect(seen(150, 10, (lat) => (lat === home.lat ? 20 : 50))!.elevation).toEqual(up)
  expect(seen(150, 10)).toBeUndefined()
  expect(seen(30, 3)!.elevation).toBeLessThan(0)
  // to within a few meters of it, however wide the vehicle's own waypoint radius is
  const level = goingTo(state('Auto'), [{ seq: 2, item: item(1000, 80) }], undefined)!
  expect([990, 998].map((m) => seenFrom({ ...north(m), alt: 80 }, level, home, none)?.elevation)).toEqual([0, undefined])
  expect(seenFrom({ lat: 0, lng: 0, alt: 0 }, goingTo(state('Auto'), items, undefined)!, home, none)).toBeUndefined()
})
