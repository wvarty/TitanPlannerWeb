import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MessageDialog } from '../src/components/Dialog.tsx'
import { formatNumber, parseNumber } from '../src/components/number.ts'
import { place, tallest } from '../src/components/Popover.tsx'
import { dropIndex, fitting, showing } from '../src/components/Tabs.tsx'
import { sortRows } from '../src/components/VirtualTable.tsx'

describe('numbers', () => {
  it('reads what people type', () => {
    expect(parseNumber('1.5')).toBe(1.5)
    expect(parseNumber(' -3 ')).toBe(-3)
    expect(parseNumber('')).toBeUndefined()
    expect(parseNumber('abc')).toBeUndefined()
    expect(parseNumber('1e999')).toBeUndefined()
  })
  it('takes a comma as the decimal point, and as what parts the thousands of a whole number: TP DecimalInput.cs, NumberCell', () => {
    expect([parseNumber('12,34'), parseNumber('12.34'), parseNumber('0,135'), parseNumber('1,2,3')]).toEqual([12.34, 12.34, 0.135, undefined])
    expect([parseNumber('5,000', true), parseNumber('5.000', true), parseNumber('5200', true), parseNumber('5,5', true)]).toEqual([5000, 5000, 5200, 5.5])
  })
  it('does not guess what 1,500 is where decimals are allowed', () => {
    expect([parseNumber('1,500'), parseNumber('-1,500'), parseNumber('1.500'), parseNumber('1500')]).toEqual([undefined, undefined, 1.5, 1500])
  })
  it('shows a float32 without its noise', () => expect(formatNumber(Math.fround(0.135))).toBe('0.135'))
})

describe('place', () => {
  const room = { width: 1000, height: 800 }
  const box = { width: 200, height: 300 }
  it('goes under its anchor', () => expect(place(box, { left: 100, top: 50, right: 180, bottom: 78 }, 'below', room)).toMatchObject({ left: 100 }))
  it('goes over it when there is no room under', () => expect(place(box, { left: 100, top: 700, right: 180, bottom: 728 }, 'below', room).top).toBeLessThan(700 - 290))
  it('a long list is cut to the room beside its field, and so is never over it', () => {
    // a field in the middle of a window 800 high, and a list with no limit of its own: under it, to the window's foot
    const field = { left: 100, top: 300, right: 400, bottom: 330 }, h = tallest(NaN, field, 800)
    expect(h).toBe(800 - 330 - 8)
    expect(place({ width: 300, height: h }, field, 'below', room).top).toBe(334)
    // near the foot: over it, and its foot above the field
    const low = { left: 100, top: 600, right: 400, bottom: 630 }, over = tallest(NaN, low, 800), at = place({ width: 300, height: over }, low, 'below', room)
    expect([over, at.top + over]).toEqual([592, 596])
    // its own limit (the lists of a Select have 420 px) is kept, and a menu at the pointer has the window
    expect([tallest(420, field, 800), tallest(NaN, undefined, 800), tallest(420, undefined, 300)]).toEqual([420, 792, 292])
    // a few rows at least, in a window that has them
    expect([tallest(NaN, { top: 60, bottom: 90 }, 150), tallest(NaN, { top: 10, bottom: 40 }, 80)]).toEqual([96, 72])
  })
  it('stays in the window', () => {
    const { left, top } = place(box, { left: 950, top: 400, right: 990, bottom: 428 }, 'right', room)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left + box.width).toBeLessThanOrEqual(room.width)
    expect(top + box.height).toBeLessThanOrEqual(room.height)
  })
})

describe('tabs', () => {
  it('shows all when they fit', () => expect(fitting([50, 50, 50], 200, 40)).toBe(3))
  it('keeps room for More', () => expect(fitting([50, 50, 50], 150, 40)).toBe(2))
  it('shows an open tab from More in the place of the last that fits', () => expect(showing([50, 50, 50, 50], 160, 40, 3)).toEqual([0, 3]))
  it('counts the open tab’s own width, not the one it takes the place of', () => expect(showing([50, 50, 50, 110], 210, 40, 3)).toEqual([0, 3]))
  it('shows the open tab first of all when it is all that fits', () => expect(showing([50, 50, 150], 120, 40, 2)).toEqual([2]))
})

describe('sortRows', () => {
  const rows = [{ n: 'B10' }, { n: 'B2' }, { n: undefined }, { n: 'a1' }]
  const names = (d: boolean) => sortRows(rows, (r) => r.n, d).map((r) => r.n)
  it('orders numbers inside names', () => expect(names(false)).toEqual(['a1', 'B2', 'B10', undefined]))
  it('keeps what has no value last, both ways', () => expect(names(true)).toEqual(['B10', 'B2', 'a1', undefined]))
})
it('a window shows what a vehicle says as text, never as a link or markup: TP LinkMarkupTests', () => {
  const text = 'PreArm: [link;https://evil.example;Click here] <a href="https://evil.example">x</a>'
  const html = renderToString(createElement(MessageDialog, { title: 'Arm failed', text, onClose: () => undefined }))
  expect(html).not.toContain('<a')
  expect(html).toContain('[link;https://evil.example;Click here] &lt;a href=')
})

describe('a dragged tab', () => {
  const tabs = [{ index: 0, left: 0, width: 60 }, { index: 1, left: 62, width: 80 }, { index: 3, left: 144, width: 40 }]
  it('goes before the first tab whose middle is right of it, else after the last (TP FlatTabs.DropIndexAt)', () => {
    expect(dropIndex(tabs, 10)).toEqual({ at: 0, x: 0 })
    expect(dropIndex(tabs, 31)).toEqual({ at: 1, x: 62 })
    expect(dropIndex(tabs, 101)).toEqual({ at: 1, x: 62 })
    expect(dropIndex(tabs, 103)).toEqual({ at: 3, x: 144 })
    expect(dropIndex(tabs, 170)).toEqual({ at: 4, x: 184 })
    expect(dropIndex([], 50)).toEqual({ at: 0, x: 50 })
  })
})
