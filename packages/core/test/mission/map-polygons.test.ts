/** Ports TP MapPolygonsTests.cs. */
import { describe, expect, it } from 'vitest'
import { FormatError } from '../../src/mission/dotnet.ts'
import { newpos, type LatLng } from '../../src/mission/geodesy.ts'
import {
  areaText, isOnOutline, offsetCorners, polygonArea, polygonPerimeter, polygonsFromLines, polygonsToLines, readPolyFile, writePolyFile,
} from '../../src/mission/polygons.ts'

const origin = { lat: 34.9840544, lng: -117.8634203 }
const polygon = (...corners: [number, number][]): LatLng[] => corners.map(([e, n]) => newpos(newpos(origin, 90, e), 0, n))
const square = polygon([0, 0], [200, 0], [200, 100], [0, 100])
const near = (a: number, b: number, d: number) => expect(Math.abs(a - b), `${a} is not ${b}`).toBeLessThanOrEqual(d)

describe('MapPolygonsTests', () => {
  it('ItsSizeEitherWayRound', () => {
    near(polygonArea(square), 20000, 60)
    near(polygonArea([...square].reverse()), 20000, 60)
    near(polygonPerimeter(square), 600, 1)
    expect(polygonArea([])).toBe(0)
    expect(square).toHaveLength(4)
  })
  it('OutAndInEitherWayRound', () => {
    for (const s of [square, [...square].reverse()]) {
      const out = offsetCorners(s, 10)
      const inside = offsetCorners(s, -10)
      expect([out.length, inside.length]).toEqual([1, 1])
      near(polygonArea(out[0]!), 220 * 120, 100)
      near(polygonArea(inside[0]!), 180 * 80, 60)
    }
    expect(offsetCorners(square, -60)).toHaveLength(0)
  })
  it('InCanTakeItApart', () => {
    const both = polygon([0, 0], [100, 0], [100, 45], [200, 45], [200, 0], [300, 0], [300, 100], [200, 100], [200, 55],
      [100, 55], [100, 100], [0, 100])
    expect(offsetCorners(both, -2)).toHaveLength(1)
    const apart = offsetCorners(both, -10)
    expect(apart).toHaveLength(2)
    for (const part of apart) near(polygonArea(part), 80 * 80, 40)
  })
  it('OnASideButNotInside', () => {
    const corners = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]
    const on = (x: number, y: number) => isOnOutline(corners, { x, y }, 7)
    expect([on(50, 5), on(104, -4), on(50, 52), on(70, 30), on(-20, 0)]).toEqual([true, true, true, false, false])
    expect(isOnOutline([], { x: 0, y: 0 }, 7)).toBe(false)
  })
  it('AreasAsText', () => {
    expect(areaText(20000)).toBe('2.00 ha (4.94 acres)\n20,000 m² (215,278 ft²)')
    expect(areaText(12340000)).toBe('1,234 ha (3,049 acres)\n12,340,000 m² (132,826,526 ft²)')
  })
  it('OneInAFileAsItAlwaysWas', () => {
    const lines = polygonsToLines([square], '#saved')
    expect(lines).toHaveLength(6)
    expect(lines[5]).toBe(lines[1])
    expect(polygonsFromLines(lines)).toEqual([square])
    expect(polygonsFromLines(['1\t2', '# a note', '1 3', '', 'x', '2 3'])[0]).toHaveLength(3)
    expect(polygonsFromLines(['#saved'])).toHaveLength(0)
  })
  it('SeveralInAFile', () => {
    const other = polygon([500, 0], [600, 0], [550, 80])
    expect(polygonsFromLines(polygonsToLines([square, other], '#saved'))).toEqual([square, other])
    const file = writePolyFile([square, other], '1.3.83')
    expect(file.startsWith('#saved by Mission Planner 1.3.83\r\n#polygon\r\n')).toBe(true)
    expect(readPolyFile(file)).toEqual([square, other])
  })
  it('AFileThatIsNotOne', () => {
    expect(() => polygonsFromLines(['hello there'])).toThrow(FormatError)
  })
})
