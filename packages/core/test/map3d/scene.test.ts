/** TP MissionPlannerTests/Controls: Map3DTerrainTests.cs from VehicleTrackerTests on, TailsitterFrameTests.cs, VehiclePositionTests.cs; and what TP has no tests for. */
import { describe, expect, it } from 'vitest'
import { between, expectedFrame, fromEuler, pitchedUp, SETTLE_MS, TailsitterFrame, toEuler, type Expect } from '../../src/map3d/attitude.ts'
import { chase, dragged, firstPerson, forwardOf, lookFrom, MapFollower, orbit, viewMatrix, zoomed } from '../../src/map3d/camera.ts'
import { CLOUD_LAYERS, CLOUD_SEED, CLOUD_TEXTURE, cloudBase, cloudCover, cloudCoverages, cloudTexture, DEFAULT_DENSITY, MAX_DENSITY } from '../../src/map3d/clouds.ts'
import { WorldFrame } from '../../src/map3d/frame.ts'
import { GroundPatches } from '../../src/map3d/ground.ts'
import { multiply, perspective, toScreen } from '../../src/map3d/matrix.ts'
import { beaconPulse, drawHeight, homeReference, MARKER_FADE, markerOpacity, navigationTarget, planLine, scenePoints, targetPoints } from '../../src/map3d/mission.ts'
import { flatNormals, modelFor, packModel, parseStl, unpackModel } from '../../src/map3d/model.ts'
import { FRESH_MS, HIGH_LATENCY_FRESH_MS, positionKnown } from '../../src/map3d/place.ts'
import { FrameStats } from '../../src/map3d/stats.ts'
import { VehicleTracker, type Fix } from '../../src/map3d/tracker.ts'
import { facingCircle, sceneTraffic, trafficColor, trafficLines } from '../../src/map3d/traffic.ts'
import { directionLine, Trail, turnArc } from '../../src/map3d/trail.ts'
import { MAV_CMD, MAV_FRAME, MAV_TYPE } from '../../src/mavlink/generated/enums.ts'
import { distanceOf, newpos } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import type { Plane } from '../../src/outputs/adsb/plane.ts'

const still = { x: 0, y: 0, z: 0 }
const here = { lat: 40, lng: -105, alt: 1700 }
const frameAt = (lat = 40, lng = -105) => {
  const f = new WorldFrame()
  f.update(lat, lng)
  return f
}
const fix = (o: Partial<Fix> = {}): Fix => ({ position: here, time: 0, velocity: still, roll: 0, pitch: 0, yaw: 0, navBearing: 0, gpsHeading: 0, armed: true, ...o })

describe('VehicleTracker', () => {
  const gap = (armed: boolean, meters: number) => {
    const f = frameAt()
    const t = new VehicleTracker()
    t.update(f, fix({ armed }), 1600, true, 0)
    const next = { ...newpos(here, 0, meters), alt: 1700 }
    t.update(f, fix({ armed, position: next, time: 16 }), 1600, true, 16)
    const p = f.toLocal(next.lat, next.lng)
    return Math.hypot(t.x - p.x, t.y - p.y)
  }
  it('disarmed goes straight to its fix', () => expect(gap(false, 50)).toBeLessThan(0.01))
  it('armed a short move is eased', () => expect(gap(true, 50)).toBeGreaterThan(1))
  it('armed a jump of over a hundred meters is jumped to', () => expect(gap(true, 500)).toBeLessThan(0.01))
  it('moves on by its velocity between two fixes, and not for long after the last', () => {
    const f = frameAt()
    const t = new VehicleTracker()
    const moving = fix({ velocity: { x: 20, y: 0, z: 0 } })
    const at = (now: number) => {
      t.reset()
      t.update(f, moving, 1600, true, now)
      return t.y
    }
    expect(at(100) - at(0)).toBeCloseTo(2, 1)
    expect(at(61_000)).toBeCloseTo(at(60_000), 3)
  })
})

describe('TailsitterFrame', () => {
  const reported = (airframe: number, hover: boolean, angle = 90) => (hover ? airframe - angle : airframe)
  it('Euler angles round trip and pitching up ninety puts the nose up', () => {
    const e = toEuler(fromEuler(20, -35, 140))
    expect([e.roll, e.pitch, e.yaw].map((v) => +v.toFixed(9))).toEqual([20, -35, 140])
    const m = pitchedUp(fromEuler(0, 0, 0), 90)
    expect([m[0], m[3], m[6]].map((v) => Math.round(v! * 1e9) / 1e9 + 0)).toEqual([0, 0, -1])
    expect(between(m, fromEuler(0, 0, 0))).toBeCloseTo(90, 6)
  })
  it('first takes the frame its state says', () => {
    const f = new TailsitterFrame()
    for (const [e, hover] of [['hover', true], ['wing', false], ['either', false]] as const) {
      f.clear()
      f.update(e, 90, 0, 0, 0, 0)
      expect(f.hover).toBe(hover)
    }
  })
  it('the hover frame is found where the transition into hover ends', () => {
    for (const angle of [90, 93.5]) {
      const f = new TailsitterFrame()
      for (let a = 0; a <= 90; a += 5) {
        f.update(a === 0 ? 'wing' : 'hover', angle, 0, reported(a, a > 50, angle), 0, a * 20)
        expect([a, f.hover]).toEqual([a, a > 50])
      }
    }
  })
  it('the wing frame is found where the transition out of hover ends', () => {
    const f = new TailsitterFrame()
    for (let a = 90; a >= 0; a -= 5) {
      f.update(a === 90 ? 'hover' : 'wing', 90, 3, reported(a, a >= 50), 250, (90 - a) * 20)
      expect([a, f.hover]).toEqual([a, a >= 50])
    }
  })
  it('a change is found before the mode shows it', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 88, 40, 0)
    expect(f.hover).toBe(false)
    f.update('wing', 90, 0, -2, 40, 100)
    expect(f.hover).toBe(true)
    f.update('hover', 90, 0, -2, 40, 900)
    expect(f.hover).toBe(true)
  })
  it('maneuvers are not taken for a change', () => {
    let seed = 3
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const limit = (v: number) => Math.max(-45, Math.min(45, v))
    for (const e of ['hover', 'either'] as const) {
      const f = new TailsitterFrame()
      let roll = 0, pitch = 0, yaw = 0
      f.update('hover', 90, 0, 0, 0, 0)
      for (let i = 1; i <= 2000; i++) {
        roll = limit(roll + (random() - 0.5) * 30)
        pitch = limit(pitch + (random() - 0.5) * 30)
        yaw = (yaw + (random() - 0.5) * 30 + 360) % 360
        f.update(e, 90, roll, pitch, yaw, i * 100)
        expect(f.hover).toBe(true)
      }
    }
  })
  it('the state is taken when no change is seen in time', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 0, 0, 0)
    expect(f.update('hover', 90, 0, 0, 0, 1000)).toBe(0)
    expect(f.update('hover', 90, 0, 0, 0, 900 + SETTLE_MS)).toBe(0)
    expect(f.hover).toBe(false)
    expect(f.update('hover', 92, 0, 0, 0, 1000 + SETTLE_MS)).toBe(92)
    expect(f.hover).toBe(true)
  })
  it('a mode that flies both never settles', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 0, 0, 0)
    for (let i = 1; i < 60; i++) expect(f.update('either', 90, 0, 0, 0, i * 1000)).toBe(0)
    expect(f.hover).toBe(false)
  })
  it('its VTOL state decides, else its mode', () => {
    expect([expectedFrame(18), expectedFrame(10), expectedFrame(5), expectedFrame(5, 3), expectedFrame(18, 4), expectedFrame(18, 0)]).toEqual(['hover', 'either', 'wing', 'hover', 'wing', 'hover'])
  })
})

describe('TailsitterModel', () => {
  function flying() {
    const f = frameAt()
    const t = new VehicleTracker()
    let now = 0
    return {
      t, go: (roll: number, pitch: number, yaw: number, smooth: boolean, expect?: Expect, step = 16) =>
        t.update(f, fix({ roll, pitch, yaw, time: now }), 1600, smooth, (now += step), expect && { expect, hoverAngle: 90 }),
      model: () => pitchedUp(fromEuler(t.model.roll, t.model.pitch, t.model.yaw), t.model.noseUp),
    }
  }
  const airframe = (roll: number, pitch: number, yaw: number, up = 0) => pitchedUp(fromEuler(roll, pitch, yaw), up)
  it('anything else is drawn as reported', () => {
    const { t, go } = flying()
    go(10, 20, 30, false)
    expect(t.model.noseUp).toBe(0)
    expect([t.model.roll, t.model.pitch, t.model.yaw].map((v) => +v.toFixed(4))).toEqual([10, 20, 30])
  })
  it('hovering the model is nose up', () => {
    for (const smooth of [false, true]) {
      const { go, model } = flying()
      go(5, -3, 120, smooth, 'hover')
      expect(between(model(), airframe(5, -3, 120, 90))).toBeLessThan(0.01)
    }
  })
  it('the model turns with the airframe through the change of frame', () => {
    const { go, model } = flying()
    go(0, 0, 45, false, 'wing')
    for (let a = 5; a <= 90; a += 5) {
      go(0, a <= 50 ? a : a - 90, 45, false, 'hover')
      expect(between(model(), airframe(0, a, 45))).toBeLessThan(0.01)
    }
  })
  it('smoothed the model holds still through the change of frame', () => {
    const { go, model } = flying()
    for (let i = 0; i < 20; i++) {
      go(0, i < 10 ? 88 : -2, 40, true, i < 10 ? 'wing' : 'hover')
      expect(between(model(), airframe(0, 88, 40))).toBeLessThan(0.5)
    }
  })
  it('smoothed past the frame limit the model eases on without a jump', () => {
    const { go, model } = flying()
    go(0, 0, 0, true, 'wing')
    const before = model()
    go(0, 70, 0, true, 'wing')
    const gap = between(before, airframe(0, 70, 0))
    expect(between(before, model())).toBeLessThan(gap)
    expect(between(model(), airframe(0, 70, 0))).toBeLessThan(gap)
  })
  it('on its tail on the wing roll and yaw hold still', () => {
    const { go, model } = flying()
    for (let i = 0; i < 40; i++) {
      go(i % 2 ? 40 : 0, 89, i % 2 ? 70 : 30, true, 'wing')
      expect(between(model(), airframe(0, 89, 30))).toBeLessThan(2)
    }
  })
  it('known late as a tailsitter the model turns nose up over time', () => {
    const { t, go } = flying()
    go(0, 0, 0, true)
    go(0, 0, 0, true, 'hover')
    expect(t.model.noseUp).toBeLessThan(30)
    for (let i = 0; i < 150; i++) go(0, 0, 0, true, 'hover', 20)
    expect(Math.abs(t.model.noseUp - 90)).toBeLessThan(0.5)
  })
})

describe('VehiclePosition', () => {
  const now = 1_000_000_000
  const at = (ago: number, lat = 514000000, lng = -9000000, fixType?: number) => ({ time: now - ago * 1000, lat, lng, ...(fixType !== undefined && { fix: fixType }) })
  it('nothing said is no position', () => expect(positionKnown(now)).toBe(false))
  it('an estimate away from zero is a position', () => {
    expect([at(1), at(1, 0, 0), at(1, 0x7fffffff, 0x7fffffff)].map((e) => positionKnown(now, e))).toEqual([true, false, false])
  })
  it('a GPS counts only with a fix', () => {
    expect(positionKnown(now, at(1, 0, 0), at(1, undefined, undefined, 1))).toBe(false)
    expect(positionKnown(now, at(1, 0, 0), at(1, undefined, undefined, 2))).toBe(true)
    expect(positionKnown(now, undefined, at(1, undefined, undefined, 3))).toBe(true)
  })
  it('an old report is no position', () => {
    expect(positionKnown(now, at(60), at(60, undefined, undefined, 3))).toBe(false)
    expect(positionKnown(now, at(FRESH_MS / 1000 - 1))).toBe(true)
  })
  it('a high latency report lasts longer', () => {
    expect([at(60), at(HIGH_LATENCY_FRESH_MS / 1000 + 1), at(1, 0, 0)].map((h) => positionKnown(now, undefined, undefined, h))).toEqual([true, false, false])
  })
})

describe('markers and beacons', () => {
  it('markers fade as the vehicle nears them', () => {
    expect([3, 1, 0.25, 0].map((k) => markerOpacity(MARKER_FADE * k))).toEqual([1, 1, 0, 0])
    let last = 0
    for (let d = MARKER_FADE / 4 + 1; d < MARKER_FADE; d++) {
      const o = markerOpacity(d)
      expect(o > last && o < 1).toBe(true)
      last = o
    }
  })
  it('a ring grows to the full size and fades out', () => {
    expect(beaconPulse(0).scale).toBeLessThan(0.2)
    expect(beaconPulse(0).opacity).toBeGreaterThan(0.5)
    expect(beaconPulse(1).scale).toBeCloseTo(1, 9)
    expect(beaconPulse(1).opacity).toBeCloseTo(0, 6)
    for (let a = 0.05; a <= 1; a += 0.05) {
      expect(beaconPulse(a).scale).toBeGreaterThan(beaconPulse(a - 0.05).scale)
      expect(beaconPulse(a).opacity).toBeLessThan(beaconPulse(a - 0.05).opacity)
    }
  })
})

describe('CloudField', () => {
  it('the lowest layer clears the vehicle and the ground', () => {
    expect([cloudBase(100, 150), cloudBase(100, 3000)]).toEqual([1600, 4000])
    CLOUD_LAYERS.forEach((l, i) => i && expect(l.height).toBeGreaterThan(CLOUD_LAYERS[i - 1]!.height))
  })
  it('the texture tiles without a seam and has clouds and gaps', () => {
    const n = 128
    const d = cloudTexture(n, 7)
    expect(Math.min(...d)).toBeCloseTo(0, 6)
    expect(Math.max(...d)).toBeCloseTo(1, 6)
    let inside = 0, across = 0
    for (let y = 0; y < n; y++) {
      for (let x = 1; x < n; x++) inside = Math.max(inside, Math.abs(d[y * n + x]! - d[y * n + x - 1]!))
      across = Math.max(across, Math.abs(d[y * n]! - d[y * n + n - 1]!), Math.abs(d[y]! - d[(n - 1) * n + y]!))
    }
    expect(across).toBeLessThanOrEqual(inside * 1.2)
    const mean = d.reduce((a, b) => a + b, 0) / d.length
    expect(Math.sqrt(d.reduce((a, v) => a + (v - mean) ** 2, 0) / d.length)).toBeGreaterThan(0.1)
    const cloudy = d.filter((v) => v > CLOUD_LAYERS[0]!.coverage).length / d.length
    expect(cloudy > 0.15 && cloudy < 0.85).toBe(true)
  })
  it('density scales the share of sky each layer covers', () => {
    const n = CLOUD_TEXTURE
    const d = cloudTexture(n, CLOUD_SEED)
    const at = (density: number) => cloudCoverages(d, n, density)
    CLOUD_LAYERS.forEach((l, i) => {
      const full = cloudCover(l, d, n, l.coverage)
      expect(Math.abs(at(MAX_DENSITY)[i]! - l.coverage)).toBeLessThan(0.002)
      expect(Math.abs(cloudCover(l, d, n, at(DEFAULT_DENSITY)[i]!) - (full * DEFAULT_DENSITY) / MAX_DENSITY)).toBeLessThan(full * 0.01)
      expect(Math.abs(cloudCover(l, d, n, at(40)[i]!) - full * 0.4)).toBeLessThan(full * 0.01)
      expect(cloudCover(l, d, n, at(0)[i]!)).toBeCloseTo(0, 6)
    })
  })
})

it('FrameStats keeps the latest frames oldest first', () => {
  const s = new FrameStats(4)
  for (let i = 1; i <= 6; i++) s.add(10 * i, i)
  expect([0, 1, 2, 3].map((i) => [s.interval(i), s.cpu(i)])).toEqual([[30, 3], [40, 4], [50, 5], [60, 6]])
  expect([s.averageFps(), s.lowFps(), s.currentFps(2), s.meanCpu(2)].map((v) => +v.toFixed(6))).toEqual([1000 / 45, 1000 / 60, 1000 / 55, 5.5].map((v) => +v.toFixed(6)))
})

const item = (command: number, lat: number, lng: number, alt: number, frame: number = MAV_FRAME.GLOBAL_RELATIVE_ALT): MissionItem =>
  ({ command, frame, lat, lng, alt, p1: 0, p2: 0, p3: 0, p4: 0 }) as MissionItem
const ground = (lat: number) => 100 + (lat - 40) * 10_000

describe('the mission', () => {
  const home = { lat: 40, lng: -105, alt: 90 }
  const items = [
    item(MAV_CMD.WAYPOINT, 40, -105, 90, MAV_FRAME.GLOBAL), item(MAV_CMD.TAKEOFF, 0, 0, 50), item(MAV_CMD.WAYPOINT, 40.01, -105, 50),
    item(MAV_CMD.DO_SET_ROI, 40.02, -105.01, 0), item(MAV_CMD.DO_SET_ROI_LOCATION, 40.02, -105.02, 0),
    item(MAV_CMD.WAYPOINT, 40.02, -105, 60, MAV_FRAME.GLOBAL_TERRAIN_ALT), item(MAV_CMD.WAYPOINT, 40.03, -105, 700, MAV_FRAME.GLOBAL),
  ].map((i, seq) => ({ seq, item: i }))
  const points = scenePoints(home, undefined, items)
  it('labels home, items by their number and regions of interest', () => {
    expect(points.map((p) => p.label)).toEqual(['H', '2', 'R', 'R', '5', '6'])
  })
  it('draws each at its frame\'s height', () => {
    const ref = homeReference(home, ground)
    expect(ref).toBe(100)
    expect([0, 1, 4, 5].map((i) => Math.round(drawHeight(points[i]!, ref, ground)))).toEqual([100, 150, 360, 700])
    expect(drawHeight(points[1]!, homeReference(home, () => undefined), () => undefined)).toBe(140)
  })
  it('the line goes through what is flown to, not to a region of interest, and follows the ground', () => {
    const { path, complete } = planLine(points, 100, ground)
    expect(complete).toBe(true)
    expect(path[0]).toMatchObject({ lat: 40.01, alt: 150 })
    expect(path.at(-1)).toMatchObject({ lat: 40.03, alt: 700 })
    expect(path.every((p) => p.lng === -105)).toBe(true)
    const middle = path.find((p) => p.lat > 40.0149)!
    // 100 m up the ground, and the height over it half way from -50 to 60
    expect(Math.abs(middle.alt - (ground(middle.lat) - 50 + 110 * ((middle.lat - 40.01) / 0.01)))).toBeLessThan(1)
    expect(planLine(points, 100, () => undefined).complete).toBe(false)
  })
  it('P-FIX-41: the bearing line goes to the waypoint the vehicle flies to', () => {
    // item 5 of a mission with items that have no place, which an index would miss
    expect(navigationTarget('Auto', 5, points)).toMatchObject({ lat: 40.02, lng: -105 })
    expect(navigationTarget('Auto', 1, points)).toBeUndefined()
    expect(navigationTarget('RTL', 5, points)).toMatchObject({ kind: 'home' })
    expect(navigationTarget('FBWA', 5, points)).toBeUndefined()
    const guided = targetPoints('Guided', item(MAV_CMD.WAYPOINT, 40.005, -105, 30), undefined, 90)
    expect(navigationTarget('Guided', 5, [...points, ...guided])).toMatchObject({ label: 'G', alt: 30, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT })
  })
  it('a target the vehicle reports is drawn once, at its height above home', () => {
    const g = item(MAV_CMD.WAYPOINT, 40.005, -105, 30)
    expect(targetPoints('Guided', g, { lat: 40.005, lng: -105, alt: 120 }, 90)).toHaveLength(1)
    expect(targetPoints('Auto', undefined, { lat: 40.01, lng: -105, alt: 140 }, 90)).toMatchObject([{ kind: 'target', alt: 50 }])
  })
})

describe('the trail', () => {
  it('P-FIX-10: keeps its length when the limit changes as it grows, and through a move of the origin', () => {
    const f = frameAt()
    const trail = new Trail()
    for (let i = 0; i < 500; i++) trail.record(f, { x: i, y: 0, z: 10 }, true, true, i < 300 ? 200 : i < 400 ? 50 : 3000)
    expect(trail.count).toBe(50 + 100)
    const line = trail.line(f, { x: 500, y: 0, z: 10 }, false, still)
    expect(line.length).toBe(151 * 3)
    for (let i = 3; i < line.length - 3; i += 3) expect(line[i]! - line[i - 3]!).toBeCloseTo(1, 6)
    const before = f.originN
    f.update(40.2, -105)
    expect(trail.line(f, still, false, still)[1]).toBeCloseTo(before - f.originN, 3)
  })
  it('waits for a height, stops disarmed, and smoothed it ends at the vehicle', () => {
    const f = frameAt()
    const trail = new Trail()
    for (let i = 0; i < 100; i++) trail.record(f, { x: i, y: i % 2, z: i < 20 ? 0 : 10 }, true, true, 3000)
    expect(trail.count).toBe(100 - 20 - 29)
    trail.record(f, { x: 0, y: 0, z: 10 }, true, false, 3000)
    expect(trail.count).toBe(51)
    const line = trail.line(f, { x: 100, y: 0, z: 10 }, true, { x: 0, y: 10, z: 0 })
    expect(line.slice(-3).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([100, 0, 10])
    expect(line.every(Number.isFinite)).toBe(true)
  })
  it('the bearing lines are 100 m long and the arc turns to the side of the radius', () => {
    expect(directionLine(still, 90, 0).map(Math.round)).toEqual([0, 0, 0, 100, 0, 0])
    expect(turnArc(still, 0, 0.5, 0)).toEqual([])
    expect(turnArc(still, 0, Infinity, 0)).toEqual([])
    const right = turnArc(still, 0, 100, 0)
    expect(right.at(-3)).toBeGreaterThan(50)
    expect(turnArc(still, 0, -100, 0).at(-3)).toBeLessThan(-50)
    let length = 0
    for (let i = 3; i < right.length; i += 3) length += Math.hypot(right[i]! - right[i - 3]!, right[i + 1]! - right[i - 2]!)
    expect(length).toBeCloseTo(200, 0)
  })
})

describe('cameras', () => {
  const v = { x: 10, y: 20, z: 100, roll: 30, pitch: 0, yaw: 90 }
  it('chase is behind the heading, orbit on a fixed side', () => {
    const c = chase(v, 10, 2, 0)
    expect([c.eye.x, c.eye.y, c.eye.z].map((n) => +n.toFixed(6))).toEqual([0, 20, 102])
    const o = orbit(v, 10, 2, 0)
    expect([o.eye.x, o.eye.y].map((n) => +n.toFixed(6))).toEqual([10, 10])
  })
  it('first person looks along the nose, rolls with it and stays out of the ground', () => {
    const c = firstPerson(v, 150)
    expect(c.eye.z).toBe(150)
    expect(forwardOf(c).x).toBeCloseTo(1, 9)
    const vp = multiply(perspective(1, 1, 0.1, 1000), viewMatrix(c))
    // rolled right, the horizon to the right is higher in the picture
    const p = toScreen(vp, { x: c.eye.x + 100, y: c.eye.y - 20, z: c.eye.z }, 100, 100)!
    expect(p.x).toBeGreaterThan(50)
    expect(p.y).toBeLessThan(50)
  })
  it('dragging and the wheel do not snap what the dialog allows back into their own limits', () => {
    expect(dragged({ distance: 1, height: 50, angle: 0 }, 10, 1)).toMatchObject({ angle: 5, height: 50 })
    expect(dragged({ distance: 1, height: 50, angle: 0 }, 0, -10).height).toBeCloseTo(49.95)
    expect(zoomed({ distance: 60, height: 0, angle: 0 }, 1).distance).toBeCloseTo(59.9)
    expect(zoomed({ distance: 0.1, height: 0, angle: 0 }, 5).distance).toBe(0.1)
  })
  it('disconnected it follows the 2D map once that rests, or at once after a jump', () => {
    const f = new MapFollower()
    const go = (lat: number, now: number) => f.update({ lat, lng: 0.1 }, now, distanceOf)!.lat
    expect(go(40, 0)).toBe(40)
    expect(go(40.005, 100)).toBe(40)
    expect(go(40.005, 1000)).toBe(40)
    expect(go(40.005, 1200)).toBe(40.005)
    expect(go(41, 1300)).toBe(41)
  })
  it('looks from a point', () => expect(lookFrom(still, 0, 90).look.z).toBeCloseTo(100, 9))
})

describe('aircraft', () => {
  const now = 2_000_000
  const plane = (o: Partial<Plane>): Plane => ({
    id: 'ABC123', callsign: 'TEST1', lat: 40, lng: -105, alt: 2000, heading: 90, trackKnown: true, speed: 100, verticalSpeed: 0, squawk: 1200, category: 'A3', type: 'B738',
    onGround: false, threat: 0, source: 'api', time: now, positionTime: now, ...o,
  })
  it('goes by distance from red to green, gray on the ground', () => {
    expect([1000, 5000, 7500, 10_000, 15_000, 20_000, 40_000].map((d) => trafficColor(d, false))).toEqual([[1, 0, 0], [1, 0, 0], [1, 0.5, 0], [1, 1, 0], [0.5, 1, 0], [0, 1, 0], [0, 1, 0]])
    expect(trafficColor(1000, true)).toEqual([0.7, 0.7, 0.7])
  })
  it('leaves out the far and the stale, carries the rest on and puts the far ones first', () => {
    const list = sceneTraffic([plane({ id: '1' }), plane({ id: '2', lat: 40.1 }), plane({ id: '3', lat: 41 }), plane({ id: '4', time: now - 31_000 }), plane({ id: '5', lat: 0, lng: 0 })], here, 500, true, now + 5000, () => undefined)
    expect(list.map((a) => a.plane.id)).toEqual(['2', '1'])
    expect(list[1]!.distance).toBeGreaterThan(490)
    expect(list[1]!.radius).toBe(250)
    const parked = sceneTraffic([plane({ onGround: true, alt: 0 })], here, 500, true, now + 5000, () => 1600)[0]!
    expect([parked.position.alt, parked.radius]).toEqual([1610, 50])
  })
  it('the circle faces the camera', () => {
    const c = facingCircle({ x: 100, y: 50, z: 20 }, 10, still)
    for (let i = 0; i < c.length; i += 3) {
      const d = [c[i]! - 100, c[i + 1]! - 50, c[i + 2]! - 20] as const
      expect(Math.hypot(...d)).toBeCloseTo(10, 6)
      expect(d[0] * 100 + d[1] * 50 + d[2] * 20).toBeCloseTo(0, 4)
    }
  })
  it('the tooltip says what TP\'s does', () => {
    const u = { alt: 1, altUnit: 'm', dist: 1, distUnit: 'm', speed: 1, speedUnit: 'm/s' }
    expect(trafficLines(plane({ threat: 2 }), 1234, 1700, u)).toEqual(['ICAO: ABC123', 'Callsign: TEST1', 'Type\\Category: B738 Large', 'Squawk: 1200', 'Altitude: 2000 m', 'Speed: 100 m/s', 'Heading: 90°',
      'Distance: 1.2 km', 'Alt Delta: +300 m', 'Collision risk: Danger'])
  })
})

describe('models', () => {
  const text = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid'
  it('each type has its own, a quadplane by Q_ENABLE too', () => {
    expect([MAV_TYPE.FIXED_WING, MAV_TYPE.HEXAROTOR, MAV_TYPE.VTOL_TILTROTOR, MAV_TYPE.HELICOPTER, MAV_TYPE.GROUND_ROVER, MAV_TYPE.SURFACE_BOAT, MAV_TYPE.SUBMARINE, MAV_TYPE.AIRSHIP].map((t) => modelFor(t, false)))
      .toEqual(['plane', 'copter', 'quadplane', 'helicopter', 'rover', 'boat', 'sub', 'plane'])
    expect(modelFor(MAV_TYPE.FIXED_WING, true)).toBe('quadplane')
  })
  it('reads text and binary STL alike, turned as TP does, and packs it', () => {
    const t = parseStl(new TextEncoder().encode(text))
    expect([...t].map((v) => v + 0)).toEqual([0, 0, 0, 0, -10, 0, 10, 0, 0])
    const b = new DataView(new ArrayBuffer(134))
    b.setUint32(80, 1, true)
    ;[0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((v, i) => b.setFloat32(84 + i * 4, v, true))
    expect(parseStl(new Uint8Array(b.buffer))).toEqual(t)
    expect([...flatNormals(t).subarray(0, 3)].map((v) => v + 0)).toEqual([0, 0, 1])
    const back = unpackModel(packModel(t).buffer as ArrayBuffer)
    back.forEach((v, i) => expect(v).toBeCloseTo(t[i]!, 3))
  })
  it('says what is wrong with another file', () => {
    expect(() => parseStl(new TextEncoder().encode('hello'))).toThrow('This is not an STL file')
    expect(() => parseStl(new TextEncoder().encode(text.replace('10 0 0', 'x 0 0')))).toThrow('not numbers')
  })
})

it('the ground is fetched once for a place, known from then on, and asked for again while it downloads', async () => {
  let now = 0
  const asked: number[] = []
  let answer = { heights: new Float32Array(65 * 65).fill(NaN), loading: true }
  const g = new GroundPatches(async (id) => {
    asked.push(id.x)
    return answer
  }, () => now)
  const settle = () => new Promise((r) => setTimeout(r, 0))
  expect(g.at(40, -105)).toBeUndefined()
  expect(g.at(40, -105)).toBeUndefined()
  await settle()
  expect(g.at(40, -105)).toBeUndefined()
  expect(asked).toHaveLength(1)
  now = 2001
  answer = { heights: new Float32Array(65 * 65).fill(1600), loading: false }
  g.at(40, -105)
  await settle()
  expect(g.at(40, -105)).toBe(1600)
  now = 1e6
  expect([g.at(40, -105), g.at(89, 0), asked.length, g.version]).toEqual([1600, undefined, 2, 2])
})
