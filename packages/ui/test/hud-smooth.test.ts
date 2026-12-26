import { expect, test } from 'vitest'
import { emptyHud, type HudData } from '../src/hud/data.ts'
import { HudEase } from '../src/hud/smooth.ts'

const flying = (more: Partial<HudData>): HudData => ({ ...emptyHud, connected: true, ...more })
/** Frames at 100 a second from `from` ms on, the same report each time: what is drawn at the last of them. */
const frames = (ease: HudEase, d: HudData, from: number, count: number, of = 'a') => {
  let out = ease.update(d, from, of)
  for (let i = 1; i < count; i++) out = ease.update(d, from + i * 10, of)
  return out
}

test('the HUD goes to a new report over some frames, and says when it is there', () => {
  const ease = new HudEase()
  // the first report is where it starts
  expect(ease.update(flying({ roll: 10, pitch: 5, heading: 90, alt: 100, height: 100 }), 0, 'a')).toMatchObject({ data: { roll: 10, pitch: 5, heading: 90, alt: 100 }, moving: false })
  const next = flying({ roll: 30, pitch: -5, heading: 100, alt: 104, height: 104 })
  const soon = ease.update(next, 10, 'a')
  expect(soon.moving).toBe(true)
  expect(soon.data.roll).toBeGreaterThan(10)
  expect(soon.data.roll).toBeLessThan(30)
  expect(soon.data.alt).toBeGreaterThan(100)
  expect(soon.data.alt).toBeLessThan(104)
  // most of the way in a second, and there in the end
  const second = frames(ease, next, 20, 100)
  expect(Math.abs(second.data.roll - 30)).toBeLessThan(3)
  const later = frames(ease, next, 1020, 6000)
  expect(later.moving).toBe(false)
  expect(later.data.roll).toBeCloseTo(30, 1)
  expect(later.data.pitch).toBeCloseTo(-5, 1)
  expect(later.data.heading).toBeCloseTo(100, 1)
  expect(later.data.alt).toBeCloseTo(104, 1)
})
test('a turn through north and a roll through level go the short way, and stay in the HUD\'s own ranges', () => {
  const ease = new HudEase()
  ease.update(flying({ heading: 350, roll: -10 }), 0, 'a')
  const mid = ease.update(flying({ heading: 10, roll: 10 }), 10, 'a')
  // not back round through south, nor through upside down
  expect(mid.data.heading > 350 || mid.data.heading < 10).toBe(true)
  expect(Math.abs(mid.data.roll)).toBeLessThanOrEqual(10)
  const end = frames(ease, flying({ heading: 10, roll: 10 }), 20, 6000)
  expect(end.data.heading).toBeCloseTo(10, 1)
  expect(end.data.roll).toBeCloseTo(10, 1)
})
test('another vehicle, no vehicle and an attitude that is no number are shown as they are', () => {
  const ease = new HudEase()
  ease.update(flying({ roll: 10 }), 0, 'a')
  expect(ease.update(flying({ roll: 40 }), 10, 'b')).toMatchObject({ data: { roll: 40 }, moving: false })
  const lost = { ...emptyHud, connected: false, roll: 3 }
  expect(ease.update(lost, 20, 'b').data).toBe(lost)
  const bad = flying({ roll: NaN })
  expect(ease.update(bad, 30, 'b').data).toBe(bad)
  // and it starts again from the next that is one
  expect(ease.update(flying({ roll: -20 }), 40, 'b')).toMatchObject({ data: { roll: -20 }, moving: false })
})
test('its place over the ground is eased where it is known, and gone to at once from far off', () => {
  const ease = new HudEase()
  ease.update(flying({ north: 0, east: 0 }), 0, 'a')
  const step = ease.update(flying({ north: 10, east: 0 }), 10, 'a')
  expect(step.data.north).toBeGreaterThan(0)
  expect(step.data.north).toBeLessThan(10)
  expect(ease.update(flying({ north: 500, east: 0 }), 20, 'a').data.north).toBe(500)
  // unknown: left as it is
  expect(Number.isNaN(ease.update(flying({ north: NaN, east: NaN }), 30, 'a').data.north)).toBe(true)
})
test('the tapes, the marks on them and the arrows go with it; a target that comes is there at once', () => {
  const ease = new HudEase()
  ease.update(flying({ airspeed: 10, aoa: 2, windDir: 350, targetAlt: 0 }), 0, 'a')
  const step = ease.update(flying({ airspeed: 14, aoa: 6, windDir: 10, targetAlt: 120 }), 10, 'a')
  expect(step.data.airspeed).toBeGreaterThan(10)
  expect(step.data.airspeed).toBeLessThan(14)
  expect(step.data.aoa).toBeGreaterThan(2)
  expect(step.data.aoa).toBeLessThan(6)
  expect(step.data.windDir > 350 || step.data.windDir < 10).toBe(true)
  // none until now: not slid up from nothing
  expect(step.data.targetAlt).toBe(120)
  const moved = ease.update(flying({ airspeed: 14, aoa: 6, windDir: 10, targetAlt: 150 }), 20, 'a')
  expect(moved.data.targetAlt).toBeGreaterThan(120)
  expect(moved.data.targetAlt).toBeLessThan(150)
  // what is only written is as it was reported
  expect(ease.update(flying({ wpDist: 77, distToHome: 300 }), 30, 'a').data).toMatchObject({ wpDist: 77, distToHome: 300 })
})
