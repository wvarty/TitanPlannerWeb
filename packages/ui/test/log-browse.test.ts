import { describe, expect, it } from 'vitest'
import type { OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import { thumbOf } from '../src/logs/thumb.ts'
import { countText, progressText } from '../src/logs/vehicle-logs.ts'
import { addLine, firstRow, keptLines, lineItem, lineLabel, nearestPlace, nearestPoint, overlays, restoreLines, rowTime, sinceText, treeLines } from '../src/logs/model.ts'

const field = (name: string, numeric = true, unit = '') => ({ name, unit, multiplier: 1, numeric })
const info: Pick<OpenLogInfo, 'types'> = { types: [
  { name: 'ATT', count: 900, instances: [], fields: [field('Roll', true, 'deg'), field('Pitch', true, 'deg')] },
  { name: 'EKF', count: 5, instances: [], fields: [field('Flags')] },
  { name: 'IMU', count: 1800, instances: ['0', '1'], fields: [field('GyrX'), field('AccZ')] },
  { name: 'MSG', count: 4, instances: [], fields: [field('Message', false)] },
] }
const docs = new Map([
  ['EKF', { name: 'EKF', description: 'the filter', fields: [{ name: 'Flags', description: 'its state', bits: [{ name: 'ATTITUDE', mask: 1, description: 'attitude is good' }, { name: 'VEL', mask: 2, description: '' }] }] }],
  ['IMU', { name: 'IMU', description: 'inertial sensors', fields: [{ name: 'GyrX', description: 'rotation rate about X' }] }],
])
const keys = (open: string[], search = '') => treeLines(info, docs, new Set(open), search).map((l) => l.key)

describe('the tree', () => {
  it('has the messages, and the fields and instances of those open', () => {
    expect(keys([])).toEqual(['ATT', 'EKF', 'IMU', 'MSG'])
    expect(keys(['ATT'])).toEqual(['ATT', 'ATT.Roll', 'ATT.Pitch', 'EKF', 'IMU', 'MSG'])
    expect(keys(['IMU', 'IMU[1]'])).toEqual(['ATT', 'EKF', 'IMU', 'IMU[0]', 'IMU[1]', 'IMU[1].GyrX', 'IMU[1].AccZ', 'MSG'])
  })
  it('has the bits of a field that is a bitmask', () => {
    const lines = treeLines(info, docs, new Set(['EKF', 'EKF.Flags']), '')
    expect(lines.filter((l) => l.kind === 'bit').map((l) => [l.key, l.mask])).toEqual([['EKF.Flags.ATTITUDE', 1], ['EKF.Flags.VEL', 2]])
    expect(lines.find((l) => l.key === 'EKF.Flags')).toMatchObject({ open: true, numeric: true, about: 'its state' })
  })
  it('opens what a search finds, by name or by description', () => {
    expect(keys([], 'roll')).toEqual(['ATT', 'ATT.Roll'])
    expect(keys([], 'imu.gyrx')).toEqual(['IMU', 'IMU[0]', 'IMU[0].GyrX', 'IMU[1]', 'IMU[1].GyrX'])
    expect(keys([], 'rotation rate')).toContain('IMU[0].GyrX')
    expect(keys([], 'att')).toEqual(['ATT'])
    expect(keys([], 'nothing like it')).toEqual([])
  })
})

describe('the lines', () => {
  it('take the first free color, and a second press changes the axis', () => {
    let l = addLine([], { type: 'ATT', field: 'Roll', right: false })
    l = addLine(l, { type: 'ATT', field: 'Pitch', right: true })
    l = addLine(l.slice(1), { expression: 'sqrt(ATT.Roll)', right: false })
    expect(l.map((x) => x.color)).toEqual([1, 0])
    l = addLine(l, { type: 'ATT', field: 'Pitch', right: false, modifier: 'x2' })
    expect(l[0]).toMatchObject({ right: false, color: 1, modifier: 'x2' })
    expect(l.map(lineLabel)).toEqual(['ATT.Pitch x2', 'sqrt(ATT.Roll)'])
    expect(l.map(lineItem)).toEqual([{ type: 'ATT', field: 'Pitch', modifier: 'x2' }, { expression: 'sqrt(ATT.Roll)' }])
  })
  it('draw a bit by its mask', () => {
    const [l] = addLine([], { type: 'EKF', field: 'Flags', bit: 'VEL', mask: 2, right: false })
    expect(lineLabel(l!)).toBe('EKF.Flags.VEL')
    expect(lineItem(l!)).toEqual({ type: 'EKF', field: 'Flags', modifier: '&2' })
  })
  it('are there again in the next log that has them', () => {
    const l = addLine(addLine(addLine([], { type: 'ATT', field: 'Roll', right: true }), { type: 'IMU[3]', field: 'GyrX', right: false }), { expression: 'ATT.Roll*2', right: false })
    expect(restoreLines(keptLines(l), info)).toEqual([{ type: 'ATT', field: 'Roll', right: true, color: 0 }, { expression: 'ATT.Roll*2', right: false, color: 1 }])
    expect(restoreLines('{broken', info)).toEqual([])
    expect(restoreLines('[null,3,{"type":1}]', info)).toEqual([])
  })
})

it('tints modes until the next one, and marks what is asked for', () => {
  const modes = [{ line: 1, timeMs: 1000, mode: 0, name: 'Stabilize' }, { line: 9, timeMs: 5000, mode: 6, name: 'RTL' }]
  const events = [{ line: 2, timeMs: 2000, kind: 'event' as const, label: 'EV: ARMED', text: 'ARMED' }, { line: 3, timeMs: 3000, kind: 'error' as const, label: 'Err: GPS-2', text: '' }, { line: 4, timeMs: NaN, kind: 'message' as const, label: 'x', text: 'x' }]
  const on = { modes: true, events: true, errors: false, messages: true }
  const { marks, bands } = overlays(modes, events, 9000, on, (ms) => ms / 1000, () => '--cy')
  expect(bands.map((b) => [b.from, b.to, b.label])).toEqual([[1, 5, 'Stabilize'], [5, 9, 'RTL']])
  expect(marks.map((m) => m.label)).toEqual(['Stabilize', 'RTL', 'EV: ARMED'])
  const again = [0, 100, 200, 9000].map((timeMs) => ({ line: 1, timeMs, kind: 'event' as const, label: 'EV: AUTO_ARMED', text: '' }))
  expect(overlays([], again, 9000, on, (ms) => ms, () => '').marks.map((m) => m.x)).toEqual([0, 9000])
})

it('finds the point of a time and of a place', () => {
  const p = [0, 100, 200, 400].map((timeMs, i) => ({ timeMs, line: i, lat: 60, lng: i * 0.001, alt: 0 }))
  expect([-5, 0, 49, 51, 290, 301, 9999].map((t) => nearestPoint(p, t))).toEqual([0, 0, 0, 1, 2, 3, 3])
  expect(nearestPoint([], 5)).toBe(-1)
  expect(nearestPlace(p, { lat: 60.0001, lng: 0.0021 })?.timeMs).toBe(200)
})

it('writes times', () => {
  expect(sinceText(61.25, true)).toBe('1:01.250')
  expect(sinceText(3723, false)).toBe('1:02:03')
  expect(sinceText(0.5, false)).toBe('0:00.500')
  expect(rowTime(90_500, null)).toBe('1:30.500')
  expect(rowTime(1500, new Date(2026, 11, 17, 15, 58).getTime())).toBe('2026-12-17 15:58:01.500')
  expect(rowTime(NaN, 0)).toBe('')
})
it('reaches the last row of a table taller than a page', () => {
  expect(firstRow(0, 1000, 5e7, 20)).toBe(0)
  expect(firstRow(1000, 1000, 5e7, 20)).toBe(5e7 - 20)
  expect(firstRow(500, 1000, 10, 20)).toBe(0)
})

describe('the little map of a flight', () => {
  it('is square around it and covered by tiles near their own size', () => {
    const t = thumbOf([[-35.363, 149.165, 0], [-35.36, 149.165, 0], [-35.36, 149.17, 1]], 60)!
    expect(t.pieces.map((p) => p.mode)).toEqual([0, 1])
    // the second piece starts where the first ended
    expect(t.pieces[1]!.points.split(' ')[0]).toBe(t.pieces[0]!.points.split(' ').at(-1))
    expect(t.pieces.flatMap((x) => x.points.split(/[ ,]/).map(Number)).every((v) => v > 0 && v < 60)).toBe(true)
    expect(Math.min(...t.tiles.map((x) => x.left))).toBeLessThanOrEqual(0)
    expect(Math.max(...t.tiles.map((x) => x.left + x.size))).toBeGreaterThanOrEqual(1)
    expect(t.tiles.length).toBeLessThan(10)
  })
  it('takes a flight that went nowhere, and none', () => {
    expect(thumbOf([[10, 20, 0]], 60)).toMatchObject({ pieces: [] })
    expect(thumbOf([], 60)).toBeUndefined()
  })
})

// TP MissionPlannerTests/Utilities/LogDownloadTextTests.cs
describe('LogDownloadTextTests', () => {
  const MB = 1024 * 1024
  it('OneLogSaysWhichAndHowMuchHasCome', () => expect(progressText(12, 1, 1, 0, 30 * MB, 0)).toBe('Downloading log 12  ·  0.0/30.0 MB'))
  it('SeveralSayWhichOfThemIsComing', () => expect(progressText(7, 2, 3, MB, 30 * MB, 0.5)).toBe('Downloading log 7 (2 of 3)  ·  1.0/30.0 MB'))
  it('AfterASecondTheSpeedAndTheTimeLeftFollow', () => expect(progressText(3, 1, 1, 3 * MB, 30 * MB, 8)).toBe('Downloading log 3  ·  3.0/30.0 MB  ·  384 KB/s  ·  1:12 left'))
  it('TheSpeedWaitsForASecondAndForBytes', () => {
    expect(progressText(3, 1, 1, 3 * MB, 30 * MB, 0.9)).not.toContain('/s')
    expect(progressText(3, 1, 1, 0, 30 * MB, 10)).not.toContain('/s')
  })
  it('ACountTakesItsNounsPlural', () => expect([1, 3, 0].map((n) => countText(n, 'log'))).toEqual(['1 log', '3 logs', '0 logs']))
  it('what was here already is not counted as speed', () => expect(progressText(3, 1, 1, 20 * MB, 30 * MB, 10, 10 * MB)).toContain('1.0 MB/s  ·  0:10 left'))
})
