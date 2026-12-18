/** TP has no tests of its surveys: the first two here are against the lines its Grid.cs gives, run statement by statement. */
import { describe, expect, it } from 'vitest'
import { MAV_CMD as Cmd } from '../../src/mavlink/generated/enums.ts'
import { CAMERAS, readCameras, withCameras, writeCameras } from '../../src/mission/cameras.ts'
import { distanceOf, fromUtm, newpos, toUtm, type LatLng } from '../../src/mission/geodesy.ts'
import { readSurvey, writeSurvey } from '../../src/mission/survey-file.ts'
import { missionSpeed, simpleSurveyMission, splitSurvey, SURVEY_DEFAULTS, surveyMission, type SurveySettings } from '../../src/mission/survey-mission.ts'
import {
  cameraAngles, cameraSpacing, cameraView, corridorSurvey, durationText, gridSurvey, longestSide, photoFootprint, spiralSurvey, surveyFootprints, surveyPoints, surveyStats, SurveyTooLargeError, type SurveyPoint,
} from '../../src/mission/survey.ts'
import { displayUnits } from '../../src/util/units.ts'

const at = (lat: number, lng: number) => ({ lat, lng })
const AREA = [at(34.175, -118.4815), at(34.177, -118.4812), at(34.1768, -118.479), at(34.176, -118.4799), at(34.1749, -118.4788)]
const HOME = { lat: 34.174, lng: -118.483, alt: 250 }
const tags = (points: readonly SurveyPoint[]) => points.map((p) => p.tag).join(' ')
/** [tag, lat, lng] as TP gives them */
function expectPoints(points: readonly SurveyPoint[], expected: readonly (readonly [string, number, number])[]) {
  expect(tags(points)).toBe(expected.map((e) => e[0]).join(' '))
  points.forEach((p, i) => expect(distanceOf(p, at(expected[i]![1], expected[i]![2])), `point ${i}`).toBeLessThan(0.15))
}
/** A square by the UTM grid, whose corners are in meters from its bottom left one. */
const ORIGIN = toUtm(at(34.175, -118.4815))
const meters = (x: number, y: number) => fromUtm({ x: ORIGIN.x + x, y: ORIGIN.y + y, zone: ORIGIN.zone })
const from = (p: LatLng): number[] => {
  const u = toUtm(p, ORIGIN.zone)
  return [Math.round(u.x - ORIGIN.x) + 0, Math.round(u.y - ORIGIN.y) + 0]
}
const SQUARE = [meters(0, 0), meters(0, 100), meters(100, 100), meters(100, 0)]

describe('the lines', () => {
  it('are those of Titan Planner', () => {
    expectPoints(gridSurvey(AREA, { lineDistance: 60, photoDistance: 70, angle: 20, home: HOME }), [
      ['S', 34.174987, -118.48116], ['SM', 34.174987, -118.48116], ['M', 34.175321, -118.48102], ['M', 34.175918, -118.480771], ['M', 34.176514, -118.480522], ['ME', 34.176923, -118.480351], ['E', 34.176923, -118.480351],
      ['S', 34.176983, -118.481015], ['SM', 34.176983, -118.481015], ['M', 34.176691, -118.481137], ['ME', 34.176283, -118.481308], ['E', 34.176283, -118.481308],
      ['S', 34.176862, -118.479687], ['SM', 34.176862, -118.479687], ['M', 34.176336, -118.479907], ['M', 34.17574, -118.480156], ['M', 34.175144, -118.480406], ['ME', 34.174962, -118.480482], ['E', 34.174962, -118.480482],
      ['S', 34.174937, -118.479803], ['SM', 34.174937, -118.479803], ['M', 34.174966, -118.479791], ['M', 34.175562, -118.479541], ['ME', 34.175618, -118.479518], ['E', 34.175618, -118.479518],
      ['S', 34.175132, -118.479032], ['SM', 34.175132, -118.479032], ['ME', 34.174912, -118.479124], ['E', 34.174912, -118.479124], ['S', 34.176766, -118.479038], ['SM', 34.176766, -118.479038], ['ME', 34.176802, -118.479023], ['E', 34.176802, -118.479023],
    ])
  })
  it('are those of Titan Planner with lead ins, overshoots and lanes left out', () => {
    const o = { lineDistance: 45, angle: 100, overshoot: [15, -10], leadIn: [-12, 20], startFrom: 'TopRight', minLaneSeparation: 1, fromOvershoot: true } as const
    expectPoints(gridSurvey(AREA, o), [
      ['S', 34.176541, -118.479045], ['SM', 34.17657, -118.479259], ['ME', 34.176819, -118.481118], ['E', 34.176819, -118.481118], ['S', 34.176011, -118.481217], ['SM', 34.176011, -118.481217], ['ME', 34.175808, -118.479708],
      ['E', 34.175787, -118.479548], ['S', 34.174885, -118.478951], ['SM', 34.174914, -118.479165], ['ME', 34.175208, -118.48136], ['E', 34.175208, -118.48136], ['S', 34.176414, -118.481157], ['SM', 34.176414, -118.481157],
      ['ME', 34.176213, -118.47966], ['E', 34.176191, -118.4795], ['S', 34.175305, -118.479019], ['SM', 34.175334, -118.479234], ['ME', 34.175611, -118.481299], ['E', 34.175611, -118.481299],
    ])
  })
  it('keep a line through a corner, which Titan Planner loses', () => {
    // 100 m apart from the middle: one goes through both corners of the diamond
    const diamond = [meters(0, 100), meters(100, 0), meters(0, -100), meters(-100, 0)]
    const lines = gridSurvey(diamond, { lineDistance: 50, angle: 0 }).filter((p) => p.tag === 'SM' || p.tag === 'ME').map(from)
    const lengths = lines.filter((_, i) => i % 2 === 0).map(([, y], i) => Math.abs(y! - lines[i * 2 + 1]![1]!))
    expect(Math.max(...lengths)).toBeGreaterThan(150)
  })
  it('have photos only between their ends, also where those are inside the area', () => {
    const o = { lineDistance: 30, photoDistance: 7, leadIn: [-12, -20], overshoot: [-15, -8] } as const
    const points = gridSurvey(SQUARE, o)
    expect(points.filter((p) => p.tag === 'M').length).toBeGreaterThan(20)
    let way = 0
    for (let i = 0; i < points.length; i++) {
      if (points[i]!.tag !== 'SM') continue
      const end = points.findIndex((p, k) => k > i && p.tag === 'ME')
      const y = points.slice(i, end + 1).map((p) => toUtm(p, ORIGIN.zone).y)
      // one way all along, never back
      const steps = y.slice(1).map((v, k) => Math.sign(Math.round((v - y[k]!) * 1e4)))
      expect(new Set(steps.filter((d) => d !== 0)).size).toBe(1)
      expect(distanceOf(points[i]!, points[end]!)).toBeCloseTo(way++ % 2 === 0 ? 73 : 72, 0)
    }
    // a line that nothing is left of isn't flown
    expect(gridSurvey(SQUARE, { ...o, leadIn: [-60, -60], overshoot: [-60, -60] })).toEqual([])
    const triangle = gridSurvey([meters(0, 0), meters(200, 0), meters(0, 200)], { lineDistance: 20, leadIn: [-30, -30], overshoot: [-30, -30] })
    expect(triangle.filter((p) => p.tag === 'S')).toHaveLength(7)
  })
  it('are refused where there would be too many', () => {
    const big = [meters(0, 0), meters(0, 3000), meters(3000, 3000), meters(3000, 0)]
    const started = performance.now()
    expect(() => gridSurvey(big, { lineDistance: 0.1 })).toThrow(/more than 5000 lines: set the lines further apart/)
    expect(() => gridSurvey(big, { lineDistance: 20, photoDistance: 0.1 })).toThrow(SurveyTooLargeError)
    expect(() => corridorSurvey(big, 3000, { lineDistance: 0.1 })).toThrow(/lines/)
    expect(() => corridorSurvey(big, 100, { lineDistance: 50, photoDistance: 0.1 })).toThrow(/more than 50000 points: set the photos/)
    expect(() => spiralSurvey(big, { laps: 9999, clockwiseLaps: 0, closeFirstLap: false }, { lineDistance: 0.1 })).toThrow(SurveyTooLargeError)
    expect(performance.now() - started).toBeLessThan(4000)
    expect(gridSurvey(big, { lineDistance: 1 }).length).toBeGreaterThan(10000)
  })
  it('have their altitude, and are none without an area', () => {
    expect(new Set(gridSurvey(AREA, { altitude: 77 }).map((p) => p.alt))).toEqual(new Set([77]))
    expect(gridSurvey([], {})).toEqual([])
  })
  it('start out along the longest side', () => {
    const [a, b] = [at(34, -118), newpos(at(34, -118), 70, 500)]
    expect(longestSide([a, b, newpos(b, 200, 100)])).toBeCloseTo(250, 0)
    expect(longestSide([])).toBe(0)
  })
  it('cross from where the others end', () => {
    const one = gridSurvey(SQUARE, { lineDistance: 30 })
    const both = surveyPoints(SQUARE, { ...SURVEY_DEFAULTS, lineDistance: 30, crossGrid: true })
    expect(both.slice(0, one.length)).toEqual(one)
    const [a, b] = both.slice(one.length + 1).map(from)
    expect(a![1]).toBe(b![1])
    const corner = SQUARE.reduce((m, c) => (distanceOf(c, one.at(-1)!) < distanceOf(m, one.at(-1)!) ? c : m))
    expect(distanceOf(corner, both[one.length]!)).toBeLessThan(40)
  })
})

describe('a corridor', () => {
  const path = [meters(0, 0), meters(0, 200), meters(150, 200)]
  it('has lanes to and fro on both sides of the path', () => {
    const points = corridorSurvey(path, 80, { lineDistance: 40 })
    expect(tags(points)).toBe(Array(3).fill('S SM S ME E').join(' '))
    const corners = points.filter((p) => p.tag === 'S' || p.tag === 'E').map(from)
    expect(corners).toEqual([[-40, 0], [-40, 240], [150, 240], [150, 200], [0, 200], [0, 0], [40, 0], [40, 160], [150, 160]])
    expect(corridorSurvey(path, 80, { lineDistance: 40, startFrom: 'BottomLeft' }).filter((p) => p.tag === 'S').slice(0, 1).map(from)).toEqual([[150, 160]])
  })
  it('has its photos as far apart as asked', () => {
    const photos = corridorSurvey(path, 10, { lineDistance: 40, photoDistance: 33.5 }).filter((p) => p.tag === 'M')
    // counted back from each leg's end
    expect(photos.map(from)).toEqual([[0, 33], [0, 66], [0, 100], [0, 133], [0, 167], [16, 200], [50, 200], [83, 200], [117, 200]].map(([x, y]) => [expect.closeTo(x!, -0.5), expect.closeTo(y!, -0.5)]))
  })
  it('cuts off a sharp corner', () => {
    // a turn of 170 degrees, and one all the way back
    for (const last of [meters(35, 0), meters(0, 0)]) {
      const points = corridorSurvey([meters(0, 0), meters(0, 200), last], 100, { lineDistance: 50 })
      expect(Math.max(...points.map((p) => Math.abs(from(p)[0]!)))).toBeLessThan(90)
      expect(Math.max(...points.map((p) => from(p)[1]!))).toBeLessThan(212)
    }
    expect(corridorSurvey([meters(0, 0), meters(0, 200), meters(0, 0)], 40, { lineDistance: 40 }).map(from)).toEqual([[0, 0], [0, 0], [0, 200], [0, 0], [0, 0]])
  })
  it('can be one straight leg, or have a corner that is straight on', () => {
    expect(corridorSurvey([meters(0, 0), meters(0, 200)], 80, { lineDistance: 40 }).filter((p) => p.tag === 'S' || p.tag === 'E').map(from)).toEqual([[-40, 0], [-40, 200], [0, 200], [0, 0], [40, 0], [40, 200]])
    expect(corridorSurvey([meters(0, 0), meters(0, 100), meters(0, 200)], 80, { lineDistance: 40 }).slice(0, 5).map(from)).toEqual([[-40, 0], [-40, 0], [-40, 100], [-40, 200], [-40, 200]])
  })
})

describe('a spiral', () => {
  const points = (laps: number, clockwiseLaps = 0, closeFirstLap = false, photoDistance = 0) =>
    spiralSurvey(SQUARE, { laps, clockwiseLaps, closeFirstLap }, { lineDistance: 20, photoDistance, home: meters(-10, -10) })
  // its corners
  const spiral = (...o: Parameters<typeof points>) => points(...o).filter((p) => p.tag === 'S' || p.tag === 'E').map(from)
  it('goes round and in, counterclockwise, until nothing is left', () => {
    expect(spiral(2)).toEqual([[0, 0], [100, 0], [100, 100], [0, 100], [20, 20], [80, 20], [80, 80], [20, 80]])
    expect(spiral(200)).toHaveLength(12)
  })
  it('can close its first round and start clockwise', () => {
    expect(spiral(1, 0, true)).toEqual([[0, 100], [0, 0], [100, 0], [100, 100], [0, 100]])
    expect(spiral(1, 1, true)).toEqual([[0, 0], [0, 100], [100, 100], [100, 0], [0, 0]])
  })
  it('takes photos as far apart as asked, round the corners too', () => {
    const all = points(1, 0, true, 30)
    expect(tags(all)).toBe('S SM M M M M S M M M S M M M S M M M M ME E')
    expect(all.filter((p) => p.tag === 'M').slice(0, 5).map(from)).toEqual([[0, 100], [0, 70], [0, 40], [0, 10], [20, 0]])
    const { items } = surveyMission(all, { ...SURVEY_DEFAULTS, takeoffAndLand: false, photoDistance: 30 }, { frame: 3, home: HOME })
    expect(items.map((i) => C[i.command]).join(' ')).toBe('WP DIST WP WP WP WP DIST DIST')
    expect(items.filter((i) => i.command === Cmd.DO_SET_CAM_TRIGG_DIST).map((i) => i.p1)).toEqual([30, 0, 0])
  })
  it('starts a new line for each piece the area comes apart into', () => {
    // two squares with a narrow way between
    const dumbbell = [[0, 0], [100, 0], [100, 45], [200, 45], [200, 0], [300, 0], [300, 100], [200, 100], [200, 55], [100, 55], [100, 100], [0, 100]].map(([x, y]) => meters(x!, y!))
    const all = spiralSurvey(dumbbell, { laps: 2, clockwiseLaps: 0, closeFirstLap: false }, { lineDistance: 20, photoDistance: 10 })
    expect(all.filter((p) => p.tag === 'SM')).toHaveLength(3)
  })
})

describe('the camera', () => {
  const aw100 = CAMERAS[0]!
  it('sets how far apart photos and lines are', () => {
    expect(cameraView(aw100, 100)).toEqual({ width: expect.closeTo(123.2, 6), height: expect.closeTo(92.4, 6), resolution: expect.closeTo(92.4 / 3456, 9) })
    expect(cameraSpacing(aw100, 100, 50, 60)).toEqual({ photoDistance: expect.closeTo(46.2, 6), lineDistance: expect.closeTo(49.28, 6) })
    expect(cameraSpacing(aw100, 100, 50, 60, false)).toEqual({ photoDistance: expect.closeTo(61.6, 6), lineDistance: expect.closeTo(36.96, 6) })
    expect(cameraAngles(aw100).across).toBeCloseTo(63.27, 2)
  })
  it('sees as much ground as is under it', () => {
    const corners = photoFootprint(SQUARE[0]!, 100, 90, cameraAngles(aw100), () => 0)
    expect(corners.map(from)).toEqual([[46, -62], [46, 62], [-46, 62], [-46, -62]].map(([x, y]) => [expect.closeTo(x!, -0.5), expect.closeTo(y!, -0.5)]))
    // low over the ground, over ground under the sea, and over rising ground
    expect(distanceOf(SQUARE[0]!, photoFootprint(SQUARE[0]!, 5, 0, cameraAngles(aw100), () => 0)[0]!)).toBeCloseTo(3.85, 1)
    expect(distanceOf(SQUARE[0]!, photoFootprint(SQUARE[0]!, 0, 0, cameraAngles(aw100), () => -100)[0]!)).toBeCloseTo(77, 0)
    const [ahead, , behind] = photoFootprint(SQUARE[0]!, 100, 0, cameraAngles(aw100), (p) => Math.max(0, (p.lat - SQUARE[0]!.lat) * 111000 * 0.5))
    expect(distanceOf(SQUARE[0]!, ahead!)).toBeLessThan(distanceOf(SQUARE[0]!, behind!) - 10)
  })
  it('follows the altitude mode', () => {
    const points = gridSurvey(SQUARE, { altitude: 100, lineDistance: 50, photoDistance: 50 })
    const size = (frame: number, ground: number) => surveyFootprints(points, aw100, { frame, homeAsl: 250, ground: () => ground }).map((f) => distanceOf(f.corners[0]!, f.corners[2]!))[0]
    expect([size(3, 250), size(10, 300), size(3, 300), size(0, 50)].map((s) => Math.round(s ?? 0))).toEqual([154, 154, 77, 77])
    // at or under the ground there is none
    expect([size(0, 250), size(3, 350)]).toEqual([undefined, undefined])
    expect(surveyFootprints(points, aw100, { frame: 3, homeAsl: 0, ground: () => undefined })).toHaveLength(points.filter((p) => p.tag === 'M').length)
  })
})

describe('the numbers', () => {
  it('are worked out for the way there and back', () => {
    const points = gridSurvey(SQUARE, { lineDistance: 50, photoDistance: 25, home: SQUARE[0] })
    const flown = points.reduce((sum, p, i) => (i ? sum + distanceOf(points[i - 1]!, p) : 0), 0)
    const s = surveyStats(points, SQUARE, { speed: 5, photoDistance: 25, home: SQUARE[0], ground: (p) => (p.lat > SQUARE[0]!.lat + 1e-5 ? 30 : 20), resolution: 0.02 })
    expect(s.area).toBeCloseTo(10000, 3)
    expect(s.distance).toBeCloseTo(flown + distanceOf(SQUARE[0]!, points[0]!) + distanceOf(SQUARE[0]!, points.at(-1)!), 6)
    expect(s).toMatchObject({ lines: points.length && points.filter((p) => p.tag === 'S').length, photoInterval: 5, shutter: 500, ground: [20, 30] })
    expect(s.time).toBeCloseTo(s.distance / 4, 6)
    expect(s.turnDiameter).toBeCloseTo(5.1, 1)
  })
  it('have their times in words', () => {
    expect([5.25, 65, 3725, 59.999, 119.9, Infinity, NaN, -1].map(durationText)).toEqual(['5.25 s', '1:05 min', '1:02:05 h', '60.00 s', '2:00 min', '–', '–', '–'])
  })
})

const C: Record<number, string> = {
  [Cmd.WAYPOINT]: 'WP', [Cmd.SPLINE_WAYPOINT]: 'SPLINE', [Cmd.TAKEOFF]: 'TAKEOFF', [Cmd.RETURN_TO_LAUNCH]: 'RTL', [Cmd.LAND]: 'LAND', [Cmd.DO_SET_CAM_TRIGG_DIST]: 'DIST',
  [Cmd.DO_DIGICAM_CONTROL]: 'SHOOT', [Cmd.DO_REPEAT_SERVO]: 'PULSE', [Cmd.DO_SET_SERVO]: 'SERVO', [Cmd.DO_CHANGE_SPEED]: 'SPEED', [Cmd.CONDITION_YAW]: 'YAW',
}
describe('the mission', () => {
  const lines = { lineDistance: 60, photoDistance: 40, home: HOME }
  // two lines of two photos each
  const points = gridSurvey(SQUARE, lines)
  const mission = (s: Partial<SurveySettings> = {}, o = {}) => surveyMission(points, { ...SURVEY_DEFAULTS, ...lines, takeoffAndLand: false, ...s }, { frame: 3, home: HOME, ...o }).items
  const names = (items: ReturnType<typeof mission>) => items.map((i) => C[i.command]).join(' ')
  const count = points.filter((p) => p.tag === 'S').length
  const lane = (text: string) => Array(count).fill(text).join(' ')
  it('has the autopilot trigger the camera along each line', () => {
    const items = mission()
    // the first point of all is a waypoint before its trigger
    expect(names(items)).toBe(`${lane('WP DIST WP DIST')} DIST`)
    expect(items.filter((i) => i.command === Cmd.DO_SET_CAM_TRIGG_DIST).map((i) => [i.p1, i.p3])).toEqual([...Array(count).fill([[40, 1], [0, 1]]).flat(), [0, 1]])
  })
  it('or all the way', () => expect(names(mission({ onlyLines: false }))).toBe(`WP DIST ${lane('WP WP').slice(3)} DIST`))
  it('or stops at each photo', () => {
    const items = mission({ trigger: 'digicam' })
    expect(items.filter((i) => i.command === Cmd.DO_DIGICAM_CONTROL)).toHaveLength(points.filter((p) => p.tag === 'M').length)
    expect(items.find((i) => i.command === Cmd.DO_DIGICAM_CONTROL)).toMatchObject({ p1: 1, lat: 1, lng: 0 })
  })
  it('or works a servo', () => {
    const items = mission({ trigger: 'repeat servo' })
    expect(items.filter((i) => i.command === Cmd.DO_REPEAT_SERVO).slice(0, 2).map((i) => [i.p1, i.p2, i.p3, i.p4])).toEqual([[5, 1100, 999, 2], [5, 1100, 0, 2]])
    expect(mission({ trigger: 'repeat servo', onlyLines: false }).filter((i) => i.command === Cmd.DO_REPEAT_SERVO).every((i) => i.p3 === 1)).toBe(true)
    expect(mission({ trigger: 'set servo' }).filter((i) => i.command === Cmd.DO_SET_SERVO).slice(0, 2).map((i) => [i.p1, i.p2])).toEqual([[5, 1100], [5, 1900]])
  })
  it('takes off, sets the speed and sets it back, and lands', () => {
    const items = mission({ takeoffAndLand: true, setSpeed: true, speed: 7.5 }, { speedAfter: 10 })
    expect(names(items)).toBe(`TAKEOFF SPEED ${lane('WP DIST WP DIST')} DIST SPEED RTL`)
    expect([items[0]!.alt, items[0]!.p1, items[1]!.p2, items.at(-2)!.p2]).toEqual([30, 20, 7.5, 10])
    expect(mission({ takeoffAndLand: true, returnToLaunch: false }).at(-1)).toMatchObject({ command: Cmd.LAND, lat: HOME.lat, lng: HOME.lng, alt: 0 })
    // in Absolute the heights above home are above sea level
    const asl = mission({ takeoffAndLand: true, returnToLaunch: false }, { frame: 0 })
    expect([asl[0]!.alt, asl.at(-1)!.alt, asl.every((i) => i.frame === 0)]).toEqual([280, 250, true])
    expect([missionSpeed((n) => (n === 'WPNAV_SPEED' ? 500 : undefined)), missionSpeed((n) => (n === 'WP_SPD' ? 6 : undefined)), missionSpeed(() => undefined)]).toEqual([5, 6, undefined])
  })
  it('holds a heading, waits, or flies splines', () => {
    expect(names(mission({ holdHeading: true, heading: 45 }).slice(0, 2))).toBe('YAW WP')
    expect(mission({ delay: 2.5, spline: true }).filter((i) => i.command === Cmd.WAYPOINT).every((i) => i.p1 === 2.5)).toBe(true)
    expect(names(mission({ spline: true })).startsWith('SPLINE DIST WP DIST SPLINE')).toBe(true)
  })
  it('keeps an altitude with decimals', () => {
    expect(surveyMission(gridSurvey(SQUARE, { ...lines, altitude: 52.7 }), { ...SURVEY_DEFAULTS }, { frame: 3, home: HOME }).items[1]!.alt).toBe(52.7)
  })
  it('is split into flights that miss no line', () => {
    for (const [area, lineDistance] of [[AREA, 12], [AREA, 25], [SQUARE, 9]] as const)
      for (const flights of [1, 2, 3, 4, 7]) {
        const all = gridSurvey(area, { ...lines, lineDistance })
        const parts = splitSurvey(all, flights)
        expect(parts.length).toBeGreaterThan(flights / 2)
        // each starts at the end of the last one's last line
        parts.slice(1).forEach((part, i) => expect([part[0], part[1]!.tag]).toEqual([parts[i]!.at(-1), 'S']))
        expect(parts.flatMap((part, i) => part.slice(i ? 1 : 0))).toEqual(all)
      }
  })
  it('is split at a corner where the whole of it is one line', () => {
    const all = spiralSurvey(SQUARE, { laps: 4, clockwiseLaps: 0, closeFirstLap: false }, { lineDistance: 10, photoDistance: 20 })
    const parts = splitSurvey(all, 3)
    expect(parts).toHaveLength(3)
    parts.forEach((part) => expect([part[0]!.tag, part[1]!.tag, part.at(-2)!.tag, part.at(-1)!.tag]).toEqual(['S', 'SM', 'ME', 'E']))
    parts.slice(1).forEach((part, i) => expect(from(part[0]!)).toEqual(from(parts[i]!.at(-1)!)))
    expect(parts.flat().filter((p) => p.tag === 'M')).toEqual(all.filter((p) => p.tag === 'M'))
  })
  it('jumps to each flight in turn', () => {
    const all = gridSurvey(AREA, { ...lines, lineDistance: 20 })
    const { items, jumps } = surveyMission(all, { ...SURVEY_DEFAULTS, flights: 3 }, { frame: 3, home: HOME, rows: 4 })
    expect(jumps.map((j) => [j.command, j.p2])).toEqual([[Cmd.DO_JUMP, 1], [Cmd.DO_JUMP, 1], [Cmd.DO_JUMP, 1]])
    const rows = [...jumps, ...Array<undefined>(4).fill(undefined), ...items]
    for (const j of jumps) expect(rows[j.p1 - 1]?.command).toBe(Cmd.TAKEOFF)
    expect(new Set(jumps.map((j) => j.p1)).size).toBe(3)
    expect(surveyMission(all, SURVEY_DEFAULTS, { frame: 3, home: HOME }).jumps).toEqual([])
  })
  it('is simpler from the Simple Grid', () => {
    const simple = simpleSurveyMission(points, 5.5, false, 3)
    expect([simple[0]!.p1, simple[0]!.p2, simple.length]).toEqual([1, 5.5, 1 + count * 2])
    expect(simpleSurveyMission(points, 5, true, 3)).toHaveLength(1 + count * 2 + points.filter((p) => p.tag === 'M').length)
  })
})

describe('the files', () => {
  const settings: SurveySettings = {
    ...SURVEY_DEFAULTS, camera: 'Canon S110 & S120', altitude: 120.5, angle: 33.25, overshoot: [10, 20], leadIn: [-5, 5], startFrom: 'TopLeft', trigger: 'repeat servo', photoDistance: 46.2, flights: 2,
    speed: 12, holdHeading: true, heading: 90, crossGrid: true, showFootprints: true,
  }
  it('a survey comes back as it was', () => {
    const xml = writeSurvey(AREA, settings)
    expect(xml.split('\r\n').slice(0, 14)).toEqual([
      '<?xml version="1.0" encoding="utf-8"?>', '<GridData xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">', '  <poly>', '    <PointLatLngAlt>',
      '      <Lat>34.175</Lat>', '      <Lng>-118.4815</Lng>', '      <Alt>0</Alt>', '      <Tag />', '      <Tag2 />', '      <color />', '    </PointLatLngAlt>', '    <PointLatLngAlt>', '      <Lat>34.177</Lat>', '      <Lng>-118.4812</Lng>',
    ])
    expect(xml).toContain('  <camera>Canon S110 &amp; S120</camera>\r\n  <alt>120.5</alt>\r\n  <angle>33.25</angle>\r\n  <camdir>true</camdir>')
    expect(readSurvey(xml)).toEqual({ area: AREA, settings })
    // what Titan Planner's file has no place for
    expect(xml).not.toMatch(/corridor|optimize/)
    const corridor: SurveySettings = { ...settings, pattern: 'corridor', width: 60, fromOvershoot: true, trigger: 'set servo' }
    expect(readSurvey(writeSurvey([], corridor))).toEqual({ area: [], settings: corridor })
    expect(() => readSurvey('<Cameras />')).toThrow()
  })
  it('a survey has the altitude and the speed in the units shown', () => {
    const units = displayUnits({ distunits: 'Feet', speedunits: 'kph' })
    const xml = writeSurvey(AREA, { ...settings, altitude: 100 / units.dist.multiplier }, units)
    expect(xml).toContain('<alt>100</alt>')
    expect(xml).toContain('<speed>43.2</speed>')
    const { altitude, speed } = readSurvey(xml, units).settings
    expect([altitude, speed]).toEqual([expect.closeTo(30.48, 5), expect.closeTo(12, 9)])
  })
  it('the cameras come back as they were, over the built in ones', () => {
    const own = [{ ...CAMERAS[0]!, focalLength: 6.5 }, { name: 'Mine <é>', focalLength: 3, sensorWidth: 6.2372, sensorHeight: 4, imageWidth: 100, imageHeight: 50 }]
    const xml = writeCameras(own)
    expect(xml).toContain('<name>Mine &lt;&#xE9;&gt;</name>')
    expect(readCameras(xml)).toEqual(own)
    expect(withCameras(own)).toHaveLength(CAMERAS.length + 1)
    expect(withCameras(own)[0]!.focalLength).toBe(6.5)
    expect(readCameras('<Cameras><Camera><name>a</name><flen>x</flen></Camera><Camera><name>b</name><flen>2</flen></Camera></Cameras>').map((c) => c.name)).toEqual(['b'])
    expect(readCameras('<Cameras />')).toEqual([])
  })
})
