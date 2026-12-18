import { expect, test } from 'vitest'
import { FACE_MAP_DEFAULTS, faceMission, faceOutline, facePasses, facePhotos, faceStats, readFaceMap, writeFaceMap } from '../../src/grid/face-map.ts'
import { MAV_CMD } from '../../src/mavlink/generated/enums.ts'
import { CAMERAS } from '../../src/mission/cameras.ts'
import { distanceOf, newpos } from '../../src/mission/geodesy.ts'

const foot = { lat: 0, lng: 100 / 111_195 }
const toe = [foot, newpos(foot, 0, 100)]
const camera = CAMERAS[0]!
const s = { ...FACE_MAP_DEFAULTS, benchHeight: 10, angle: 90, distance: 10 }
const meters = { dist: 1, alt: 1, speed: 1 }

test('an upright face is flown level along its toe line, the distance away', () => {
  const passes = facePasses(toe, s, camera)
  expect(passes.length).toBeGreaterThan(0)
  expect(passes[0]!.alt).toBeCloseTo(s.firstPass, 3)
  for (const p of passes) {
    const east = (p.path[0]!.lng - foot.lng) * 111_195
    expect(Math.abs(east)).toBeCloseTo(10, 0)
  }
  // the other side
  const other = facePasses(toe, { ...s, otherSide: true }, camera)
  expect(Math.sign(other[0]!.path[0]!.lng - foot.lng)).toBe(-Math.sign(passes[0]!.path[0]!.lng - foot.lng))
  // a pass spacing apart, none past what covers the bench
  const { passDistance } = facePhotos(s, camera)
  passes.slice(1).forEach((p, i) => expect(Math.abs(p.alt - passes[i]!.alt)).toBeLessThanOrEqual(passDistance + 1e-6))
})
test('each bench stands higher and further back', () => {
  const two = facePasses(toe, { ...s, benches: 2, bermDepth: 5 }, camera)
  const of = (bench: number) => two.filter((p) => p.bench === bench)
  expect(of(0).length).toBe(of(1).length)
  expect(of(1)[0]!.alt - of(0)[0]!.alt).toBeCloseTo(10, 3)
  expect(Math.abs(of(1)[0]!.path[0]!.lng - of(0)[0]!.path[0]!.lng) * 111_195).toBeCloseTo(5, 0)
  expect(faceOutline({ ...s, benches: 2 }).length).toBeGreaterThan(3)
})
test('the mission takes off, flies every pass and comes back', () => {
  const passes = facePasses(toe, s, camera)
  const { items, jumps } = faceMission(passes, s, camera, { frame: 3, home: { ...foot, alt: 0 } })
  const commands = items.map((i) => i.command)
  expect(commands[0]).toBe(MAV_CMD.TAKEOFF)
  expect(commands.at(-1)).toBe(s.returnToLaunch ? MAV_CMD.RETURN_TO_LAUNCH : MAV_CMD.LAND)
  expect(jumps).toEqual([])
  expect(commands.filter((c) => c === MAV_CMD.WAYPOINT).length).toBeGreaterThanOrEqual(passes.length * 2)
  const stats = faceStats(passes, s, camera)
  expect(stats.distance).toBeGreaterThanOrEqual(passes.length * distanceOf(toe[0]!, toe[1]!) * 0.99)
  expect(stats.photos).toBeGreaterThan(passes.length)
  expect(stats.time).toBeGreaterThan(0)
})
test('a file comes back as it was, in feet too', () => {
  for (const units of [meters, { dist: 3.28084, alt: 3.28084, speed: 2.23694 }]) {
    const named = { dist: { multiplier: units.dist, name: 'm' }, alt: { multiplier: units.alt, name: 'm' }, speed: { multiplier: units.speed, name: 'm/s' } }
    const back = readFaceMap(writeFaceMap(toe, { ...s, camera: camera.name, benches: 3, pathHome: true }, named), named)
    expect(back.settings).toMatchObject({ camera: camera.name, benches: 3, pathHome: true })
    expect(back.settings.benchHeight).toBeCloseTo(10, 3)
    expect(back.settings.distance).toBeCloseTo(10, 3)
    expect(distanceOf(back.toe[0]!, foot)).toBeLessThan(0.01)
    expect(back.toe).toHaveLength(2)
  }
  expect(() => readFaceMap('<nothing/>', { dist: { multiplier: 1, name: 'm' }, alt: { multiplier: 1, name: 'm' }, speed: { multiplier: 1, name: 'm/s' } })).toThrow()
})
