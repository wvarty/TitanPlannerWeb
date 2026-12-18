import { describe, expect, it } from 'vitest'
import { distance, newpos } from '../src/mission/geodesy.ts'
import { coverage, heightRange, rainbow, shadeClearance, shadeHeight, type Ground, type Sight } from '../src/propagation/index.ts'

const home = { lat: -35.363261, lng: 149.16523, alt: 100 }
const flat: Ground = () => Promise.resolve(100)
const s: Sight = { home, altitude: 200, antenna: 2, range: 2000, clearance: 5, step: 10 }

describe('RF coverage, as TP SightGen', () => {
  // newpos and distance take the earth's radius as 6378.1 and 6371 km, as TP's do: 2000 m are 1997.77
  it('reaches the whole range over flat ground, all around, and closes the outline', async () => {
    const { outline, missing } = await coverage(s, flat)
    expect(missing).toBe(false)
    expect(outline).toHaveLength(37)
    expect(outline.at(-1)).toEqual(outline[0])
    for (const p of outline) expect(distance(home, p)).toBeCloseTo(1997.77, 1)
    const east = newpos(home, 90, 2000)
    expect(outline[9]).toEqual({ lat: expect.closeTo(east.lat, 6), lng: expect.closeTo(east.lng, 6) })
  })
  it('ends where the ground comes within the clearance of the vehicle', async () => {
    // a wall to the east, 1000 m out, higher than the vehicle less its clearance
    const wall: Ground = (_, lng) => Promise.resolve(distance(home, { lat: home.lat, lng }) >= 1000 && lng > home.lng ? 196 : 100)
    const { outline } = await coverage({ ...s, step: 90 }, wall)
    expect(distance(home, outline[1]!)).toBeGreaterThan(985)
    expect(distance(home, outline[1]!)).toBeLessThan(1000)
    expect(distance(home, outline[3]!)).toBeCloseTo(1997.77, 1)
  })
  it('ends where a hill hides the vehicle, farther out the higher it is', async () => {
    // a ridge 20 m over home, 500 m out: the line over it, from 2 m, rises 18 m in 500 m
    const ridge: Ground = (lat, lng) => {
      const d = distance(home, { lat, lng })
      return Promise.resolve(d > 490 && d < 511 ? 120 : 100)
    }
    const reach = async (altitude: number) => distance(home, (await coverage({ ...s, altitude, step: 90 }, ridge)).outline[0]!)
    // seen while (altitude - clearance - 102) / d is no less than 18 / 500
    expect(await reach(140)).toBeGreaterThan((33 / 18) * 490 - 11)
    expect(await reach(140)).toBeLessThan((33 / 18) * 511)
    expect(await reach(160)).toBeGreaterThan(1400)
  })
  it("moves the vehicle by what terrain and home's altitude differ", async () => {
    // home says 100 m and the terrain 160 m: 70 m over home is 70 m over this ground
    const raised: Ground = () => Promise.resolve(160)
    expect(distance(home, (await coverage({ ...s, altitude: 170 }, raised)).outline[0]!)).toBeCloseTo(1997.77, 1)
    expect((await coverage({ ...s, altitude: 104 }, raised)).outline).toHaveLength(1)
  })
  it('takes a vehicle without an altitude as just in sight', async () => {
    expect(distance(home, (await coverage({ ...s, altitude: 0 }, flat)).outline[0]!)).toBeCloseTo(1997.77, 1)
  })
  it('stops at missing terrain and says so', async () => {
    const { outline, missing } = await coverage(s, (lat, lng) => Promise.resolve(distance(home, { lat, lng }) > 700 ? null : 100))
    expect(missing).toBe(true)
    expect(distance(home, outline[0]!)).toBeLessThan(701)
    expect(await coverage(s, () => Promise.resolve(null))).toEqual({ outline: [], missing: true })
  })
})

describe('terrain colors, as TP GMapMarkerElevation', () => {
  const pixel = (a: Uint8ClampedArray, i: number) => [...a.subarray(i * 4, i * 4 + 4)]
  it('has the colors of its rainbow', () => {
    expect([0, 0.2, 0.4, 0.6, 0.8].map(rainbow)).toEqual([[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255]])
  })
  it('is red on ground as high as the vehicle and clear where it is over it by the clearance', () => {
    const a = shadeClearance(Float32Array.of(100, 120, 95, 97.5, NaN, 0), 100, 5)
    expect(pixel(a, 0)).toEqual([255, 9, 0, 100])
    expect(pixel(a, 1)).toEqual(pixel(a, 0))
    expect(pixel(a, 2)).toEqual([0, 0, 0, 0])
    // half way: entry 127
    expect(pixel(a, 3)).toEqual([...rainbow(1 - 127 / 256), 100])
    expect(pixel(a, 4)[3]).toBe(0)
    expect(pixel(a, 5)[3]).toBe(0)
  })
  it('goes from pink at the lowest to red at the highest, and leaves out what is beyond a band', () => {
    const heights = Float32Array.of(0, 250, 500, NaN)
    expect(heightRange(heights)).toEqual({ low: 0, high: 500 })
    const a = shadeHeight(heights, 0, 500, false)
    expect(pixel(a, 0)[3]).toBe(100)
    expect(pixel(a, 2)).toEqual([...rainbow(1 - 254 / 256), 100])
    expect(pixel(a, 3)[3]).toBe(0)
    expect([0, 1, 2].map((i) => pixel(shadeHeight(heights, 100, 400, true), i)[3])).toEqual([0, 100, 0])
    expect(heightRange(Float32Array.of(NaN))).toBeUndefined()
  })
})
