import { describe, expect, it } from 'vitest'
import type { Link } from '@tgcs/core/link/index.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { block, terrainWith } from '../src/terrain.ts'
import { host, until } from './host.ts'

const request = { lat: -353600000, lon: 1491600000, grid_spacing: 100 }
/** the ground: the point itself, to see which point went where */
const points: { lat: number; lng: number }[] = []
const marked = (lat: number, lng: number) => {
  points.push({ lat, lng })
  return Promise.resolve(points.length - 1)
}

describe('TERRAIN_DATA: TP TerrainFollow.cs', () => {
  it('a block is 4 by 4 points, east along a row, north row by row, from the corner of its bit', async () => {
    points.length = 0
    expect(await block(request, 0, marked)).toEqual(Array.from({ length: 16 }, (_, i) => i))
    const corner = { lat: -35.36, lng: 149.16 }
    expect(distanceOf(corner, points[0]!)).toBeLessThan(0.01)
    // east along the first row, 100 m apart; the fifth point is 100 m north of the first
    expect(points[1]!.lat).toBeCloseTo(corner.lat, 6)
    expect(distanceOf(points[0]!, points[3]!)).toBeCloseTo(300, 0)
    expect(points[4]!.lng).toBeCloseTo(corner.lng, 6)
    expect(points[4]!.lat).toBeGreaterThan(corner.lat)
    // bit 9: one block east and one north, 400 m each (ArduPilot: gridbit / 8 north, % 8 east)
    points.length = 0
    await block(request, 9, marked)
    expect(distanceOf(corner, { lat: points[0]!.lat, lng: corner.lng })).toBeCloseTo(400, 0)
    expect(distanceOf(corner, { lat: corner.lat, lng: points[0]!.lng })).toBeCloseTo(400, 0)
  })
  it('sends nothing for a block with an unknown point, and holds heights to an int16, toward zero', async () => {
    expect(await block(request, 0, (lat) => Promise.resolve(lat < -35.358 ? 10 : null))).toBeNull()
    expect(await block(request, 0, () => Promise.resolve(-12.7))).toEqual(Array(16).fill(-12))
    expect((await block(request, 0, () => Promise.resolve(40000)))![0]).toBe(32767)
  })

  const run = (link: Partial<Link>) => {
    const h = host()
    let on: ((f: unknown) => void) | undefined
    Object.assign(h.link, link, { onFrame: (f: (x: unknown) => void) => { on = f; return () => {} } })
    terrainWith(() => Promise.resolve(600), () => Promise.resolve())(h.ctx)
    const ask = (mask: bigint) => on!({ vehicle: h.v, frame: { is: (n: string) => n === 'TERRAIN_REQUEST', data: { ...request, mask } } })
    return { h, ask, sent: () => h.events.filter(([n]) => n === 'TERRAIN_DATA').map(([, d]) => d as { gridbit: number; data: number[]; lat: number }) }
  }
  it('answers each bit asked for, one block each, with the request’s corner', async () => {
    const { ask, sent } = run({})
    ask((1n << 0n) | (1n << 9n) | (1n << 55n))
    await until(() => sent().length === 3)
    expect(sent().map((d) => d.gridbit)).toEqual([0, 9, 55])
    expect(sent()[0]).toMatchObject({ lat: request.lat, data: Array(16).fill(600) })
  })
  it('one request at a time, as TP; nothing on a read-only link or in playback', async () => {
    const a = run({})
    a.ask(1n)
    a.ask(2n)
    await until(() => a.sent().length === 1)
    await new Promise((r) => setTimeout(r, 30))
    expect(a.sent()).toHaveLength(1)
    for (const l of [{ readOnly: true }, { playback: true }] as Partial<Link>[]) {
      const b = run(l)
      b.ask(1n)
      await new Promise((r) => setTimeout(r, 30))
      expect(b.sent()).toHaveLength(0)
    }
  })
})
