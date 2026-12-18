import { describe, expect, it, test } from 'vitest'
import { buildLogIndex, durationText, nextSpeed, NO_HEARTBEAT, NOT_SORTED, parseStart, relativeTo, sizeText, speedChoices, TOO_SMALL, typeName } from '../src/fly/tlogs/log-index.ts'

const time = (text: string) => new Date(text.replace(' ', 'T')).getTime()
const entry = (relativePath: string, lastWrite: string, size = 4096) => ({ relativePath, size, modified: time(lastWrite) })

describe('TelemetryLogIndexTests', () => {
  test('ALogInTheFolderItselfIsNotSortedYet', () => {
    const groups = buildLogIndex([entry('2026-12-14 00-55-01.tlog', '2026-12-14 01:10:00')])
    expect(groups).toMatchObject([{ key: '', name: NOT_SORTED, logs: [{ system: '' }] }])
  })
  test('AVehicleTypesFolderNamesTheGroupAndTheFolderInItTheSystem', () => {
    const groups = buildLogIndex([
      entry('QUADROTOR\\1\\2026-12-14 00-55-01.tlog', '2026-12-14 01:10:00'), entry('QUADROTOR\\2\\2026-12-13 10-00-00.tlog', '2026-12-13 10:30:00'),
      entry('FIXED_WING\\1\\2026-12-12 09-00-00.tlog', '2026-12-12 09:45:00'),
    ])
    expect(groups).toHaveLength(2)
    expect(groups[0]).toMatchObject({ key: 'QUADROTOR', name: 'Quadrotor', logs: [{ system: '1' }, { system: '2' }] })
    expect(groups[1]!.name).toBe('Fixed Wing')
  })
  test('ABoardSerialNumbersFolderFollowsTheSystem', () => {
    expect(buildLogIndex([entry('HEXAROTOR/1/12345/2026-12-14 00-55-01.tlog', '2026-12-14 01:10:00')])[0]!.logs[0]!.system).toBe('1 · 12345')
  })
  test('TheSimulatorsLogsAreAGroupForEachVehicleType', () => {
    const groups = buildLogIndex([
      entry('SITL\\QUADROTOR\\1\\2026-12-14 00-55-01.tlog', '2026-12-14 01:10:00'), entry('SITL\\FIXED_WING\\1\\2026-12-13 00-55-01.tlog', '2026-12-13 01:10:00'),
      entry('QUADROTOR\\1\\2026-12-12 00-55-01.tlog', '2026-12-12 01:10:00'),
    ])
    expect(groups.map((g) => g.key)).toEqual(['SITL/QUADROTOR', 'SITL/FIXED_WING', 'QUADROTOR'])
    expect(groups[0]).toMatchObject({ name: 'SITL · Quadrotor', logs: [{ system: '1' }] })
  })
  test('SmallLogsAndThoseWithoutAHeartbeatAreSetAsideAfterTheRest', () => {
    const groups = buildLogIndex([
      entry('SMALL\\2026-12-14 00-55-01.tlog', '2026-12-14 00:55:02', 200), entry('BAD\\2026-12-14 00-56-01.tlog', '2026-12-14 00:58:00'),
      entry('QUADROTOR\\1\\2026-12-01 00-55-01.tlog', '2026-12-01 01:10:00'),
    ])
    expect(groups[0]).toMatchObject({ key: 'QUADROTOR', aside: false })
    expect(groups.slice(1).map((g) => [g.key, g.aside, g.name]).sort()).toEqual([['BAD', true, NO_HEARTBEAT], ['SMALL', true, TOO_SMALL]])
  })
  test('TheGroupWithTheNewestLogComesFirstAndItsLogsAreNewestFirst', () => {
    const groups = buildLogIndex([
      entry('FIXED_WING\\1\\2026-12-10 08-00-00.tlog', '2026-12-10 09:00:00'), entry('QUADROTOR\\1\\2026-12-01 08-00-00.tlog', '2026-12-01 09:00:00'),
      entry('QUADROTOR\\1\\2026-12-12 08-00-00.tlog', '2026-12-12 09:00:00'), entry('QUADROTOR\\1\\2026-12-05 08-00-00.tlog', '2026-12-05 09:00:00'),
    ])
    expect(groups.map((g) => g.key)).toEqual(['QUADROTOR', 'FIXED_WING'])
    expect(groups[0]!.logs.map((l) => new Date(l.start).getDate())).toEqual([12, 5, 1])
  })
  test('ALogStartsAtTheTimeInItsNameAndRunsToItsLastWrite', () => {
    expect(buildLogIndex([entry('QUADROTOR\\1\\2026-12-14 00-55-01-1.tlog', '2026-12-14 01:07:31')])[0]!.logs[0]).toMatchObject({ start: time('2026-12-14 00:55:01'), duration: (12 * 60 + 30) * 1000 })
  })
  test('ALogNotNamedByItsStartIsDatedByItsLastWriteAndHasNoLength', () => {
    expect(buildLogIndex([entry('QUADROTOR\\1\\flight.tlog', '2026-12-14 01:07:31')])[0]!.logs[0]).toMatchObject({ start: time('2026-12-14 01:07:31'), duration: undefined })
  })
  test('ALastWriteBeforeTheStartOrDaysAfterItGivesNoLength', () => {
    const logs = buildLogIndex([entry('2026-12-14 00-55-01.tlog', '2026-12-14 00:50:00'), entry('2026-12-10 00-55-01.tlog', '2026-12-14 00:50:00')])[0]!.logs
    expect(logs.map((l) => l.duration)).toEqual([undefined, undefined])
  })
  test('TheStartIsReadOnlyFromAPlannersName', () => {
    expect(parseStart('2026-12-14 00-55-01.tlog')).toBe(time('2026-12-14 00:55:01'))
    for (const name of ['flight 12.tlog', '2026-13-14 00-55-01.tlog', '2026-02-30 00-55-01.tlog', null]) expect(parseStart(name)).toBeUndefined()
  })
  test('VehicleTypesReadAsWords', () => {
    expect(['QUADROTOR', 'FIXED_WING', 'GROUND_ROVER', 'VTOL_TAILSITTER_QUADROTOR', 'My Flights'].map(typeName))
      .toEqual(['Quadrotor', 'Fixed Wing', 'Ground Rover', 'VTOL Tailsitter Quadrotor', 'My Flights'])
  })
})

describe('telemetry logs', () => {
  it('writes sizes and lengths as TP does', () => {
    expect([0, 200, 600, 1024 * 1024 - 1, 1024 * 1024, 4.1 * 1024 * 1024].map(sizeText)).toEqual(['0 KB', '0 KB', '1 KB', '1024 KB', '1.0 MB', '4.1 MB'])
    expect([0, 41_000, 362_000, 3_723_000].map((ms) => durationText(ms))).toEqual(['0:00', '0:41', '6:02', '1:02:03'])
    expect([durationText(1200, true), durationText(1200)]).toEqual(['0:02', '0:01'])
  })
  it('finds the path under the log folder, whatever the slashes and the case of it', () => {
    expect(relativeTo('C:\\Logs', 'c:\\logs\\QUADROTOR\\1\\a.tlog')).toBe('QUADROTOR/1/a.tlog')
    expect(relativeTo('/home/x/logs/', '/home/x/logs/a.tlog')).toBe('a.tlog')
    expect(relativeTo('/home/x/logs', '/home/x/logs2/a.tlog')).toBe('a.tlog')
    expect(relativeTo('', '/tmp/a.tlog')).toBe('a.tlog')
  })
  it('goes faster and slower by one over 1, and by half under it', () => {
    expect([nextSpeed(2, true), nextSpeed(1, true), nextSpeed(0.5, true)]).toEqual([3, 2, 1])
    expect([nextSpeed(3, false), nextSpeed(1, false), nextSpeed(0.5, false), nextSpeed(0.1, false), nextSpeed(100, true)]).toEqual([2, 0.5, 0.25, 0.1, 100])
    expect(speedChoices(3)).toEqual([0.1, 0.25, 0.5, 1, 2, 3, 5, 10])
    expect(speedChoices(2)).toHaveLength(7)
  })
})
