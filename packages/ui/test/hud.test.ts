import { expect, test, describe } from 'vitest'
import { angleDiff, distance, ekfLevel, geometry, gpsText, GRID_STEPS, groundGrid, headingX, indicators, ladderBars, tapeMarks, tapeScale, vibeLevel, wpLabel } from '../src/hud/geometry.ts'

describe('geometry matches the mocks', () => {
  // size -> center, roll radius, pixels per degree, ladder window, tape height: read out of the mocks' drawings
  test.each([
    ['Size1024', 480, 270, 122, 66, 4.2, { x: 112, y: 86, w: 256, h: 98 }, 160],
    ['Main', 600, 338, 156, 100, 6, { x: 172, y: 86, w: 256, h: 166 }, 228],
    ['Size1920', 720, 405, 189.5, 116, 6, { x: 232, y: 103.5, w: 256, h: 198 }, 295],
    ['Size800', 800, 300, 137, 81, 4.86, { x: 272, y: 86, w: 256, h: 128 }, 190],
  ])('%s', (_, w, h, cy, R, ppd, ladder, tape) => {
    const g = geometry(w, h)
    expect(g).toMatchObject({ scale: 1, cx: w / 2, cy, R, ladder, strip: h - 44 })
    expect(g.ppd).toBeCloseTo(ppd, 9)
    expect(g.tape).toEqual({ top: 42, height: tape, left: 14, right: w - 76, width: 62 })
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

test('headings across north', () => {
  expect(angleDiff(10, 350)).toBe(20)
  expect(angleDiff(350, 10)).toBe(-20)
  expect(angleDiff(725, 0)).toBe(5)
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
  expect(ladderBars(g, 3).find((b) => b.deg === 10)!.y).toBe(-42)
})

test('texts as TP writes them', () => {
  expect(distance(620.9, 'm')).toBe('620 m')
  expect(distance(12400, 'm')).toBe('12.4 km')
  expect(distance(10560, 'ft')).toBe('2 mi')
  expect(wpLabel('Auto', 5)).toBe('5')
  expect(wpLabel('AUTO', 0)).toBe('')
  expect(['Loiter', 'RTL', 'Guided', 'FBWA'].map((m) => wpLabel(m, 3))).toEqual(['↻', 'H', 'G', ''])
})

test('indicator levels change where TP changes them', () => {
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

describe('the grid on the ground (TP HudPainter.cs DrawGroundGrid)', () => {
  const g = geometry(960, 540)
  const draw = (d: Partial<Parameters<typeof groundGrid>[1]>) => {
    const points = new Map<number, [number, number][]>()
    const { odd } = groundGrid(g, { pitch: 0, heading: 0, north: 0, east: 0, height: 100, ...d }, (step) => {
      const to = points.get(step) ?? []
      points.set(step, to)
      const add = (x: number, y: number) => { to.push([x, y]) }
      return { moveTo: add, lineTo: add }
    })
    return { odd, steps: [...points.keys()], points: [...points.values()].flat() }
  }
  test('lies under the horizon, which goes with the pitch', () => {
    const level = draw({}).points, up = draw({ pitch: 10 }).points
    expect(Math.min(...level.map(([, y]) => y))).toBeGreaterThan(0)
    expect(Math.min(...up.map(([, y]) => y)) - Math.min(...level.map(([, y]) => y))).toBeCloseTo(10 * g.ppd)
    // straight down is 90 degrees under it
    expect(Math.max(...level.map(([, y]) => y))).toBeCloseTo(90 * g.ppd)
  })
  test('is fixed to the ground: the same again one pair of lines on, and other in between', () => {
    // at 100 m its lines are 64 m apart
    expect(draw({ north: 128 }).points).toEqual(draw({}).points)
    expect(draw({ north: 20 }).points).not.toEqual(draw({}).points)
  })
  test('every other line fades out as the spacing is about to double', () => {
    expect(draw({ height: 80 }).odd).toBeCloseTo(1)
    expect(draw({ height: 159.9 }).odd).toBeLessThan(0.01)
    expect(Math.max(...draw({}).steps)).toBeLessThanOrEqual(2 * GRID_STEPS + 1)
  })
  test('is not drawn without a place', () => {
    expect(draw({ north: NaN, east: NaN }).points).toEqual([])
  })
})
