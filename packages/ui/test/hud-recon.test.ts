/** Recon's HUD (src/hud/recon): where its marks go, against spec/reference/recon-theme/recon-hud.svg, and what they say. */
import { afterEach, describe, expect, test } from 'vitest'
import { resolveTheme } from '@tpn/core/theme/index.ts'
import { hudView } from '../src/fly/hud/views.ts'
import { hudColors } from '../src/hud/look.ts'
import { builtin, standard } from '../src/theme/builtin.ts'
import { useTokens } from '../src/theme/tokens.ts'
import { bankAt, bearingX, elevationY, geometry, gpsRow, groundLines, heldAt, headingBug, headingTicks, health, linkTone, project, rungs, scaleBug, scaleTicks, stepOf, three } from '../src/hud/recon/geometry.ts'

const g = geometry(650, 366)
/** the drawing's */
const mock = { roll: -4, pitch: -9, heading: 122 }

describe('the frame', () => {
  test('is 650 x 366, and grows with the HUD', () => {
    expect(g).toMatchObject({ scale: 1, W: 650, H: 366, cx: 325, cy: 183, ladder: { left: 118, right: 532, top: 52, bottom: 288 } })
    expect(geometry(1300, 732)).toMatchObject({ scale: 2, W: 650, H: 366 })
    // wide: the corners go out with the edges, and what is about the center stays about it
    expect(geometry(1000, 366)).toMatchObject({ scale: 1, W: 1000, cx: 500, ladder: { left: 293, right: 707 } })
    expect([geometry(100, 60).scale, geometry(9000, 9000).scale]).toEqual([0.55, 2.2])
  })
})
describe('what is of the world is where a camera has it', () => {
  test('the horizon and the ladder, as drawn', () => {
    expect(elevationY(g, 0, mock.pitch)).toBeCloseTo(-105.5, 1)
    expect(elevationY(g, -10, mock.pitch)).toBeCloseTo(11.6, 1)
    expect(elevationY(g, -20, mock.pitch)).toBeCloseTo(129.5, 1)
    expect(elevationY(g, 85, 0)).toBeUndefined()
  })
  test('a bearing at the picture’s edge is half the camera’s angle away, the short way round', () => {
    expect(bearingX(g, 26, 0)).toBeCloseTo(325)
    expect(bearingX(g, 350, 10)).toBeCloseTo(-bearingX(g, 30, 10)!)
    expect(bearingX(g, 180, 0)).toBeUndefined()
  })
  test('and is turned with the roll', () => {
    expect(project(g, { bearing: 122, elevation: -9 }, mock)).toEqual({ x: 325, y: 183 })
    // rolled right, what is ahead to the right goes up
    const right = project(g, { bearing: 132, elevation: 0 }, { roll: 30, pitch: 0, heading: 122 })!
    expect(right.y).toBeLessThan(183)
    expect(project(g, { bearing: 302, elevation: 0 }, mock)).toBeUndefined()
  })
  test('the waypoint’s mark is held there, its texts clear of the scale, and gone off the picture', () => {
    const level = { roll: 0, pitch: 0, heading: 122 }
    expect(heldAt(g, { bearing: 122, elevation: 0 }, level)).toEqual({ x: 325, y: 183, side: 1 })
    expect(heldAt(g, { bearing: 140, elevation: -5 }, level)).toMatchObject({ side: -1 })
    // it slides off the edge: 26 degrees are the picture's
    expect(heldAt(g, { bearing: 149, elevation: 0 }, level)?.x).toBeGreaterThan(g.W)
    expect([heldAt(g, { bearing: 150, elevation: 0 }, level), heldAt(g, { bearing: 122, elevation: -30 }, level), heldAt(g, { bearing: 302, elevation: 0 }, level)]).toEqual([undefined, undefined, undefined])
  })
  test('a line of the ladder that its edge would cut is left out whole', () => {
    expect(rungs(g, mock).map((r) => [r.deg, r.side])).toEqual([[-10, -1], [-10, 1]])
    // level, ten degrees are 117.5 from the middle: the lower ones are under the ladder's foot, and 0 is the horizon's
    expect(rungs(g, { roll: 0, pitch: 0 }).map((r) => r.deg)).toEqual([10, 10])
  })
})
describe('the grid on the ground', () => {
  const at = { pitch: -9, heading: 122, north: 310, east: -45, height: 164 }
  test('goes up to the horizon at any height and heading, and fades out there', () => {
    for (const height of [0, 20, 164, 5000]) for (const heading of [0, 45, 122, 270]) for (const pitch of [-20, 0, 9]) {
      const horizon = elevationY(g, 0, pitch)!, lines = groundLines(g, { ...at, height, heading, pitch })
      const under = lines.map((l) => Math.min(l.y1, l.y2) - horizon)
      expect(Math.min(...under)).toBeGreaterThan(0)
      expect(Math.min(...under), `${height} m, ${heading}, ${pitch}`).toBeLessThan(6)
      expect(Math.max(...lines.filter((_, i) => under[i]! < 6).map((l) => l.strength))).toBeLessThan(0.25)
      expect(Math.max(...lines.map((l) => l.strength))).toBeLessThanOrEqual(1)
      expect(lines.length).toBeLessThan(6000)
    }
  })
  test('lies where a camera has it', () => {
    // north, above a line that runs that way: straight down the middle, and the lines across are at whole squares ahead
    const lines = groundLines(g, { pitch: 0, heading: 0, north: 0, east: 0, height: 100 })
    expect(lines.some((l) => Math.abs(l.x1) < 1e-6 && Math.abs(l.x2) < 1e-6)).toBe(true)
    // squares of 64 m
    expect(lines.some((l) => l.y1 === l.y2 && Math.abs(l.y1 - elevationY(g, -Math.atan2(100, 512) * 180 / Math.PI, 0)!) < 1e-6)).toBe(true)
  })
  test('there is none without a place, or looking straight up', () => {
    expect([groundLines(g, { ...at, north: NaN }), groundLines(g, { ...at, pitch: 85 }), groundLines(g, { ...at, pitch: 60 })]).toEqual([[], [], []])
  })
})
describe('the tape and the scales', () => {
  test('the heading’s, as drawn', () => {
    const ticks = headingTicks(122)
    expect(ticks.filter((t) => t.text).map((t) => [Math.round((325 + t.x) * 10) / 10, t.text])).toEqual([[177.8, 'E'], [223.8, '100'], [269.8, '110'], [361.8, '130'], [407.8, '140'], [453.8, '150']])
    expect(ticks).toHaveLength(11)
    expect(headingTicks(5).map((t) => t.text).filter(Boolean)).toEqual(['340', '350', '020', '030'])
    expect([three(4.9), three(360), three(-1)]).toEqual(['004', '000', '359'])
    expect([headingBug(122, 122), headingBug(300, 122), headingBug(1, 359)]).toEqual([0, 150, 9.2].map((v) => expect.closeTo(v) as number))
  })
  test('a step is the smallest that puts the value under 40 of them', () => {
    expect([14.2, 39.9, 40, 164, 199.9, 200, 400, 1e5].map(stepOf)).toEqual([1, 1, 5, 5, 5, 10, 50, 50])
  })
  test('the speed’s and the altitude’s, as drawn', () => {
    const speed = scaleTicks(14.2, 1, 0), alt = scaleTicks(164, 5)
    expect([speed.length, speed[0]!.y + 183, speed.filter((t) => t.fifth).map((t) => Math.round((t.y + 183) * 10) / 10)]).toEqual([12, expect.closeTo(240.2), [229.2, 174.2, 119.2]])
    expect([alt.length, alt.filter((t) => t.fifth).map((t) => Math.round((t.y + 183) * 10) / 10)]).toEqual([12, [213.8, 158.8]])
    expect(scaleTicks(0, 1, 0).every((t) => t.y <= 0)).toBe(true)
    expect([scaleBug(15, 14.2, 1) + 183, scaleBug(180, 164, 5) + 183, scaleBug(900, 164, 5)]).toEqual([expect.closeTo(174.2), expect.closeTo(147.8), -66])
  })
  test('the bank’s mark is at the roll, from straight down', () => {
    const at = bankAt(-4, 109)
    expect([325 + at.x, 183 + at.y]).toEqual([expect.closeTo(317.4, 1), expect.closeTo(299.7, 1)])
  })
})
test('what is fine is white, and the EKF and the vibration show only when they are not', () => {
  expect([100, 80, 79, 50, 49].map(linkTone)).toEqual(['plain', 'plain', 'caution', 'caution', 'warning'])
  expect([gpsRow(6, 18), gpsRow(3, 12), gpsRow(2, 5), gpsRow(1, 3)]).toEqual([{ text: 'RTK 18', tone: 'plain' }, { text: '3D 12', tone: 'plain' }, { text: '2D 5', tone: 'warning' }, { text: 'NO FIX', tone: 'warning' }])
  expect(health({ ekf: 0.2, vibe: [5, 5, 5] })).toEqual([])
  expect(health({ ekf: 0.6, vibe: [5, 61, 5] })).toEqual([{ id: 'ekf', text: 'EKF', tone: 'caution' }, { id: 'vibe', text: 'VIBE', tone: 'warning' }])
})
test('it is in the HUD’s menu under every theme, with the grid alone for its own', () => {
  const choices = { textSize: 'medium', altGround: true, mesh: true, color: '' } as const
  const view = hudView('Recon', 'titan')
  expect(view.id).toBe('recon')
  expect(view.oneGround).toBe(true)
  expect(view.menu?.(choices).map((e) => (typeof e === 'object' && 'label' in e ? e.label : e))).toEqual(['3D Ground Mesh'])
  expect(view.options({ ...choices, altGround: false })).toEqual(view.options(choices))
})
describe('its colors', () => {
  const choices = { textSize: 'medium', altGround: false, mesh: true, color: '' } as const
  const options = () => hudView('Recon', 'titan').options(choices)
  afterEach(() => useTokens.setState({ all: standard.dark }))
  test('are the theme’s HUD colors under another theme', () => {
    for (const id of ['td', 'snipes', 'glacier', 'neon-dusk']) for (const side of ['dark', 'light'] as const) {
      useTokens.setState({ all: resolveTheme(id, builtin)[side] })
      const { text, target, sky, ground } = hudColors()
      expect(options(), `${id} ${side}`).toMatchObject({ style: 'recon', color: text, target, sky, ground })
    }
  })
  test('are its own under the Recon theme, the same in dark and in light', () => {
    for (const side of ['dark', 'light'] as const) {
      useTokens.setState({ all: resolveTheme('recon', builtin)[side] })
      expect(options(), side).toMatchObject({ style: 'recon', color: '#FFFFFF', target: '#C8F031', sky: ['#0B0C0D', '#2A2D30'], ground: ['#232628', '#0D0E0F'] })
      const { all } = useTokens.getState()
      expect([all['hud.recon.casing'], all['hud.recon.textCasing'], all['hud.recon.caution'], all['hud.recon.warning'], all['hud.recon.grid']]).toEqual(['rgba(0,0,0,0.55)', 'rgba(0,0,0,0.6)', '#FFB224', '#FF453A', 0.3])
    }
  })
})
