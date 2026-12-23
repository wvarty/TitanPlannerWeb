import { describe, expect, it } from 'vitest'
import { leastChase, zoomed } from '../../src/map3d/camera.ts'
import { exclusions, lowestAlong, WALL_FLOATS, wallHeight, wallVertices } from '../../src/map3d/fence.ts'
import { isPlaneType } from '../../src/map3d/model.ts'
import { MAV_CMD as C, MAV_TYPE as T } from '../../src/mavlink/generated/enums.ts'
import { distanceOf } from '../../src/mission/geodesy.ts'
import { newItem } from '../../src/mission/items.ts'

// MissionPlannerTests/Controls/ChaseClearanceTests.cs
describe('ChaseClearance', () => {
  it('a small model keeps the least margin', () => expect(leastChase([-0.144, -0.144, -0.15], [0.144, 0.144, 0.083])).toBeCloseTo(0.35, 9))
  it('the longest side sets it', () => expect(leastChase([-0.505, -0.494, -0.054], [0.505, 0.202, 0.167])).toBeCloseTo(0.705, 9))
  it('it counts from where the camera looks', () => expect(leastChase([-0.1, -0.9, -0.1], [0.1, 0.1, 0.1])).toBeCloseTo(1.1, 9))
  it('a large model has a margin in proportion', () => expect(leastChase([-2.012, -1.33, -0.146], [2.012, 0.86, 0.45])).toBeCloseTo(2.012 * 1.15, 9))
  it('the wheel goes on from where the camera is, and no nearer', () => {
    const at = { distance: 0.8, height: 0, angle: 0 }
    expect(zoomed(at, 1, 2).distance).toBe(2)
    expect(zoomed(at, -1, 2).distance).toBeCloseTo(2.1, 9)
    expect(zoomed(at, 1).distance).toBeCloseTo(0.7, 9)
  })
})

describe('fence walls: TP FenceOverlay.cs', () => {
  const corner = (command: number, lat: number, lng: number, p1 = 3) => newItem(command, { lat, lng, p1 })
  const triangle = (command: number) => [corner(command, 0, 0), corner(command, 0, 0.001), corner(command, 0.001, 0)]
  it('stand for exclusions only', () => {
    const items = [...triangle(C.FENCE_POLYGON_VERTEX_INCLUSION), ...triangle(C.FENCE_POLYGON_VERTEX_EXCLUSION), corner(C.FENCE_CIRCLE_INCLUSION, 1, 1, 50), corner(C.FENCE_CIRCLE_EXCLUSION, 2, 2, 50), corner(C.FENCE_CIRCLE_EXCLUSION, 2, 2, 0)]
    const [polygon, circle, ...rest] = exclusions(items)
    expect([polygon!.length, circle!.length, rest.length]).toEqual([3, 72, 0])
    for (const p of circle!) expect(distanceOf(p, { lat: 2, lng: 2 })).toBeCloseTo(50, 0)
  })
  it('take the lowest ground along their sides, between the corners too', () => {
    const [corners] = exclusions(triangle(C.FENCE_POLYGON_VERTEX_EXCLUSION))
    expect(lowestAlong(corners!, (_, lng) => (lng > 0.0004 && lng < 0.0006 ? 10 : 100), 0)).toEqual({ lowest: 10, complete: true })
    expect(lowestAlong(corners!, () => undefined, 42)).toEqual({ lowest: 42, complete: false })
  })
  it('go up to twice the height of the vehicle, or 200 m', () => {
    expect([wallHeight(100, undefined), wallHeight(100, 150), wallHeight(100, 400)]).toEqual([200, 200, 600])
  })
  it('come out of the ground and fade to nothing', () => {
    const v = wallVertices([{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }], lowest: 100 }], 200)
    expect(v.length).toBe(3 * 12 * WALL_FLOATS)
    const rows = Array.from({ length: v.length / WALL_FLOATS }, (_, i) => v.subarray(i * WALL_FLOATS, (i + 1) * WALL_FLOATS))
    const at = (z: number) => [...new Set(rows.filter((r) => r[2] === z).map((r) => Number(r[6]!.toFixed(2))))]
    expect([at(95), at(160), at(300)]).toEqual([[0.6], [0.28], [0]])
  })
})

it("only a plane has a turn arc: TP Common.IsPlane", () => {
  expect([T.FIXED_WING, T.VTOL_FIXEDROTOR, T.VTOL_TAILSITTER_DUOROTOR].every(isPlaneType)).toBe(true)
  expect([T.QUADROTOR, T.GROUND_ROVER, T.HELICOPTER, T.SUBMARINE].some(isPlaneType)).toBe(false)
})
