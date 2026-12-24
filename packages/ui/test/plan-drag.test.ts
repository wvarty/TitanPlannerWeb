import { expect, test } from 'vitest'
import { aside, dropIndex } from '../src/plan/drag.ts'

// the second is open, and so higher
const boxes = [70, 180, 70, 70].reduce<{ start: number; size: number }[]>((all, size) => [...all, { start: (all.at(-1)?.start ?? -6) + (all.at(-1)?.size ?? 0) + 6, size }], [])

test('a card passes another once its edge is past that one’s middle, whatever their heights', () => {
  expect(boxes.map((b) => b.start)).toEqual([0, 76, 262, 338])
  // its lower edge at 70, the middle of the open one at 166
  expect([0, 96, 97, 227, 228, 5000].map((by) => dropIndex(boxes, 0, by))).toEqual([0, 0, 1, 1, 2, 3])
  // and up, by its upper edge
  expect([0, -40, -42, -173, -304, -5000].map((by) => dropIndex(boxes, 3, by))).toEqual([3, 3, 2, 1, 0, 0])
  // the open one over its smaller neighbors
  expect([-42, 42].map((by) => dropIndex(boxes, 1, by))).toEqual([0, 2])
  expect(dropIndex([], 0, 10)).toBe(0)
})
test('those it passes make room for it, the others stay', () => {
  expect([0, 1, 2, 3].map((i) => aside(i, 0, 2, 76))).toEqual([0, -76, -76, 0])
  expect([0, 1, 2, 3].map((i) => aside(i, 3, 1, 76))).toEqual([0, 76, 76, 0])
  expect([0, 1, 2].map((i) => aside(i, 1, 1, 76))).toEqual([0, 0, 0])
})
