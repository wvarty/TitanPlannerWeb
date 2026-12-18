import { describe, expect, it } from 'vitest'
import { clampView, extent, fitRange, joinColumns, pan, plotColor, plotDash, readingAt, zoomAt } from '../src/plots/scale.ts'

const all = [0, 100] as const
describe('a plot’s view', () => {
  it('fits what is there with some room, and one value alone', () => {
    expect(fitRange(0, 100)).toEqual([-5, 105])
    expect(fitRange(10, 10)).toEqual([9, 11])
    expect(fitRange(0, 0)).toEqual([-0.1, 0.1])
    expect(fitRange(null, null)).toEqual([0, 1])
    expect(fitRange(Infinity, -Infinity)).toEqual([0, 1])
    expect(extent([3, 4, 9])).toEqual([3, 9])
    expect(extent([3])).toEqual([2.5, 3.5])
    expect(extent([])).toEqual([0, 1])
  })
  it('zooms at the pointer, which stays over the same moment', () => {
    expect(zoomAt([0, 100], 25, 2, all)).toEqual([12.5, 62.5])
    expect(zoomAt([12.5, 62.5], 25, 0.5, all)).toBeUndefined()
    const close = zoomAt([50, 50 + 1e-5], 50, 1000, all)!
    expect(close[1] - close[0]).toBeCloseTo(1e-5, 9)
  })
  it('stays within what there is', () => {
    expect(pan([10, 30], -20, all)).toEqual([0, 20])
    expect(pan([60, 90], 20, all)).toEqual([70, 100])
    expect(clampView([-10, 200], all)).toBeUndefined()
    expect(clampView([5, 5], all)).toBeUndefined()
  })
})
it('series of different times share one x, and a gap stays one', () => {
  const [x, a, b] = joinColumns([{ x: [1, 3, 5], y: [10, null, 50] }, { x: [2, 3], y: [7, 8] }])
  expect(x).toEqual([1, 2, 3, 5])
  expect(Array.from(a!)).toEqual([10, undefined, null, 50])
  expect(readingAt(x!, a!, 1)).toBe(10)
  expect(readingAt(x!, a!, 2)).toBeUndefined()
  expect(readingAt(x!, b!, 3)).toBe(8)
  expect(readingAt(x!, b!, 3, 1)).toBeUndefined()
  expect(joinColumns([])).toEqual([[]])
})
it('has a look for every line', () => {
  const looks = Array.from({ length: 20 }, (_, i) => `${plotColor(i)} ${plotDash(i)?.join()}`)
  expect(new Set(looks).size).toBe(20)
})
