import { describe, expect, it } from 'vitest'
import type { StatusMessage } from '@tgcs/core/api/link.ts'
import { afterClear, asText, keepPlace, ROW } from '../src/fly/messages/list.ts'

const start = new Date(2026, 9, 19, 12, 0, 0).getTime()
const messages = (from: number, count: number): StatusMessage[] => Array.from({ length: count }, (_, i) => ({ vehicle: 'a', time: start + from + i, severity: 6, text: `msg ${from + i}` }))
/** What the store does: the newest 1000 */
const capped = (source: StatusMessage[], from: number, count: number) => [...source, ...messages(from, count)].slice(-1000)
/** The message at the top of the list when it is scrolled there. The newest is row 0. */
const at = (list: readonly StatusMessage[], top: number) => list[list.length - 1 - top / ROW]!.text

describe('MessagesListTests', () => {
  it('KeepsUpdatingOnceTheSourceIsFull', () => {
    const source = capped(messages(0, 1000), 1000, 1)
    expect([source.length, source.at(-1)!.text, source[0]!.text]).toEqual([1000, 'msg 1000', 'msg 1'])
    expect(afterClear(source, undefined)).toBe(source)
  })
  it('ScrolledUpTheSameMessagesStayInView', () => {
    const before = messages(0, 1000)
    const after = capped(before, 1000, 5)
    const top = keepPlace(100 * ROW, before, after)
    expect(top).toBe(105 * ROW)
    expect(at(after, top)).toBe(at(before, 100 * ROW))
  })
  it('AtTheBottomItFollowsNewMessages', () => {
    // the newest end, which is the top here
    const before = messages(0, 1000)
    const after = capped(before, 1000, 1)
    expect(at(after, keepPlace(0, before, after))).toBe('msg 1000')
  })
  it('ClearHidesWhatWasShownAndKeepsNewMessages', () => {
    const source = messages(0, 5)
    const cleared = source.at(-1)
    expect(afterClear(source, cleared)).toEqual([])
    expect(afterClear([...source, ...messages(5, 2)], cleared).map((m) => m.text)).toEqual(['msg 5', 'msg 6'])
  })
  it('AfterClearAFreshListIsShownInFull', () => expect(afterClear(messages(100, 3), messages(0, 5).at(-1))).toHaveLength(3))
  it('AfterClearTheCapTrimmingItAwayShowsEverything', () => {
    const before = messages(0, 1000)
    const shown = afterClear(capped(before, 1000, 1000), before.at(-1))
    expect([shown.length, shown[0]!.text]).toEqual([1000, 'msg 1000'])
  })
})
it('starts at the top of another list', () => expect(keepPlace(300, messages(0, 50), messages(500, 50))).toBe(0))
it('copies a message as TP does', () => {
  expect(asText({ vehicle: 'a', time: start, severity: 4, text: 'Low battery' })).toBe('[12:00:00] [WARN] Low battery')
  expect(asText({ vehicle: 'a', time: start, severity: 9, text: 'x' })).toBe('[12:00:00] [INFO] x')
})
