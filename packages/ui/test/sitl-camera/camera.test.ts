/** What the simulated vehicles' camera is drawn from: its track, its map and its noise. Its picture is seen in the app (sitl-screen.sitl.spec.ts). */
import { describe, expect, it } from 'vitest'
import type { CameraPose } from '@tgcs/core/api/services-camera.ts'
import { HEIGHT, IMAGE, Layers, mercator, TILE, tileHeight, type TileKey } from '../../src/sitl/camera/layers.ts'
import { NOISE, noisePicture } from '../../src/sitl/camera/noise.ts'
import { cameraAxes } from '../../src/sitl/camera/renderer.ts'
import { toHeights, toYcc } from '../../src/sitl/camera/tiles.ts'
import { Track } from '../../src/sitl/camera/track.ts'

describe('the track', () => {
  const pose = (step: number, at: number, more: Partial<CameraPose> = {}): CameraPose => ({ step, at, lat: 1, lng: 2, height: step, roll: 0, pitch: 0, yaw: 0, ...more })
  it('glides though the poses come in bursts, a moment late', () => {
    const t = new Track(), T0 = 1_000_000
    // one step each ms, a pose each 10 of them, all of 30 ms at its end
    const upTo = (ms: number) => { for (let burst = 30; burst <= ms; burst += 30) t.add([20, 10, 0].map((ago) => pose(burst - ago, T0 + burst))) }
    upTo(1500)
    const seen = Array.from({ length: 12 }, (_, i) => t.sample(T0 + 1500 + i * 2)!.height)
    // as far on with each picture as time went
    for (let i = 1; i < seen.length; i++) expect(seen[i]! - seen[i - 1]!).toBeCloseTo(2, 1)
    expect(1500 - seen[0]!).toBeGreaterThan(60)
    expect(1500 - seen[0]!).toBeLessThan(100)
  })
  it('turns the short way round, and says nothing without news', () => {
    const t = new Track()
    expect(t.sample(0)).toBeUndefined()
    t.add([pose(1, 1000, { yaw: 3.1 }), pose(2, 1100, { yaw: -3.1 })])
    const yaw = t.sample(1125)!.yaw
    expect(Math.abs(yaw)).toBeGreaterThan(3)
    expect(t.sample(1100 + 5001)).toBeUndefined()
  })
  it('begins anew with a simulator that was started again', () => {
    const t = new Track()
    t.add([pose(5000, 1000), pose(5010, 1010), pose(1, 1500, { lat: 9 })])
    expect(t.sample(1600)).toBeUndefined()
    t.add([pose(11, 1510, { lat: 9 })])
    expect(t.sample(1600)!.lat).toBe(9)
  })
})

describe('the map', () => {
  const setup = (stack = IMAGE) => {
    const wanted = new Map<string, number>(), slots: string[] = []
    const name = (k: TileKey) => `${k.z}/${k.x}/${k.y}`
    const layers = new Layers(stack, { want: (k, p) => wanted.set(name(k), p), drop: (k) => wanted.delete(name(k)) }, (level, x, y, data) => slots.push(`${data ? 'put' : 'blank'} ${level} ${x} ${y}`))
    return { layers, wanted, slots }
  }
  it('asks for every tile of its windows, coarse ones first and then from the camera outwards', () => {
    const { layers, wanted, slots } = setup(), { x, y } = mercator(34.174424, -118.480992)
    const at = layers.update(x, y, 0)
    expect(wanted.size).toBe(IMAGE.levels * IMAGE.n ** 2)
    expect(slots).toHaveLength(wanted.size)
    expect(layers.loading).toBe(wanted.size)
    const order = [...wanted].sort((a, b) => a[1] - b[1]).map(([k]) => k)
    expect(order[0]).toMatch(/^8\//)
    expect(order.at(-1)).toMatch(/^19\//)
    const tx = Math.floor(x * 2 ** 19), ty = Math.floor(y * 2 ** 19), fine = order.filter((k) => k.startsWith('19/')), first = fine[0]!.split('/').map(Number)
    expect(Math.hypot(first[1]! - tx, first[2]! - ty)).toBeLessThan(1.5)
    // the camera is within the middle of its window
    for (let i = 0; i < IMAGE.levels; i++) for (const v of [at[i * 4 + 2]!, at[i * 4 + 3]!]) expect(Math.abs(v - IMAGE.n / 2)).toBeLessThanOrEqual(0.76)
  })
  it('loads only the row that comes into reach, and forgets the one that leaves', () => {
    const { layers, wanted, slots } = setup(HEIGHT), { x, y } = mercator(10.001, 20.001), tile = 1 / 2 ** HEIGHT.zoom
    layers.update(x, y, 0)
    wanted.clear()
    slots.length = 0
    layers.update(x + tile, y, 0)
    const finest = [...wanted.keys()].filter((k) => k.startsWith(`${HEIGHT.zoom}/`))
    expect(finest).toHaveLength(HEIGHT.n)
    expect(slots.filter((s) => s.startsWith('blank 0 '))).toHaveLength(HEIGHT.n)
  })
  it('puts a tile in its slot, asks again for one that failed, and knows the height there', () => {
    const { layers, wanted, slots } = setup(HEIGHT), { x, y } = mercator(10, 20), z = 10, n = 2 ** z
    layers.update(x, y, 0)
    const key: TileKey = { kind: 'height', z, x: Math.floor(x * n), y: Math.floor(y * n) }
    expect(layers.height(x, y)).toBeUndefined()
    layers.receive(key, { heights: new Float32Array(TILE * TILE).fill(123) }, 0)
    expect(layers.height(x, y)).toBe(123)
    expect(slots.at(-1)).toBe(`put ${HEIGHT.zoom - z} ${key.x % HEIGHT.n} ${key.y % HEIGHT.n}`)
    const other = { ...key, x: key.x - 1 }, name = `${z}/${other.x}/${other.y}`
    layers.receive(other, null, 1000)
    wanted.clear()
    layers.update(x, y, 10_000)
    expect(wanted.has(name)).toBe(false)
    layers.update(x, y, 30_000)
    expect(wanted.has(name)).toBe(true)
  })
  it('reads heights and colors as they are written', () => {
    const rgba = new Uint8ClampedArray(TILE * TILE * 4)
    for (let i = 0; i < TILE * TILE; i++) rgba.set([128, i % TILE, 128, 255], i * 4) // 0.5 m, and one more to the east with each
    const h = toHeights(rgba)
    expect([h[0], h[10]]).toEqual([0.5, 10.5])
    expect(tileHeight(h, 0.5, 0.5)).toBeCloseTo(128, 5)
    // the sea is level
    expect(toHeights(new Uint8ClampedArray(TILE * TILE * 4))[0]).toBe(0)
    const { luma, chroma } = toYcc(new Uint8ClampedArray(TILE * TILE * 4).map((_, i) => [255, 0, 0, 255][i % 4]!))
    expect([luma[7], chroma[0], chroma[1]]).toEqual([76, 85, 255])
  })
})

it('looks along the nose: north level, and up with the nose', () => {
  const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))
  const [right, up, back] = cameraAxes(0, 0, 0)
  near(right, [1, 0, 0])
  near(up, [0, 0, 1])
  near(back, [0, -1, 0])
  near(cameraAxes(0, 0, Math.PI / 2)[2], [-1, 0, 0])
  expect(cameraAxes(0, 0.3, 0)[2][2]).toBeLessThan(0)
  // rolled to the right its right side is down
  expect(cameraAxes(0.3, 0, 0)[0][2]).toBeLessThan(0)
})
it('makes noise that has all of its range and no seam', () => {
  const n = noisePicture()
  for (const channel of [0, 1, 2, 3]) {
    let sum = 0, seam = 0, inside = 0
    for (let y = 0; y < NOISE; y++) {
      const at = (x: number) => n[(y * NOISE + x) * 4 + channel]!
      for (let x = 0; x < NOISE; x++) sum += at(x)
      seam += Math.abs(at(0) - at(NOISE - 1)) / NOISE
      inside += Math.abs(at(200) - at(201)) / NOISE
    }
    expect(sum / NOISE ** 2).toBeGreaterThan(90)
    expect(sum / NOISE ** 2).toBeLessThan(165)
    expect(seam).toBeLessThan(inside * 1.6)
  }
})
