/** Snipes, the HUD of the mocks (src/hud/snipes): where its parts go and what its marks say. The grid on the ground it shares with Titan is in hud.test.ts. */
import { describe, expect, test } from 'vitest'
import { hudView, isAltGround } from '../src/fly/hud/views.ts'
import { defaultHudOptions, emptyHud } from '../src/hud/data.ts'
import { flashes } from '../src/hud/titan/frame.ts'
import { distance, ekfLevel, geometry, gpsText, headingX, indicators, ladderBars, tapeMarks, tapeScale, vibeLevel, wpLabel } from '../src/hud/snipes/geometry.ts'

describe('geometry at the mocks\' sizes', () => {
  // size -> center, roll radius, pixels per degree, ladder window, tape height. The mocks' drawings, with the middle a quarter
  // larger where there is room and the tapes at the sides, which are the maintainer's
  test.each([
    ['Size1024', 480, 270, 122, 72, 5.25, { x: 80, y: 80, w: 320, h: 104 }, 160],
    ['Main', 600, 338, 156, 106, 6.36, { x: 140, y: 80, w: 320, h: 172 }, 228],
    ['Size1920', 720, 405, 189.5, 139.5, 7.5, { x: 200, y: 80, w: 320, h: 239 }, 295],
    ['Size800', 800, 300, 137, 87, 5.25, { x: 240, y: 80, w: 320, h: 134 }, 190],
  ])('%s', (_, w, h, cy, R, ppd, ladder, tape) => {
    const g = geometry(w, h)
    expect(g).toMatchObject({ scale: 1, cx: w / 2, cy, R, ladder, strip: h - 44 })
    expect(g.ppd).toBeCloseTo(ppd, 9)
    expect(g.tape).toEqual({ top: 42, height: tape, left: 0, right: w - 62, width: 62 })
  })
  test('the ladder\'s window stops short of the tapes in a narrow HUD', () => {
    expect(geometry(400, 300).ladder).toMatchObject({ x: 72, w: 256 })
  })
  test('a large window scales everything up', () => {
    expect(geometry(1920, 1080)).toMatchObject({ scale: 2, W: 960, H: 540 })
  })
  test('no size gives a negative length', () => {
    for (const [w, h] of [[1, 1], [50, 400], [400, 50], [4000, 100]] as const) {
      const g = geometry(w, h)
      expect(g.R).toBeGreaterThan(0)
      expect(g.ladder.h).toBeGreaterThanOrEqual(0)
      expect(g.tape.height).toBeGreaterThanOrEqual(0)
    }
  })
})

test('bearings on the heading scale, held at its ends', () => {
  const g = geometry(600, 338)
  // the mock: heading 205, waypoint bearing 215 at x 346, home drawn at 166.6
  expect(headingX(g, 215, 205)).toEqual({ x: 346, off: false })
  expect(headingX(g, 176, 205).x).toBeCloseTo(166.6)
  expect(headingX(g, 350, 205)).toEqual({ x: 592, off: true })
  expect(headingX(g, 30, 205)).toEqual({ x: 8, off: true })
})

test('tape marks', () => {
  const marks = tapeMarks(47, tapeScale('kt'), 228)
  expect(marks.map((m) => m.value)).toEqual([20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70])
  expect(marks.filter((m) => m.major).map((m) => m.value)).toEqual([20, 30, 40, 50, 60, 70])
  expect(156 + marks[2]!.dy).toBe(224)
  expect(tapeMarks(-3, tapeScale('m'), 60).map((m) => m.value)).toEqual([-10, -8, -6, -4, -2, 0, 2, 4])
})

test('the ladder ends at 90 degrees and leaves the horizon to the horizon', () => {
  const g = geometry(600, 338)
  expect(Math.max(...ladderBars(g, 88).map((b) => b.deg))).toBe(90)
  expect(ladderBars(g, 3).some((b) => b.deg === 0)).toBe(false)
  expect(ladderBars(g, 3).find((b) => b.deg === 10)!.y).toBeCloseTo(-44.52)
})

test('texts as TP writes them', () => {
  expect(distance(620.9, 'm')).toBe('620 m')
  expect(distance(12400, 'm')).toBe('12.4 km')
  expect(distance(10560, 'ft')).toBe('2 mi')
  expect(wpLabel('Auto', 5)).toBe('5')
  expect(wpLabel('AUTO', 0)).toBe('')
  expect(['Loiter', 'RTL', 'Guided', 'FBWA'].map((m) => wpLabel(m, 3))).toEqual(['↻', 'H', 'G', ''])
})

test('the marks that are pressed change where TP changes them, and each GPS has one', () => {
  expect([0.5, 0.51, 0.8, 0.81].map(ekfLevel)).toEqual(['good', 'caution', 'caution', 'bad'])
  expect([[30, 30, 30], [0, 31, 0], [0, 0, 60], [61, 0, 0]].map(vibeLevel)).toEqual(['good', 'caution', 'caution', 'bad'])
  expect(gpsText(6)[0]).toBe('RTK')
  expect(gpsText(9)[0]).toBe('9')
  const d = { connected: true, gps: 6, gps2: 0, ekf: 0, vibe: [0, 0, 0] }
  expect(indicators(d, new Set()).map((i) => i.text)).toEqual(['VIBE', 'EKF', 'GPS1 RTK'])
  expect(indicators({ ...d, gps2: 3 }, new Set()).map((i) => i.text)).toEqual(['VIBE', 'EKF', 'GPS2 3D', 'GPS1 RTK'])
  expect(indicators({ ...d, connected: false }, new Set()).map((i) => [i.text, i.level])).toEqual([['VIBE', 'off'], ['EKF', 'off'], ['NO GPS', 'off']])
  expect(indicators(d, new Set(['gps'])).map((i) => i.id)).toEqual(['vibe', 'ekf'])
})

test('nothing of it flashes: that is Titan\u2019s', () => {
  const failed = { ...emptyHud, connected: true, failsafe: true }
  expect(flashes(failed, { ...defaultHudOptions, style: 'titan' })).toBe(true)
  expect(flashes(failed, { ...defaultHudOptions, style: 'snipes' })).toBe(false)
})

test('the ground is brown until Alt Ground Color is turned off, and the grid is there with nothing connected', () => {
  const snipes = hudView('Snipes', 'titan'), titan = hudView('Titan', 'snipes')
  expect([undefined, true, false].map((set) => isAltGround(snipes, set))).toEqual([true, true, false])
  // TP's two start with the theme's
  expect([undefined, true, false].map((set) => isAltGround(titan, set))).toEqual([false, true, false])
  expect(emptyHud.around).toEqual({ north: 0, east: 0 })
})
