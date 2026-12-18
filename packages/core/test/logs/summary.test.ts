/** Ported from MissionPlannerTests/Utilities FlightTotalsTests.cs, LogIndexTextTests.cs and TelemetryLogIndexTests.cs. */
import { describe, expect, it } from 'vitest'
import { distanceText, durationText, groupTlogs, logDateText, startFromName, typeFolderName, wrapPath } from '../../src/logs/index-text.ts'
import { flightTotals, summarizeLog, type Flight, type Values } from '../../src/logs/summary.ts'
import { TextLog } from '../../src/logs/text.ts'
import { TlogLog } from '../../src/logs/tlog.ts'
import { logEvents, logModes, logTracks } from '../../src/logs/query.ts'
import { START, telemetryLog } from './writer.ts'

const perSecond = (from: number, to: number, value: number): Values =>
  ({ times: Array.from({ length: to - from + 1 }, (_, i) => (from + i) * 1000), values: Array.from({ length: to - from + 1 }, () => value) })
const flight = (f: Partial<Flight>): Flight => ({ armed: [], throttle: [], track: [], ...f })

/** Two minutes: armed at 30 s, flying north at 10 m/s until disarmed at 90 s. */
describe('FlightTotalsTests', () => {
  it('TimeAndDistanceAreCountedWhileArmed', () => {
    const t = flightTotals(flight({ speed: perSecond(0, 100, 10), armed: [{ time: 20000, armed: true }, { time: 80000, armed: false }] }))
    expect(t).toEqual({ airTime: 60, distance: 600, mostAway: null })
  })
  it('AHoverIsInTheAirButGoesNowhere', () => {
    expect(flightTotals(flight({ speed: perSecond(0, 60, 0.1), throttle: [perSecond(0, 60, 0), perSecond(0, 60, 40)] }))).toMatchObject({ airTime: 60, distance: 0 })
  })
  it('StandingArmedOnTheGroundIsNeither', () => {
    expect(flightTotals(flight({ speed: perSecond(0, 60, 0.1), armed: [{ time: 0, armed: true }], throttle: [perSecond(0, 60, 5)] }))).toMatchObject({ airTime: 0, distance: 0 })
  })
  it('ALongGapIsNotCountedAsFlown', () => {
    expect(flightTotals(flight({ speed: { times: [0, 1000, 601000], values: [20, 20, 20] } }))).toMatchObject({ airTime: 11, distance: 220 })
  })
  it('HomeIsWhereEachFlightWasArmed', () => {
    const track = [[0, 50, 10], [1000, 50.01, 10], [5000, 51, 10], [8000, 51, 10], [9000, 51.02, 10], [9500, 0, 80]].map(([time, lat, lng]) => ({ time: time!, lat: lat!, lng: lng! }))
    expect(flightTotals(flight({ armed: [{ time: 0, armed: true }, { time: 4000, armed: false }, { time: 7000, armed: true }], track })).mostAway).toBeCloseTo(2223.9, 0)
  })
  it('ALogWithoutAnyOfItHasNothingToSay', () => {
    expect(flightTotals(flight({}))).toEqual({ airTime: null, distance: null, mostAway: null })
  })
  it('ATelemetryLogIsSummedUp', () => {
    const log = TlogLog.from(telemetryLog())
    const s = summarizeLog(log)
    expect(s).toMatchObject({ vehicle: 'FIXED_WING', sysid: 3, date: START, duration: 120, airTime: 60, distance: 600 })
    expect(s.mostAway).toBeCloseTo(590.5, 0)
    expect([s.home!.lat, s.home!.lng]).toEqual([expect.closeTo(34, 6), expect.closeTo(-118, 6)])
    // and it can be asked as a dataflash log is
    expect(log.skipped).toBe(242)
    expect(logModes(log).map((m) => m.name)).toEqual(['Manual', 'Auto', 'Manual'])
    expect(logEvents(log).map((e) => [e.label, e.timeMs])).toEqual([['EV: ARMED', 30_000], ['EV: DISARMED', 90_000]])
    expect(logTracks(log)[0]).toMatchObject({ source: 'GLOBAL_POSITION_INT' })
    expect(log.instances.get('HEARTBEAT')).toEqual(['3.1', '255.1'])
  })
  it('ATelemetryLogWithoutPacketsOrStoppedGivesNothing', async () => {
    expect(TlogLog.from(new Uint8Array(9000).fill(0xfd)).count).toBe(0)
    expect(TlogLog.from(new Uint8Array(0)).count).toBe(0)
    const stop = new AbortController()
    stop.abort()
    const { bytesSource } = await import('../../src/logs/source.ts')
    await expect(TlogLog.open(bytesSource(telemetryLog()), { signal: stop.signal })).rejects.toThrow()
  })
  const dataflash = (...more: string[]) => {
    const lines = ['FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns', 'FMT, 130, 45, GPS, QBIHBcLLefffB, TimeUS,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd,GCrs,VZ,U',
      'FMT, 131, 12, EV, QB, TimeUS,Id', 'FMT, 132, 40, PARM, QNf, TimeUS,Name,Value', 'FMT, 133, 20, CTUN, Qf, TimeUS,ThO']
    for (let s = 1; s <= 100; s++) lines.push(`GPS, ${s * 1e6}, ${s < 5 ? 1 : 3}, ${100000000 + s * 1000}, 2400, 12, 0.8, ${(28.5 + s * 0.0001).toFixed(7)}, -80.5, 100, 8, 0, 0, 1`)
    return summarizeLog(TextLog.from(new TextEncoder().encode([...lines, ...more].join('\n'))))
  }
  it('ItsTrackAndHomeStartAtTheGpsFix', () => {
    // where it was before the fix stretched some pictures across an ocean
    const s = dataflash('GPS, 101000000, 1, 100101000, 2400, 0, 99, 0, 0, 0, 0, 0, 0, 1', 'GPS, 102000000, 1, 100102000, 2400, 0, 99, 0.0000012, -0.0000034, 0, 0, 0, 0, 1')
    expect(s.track).toHaveLength(100)
    expect(s.track.every((p) => p[0] > 28 && p[1] < -80)).toBe(true)
    expect(s.home!.lat).toBeGreaterThan(28)
  })
  it('ADataflashLogGoesByItsArmedEvents', () => {
    expect(dataflash('EV, 20000000, 10', 'EV, 25000000, 25', 'EV, 70000000, 11')).toMatchObject({ airTime: 50, distance: 400 })
    expect(dataflash('EV, 70000000, 11').airTime).toBe(65)
  })
  it('ADataflashLogThatDoesNotSayIsAFlightUnlessItLogsWhileDisarmed', () => {
    expect(dataflash().airTime).toBe(95)
    expect(dataflash('PARM, 1, LOG_DISARMED, 0').airTime).toBe(95)
    expect(dataflash('PARM, 1, LOG_DISARMED, 1')).toMatchObject({ airTime: 0, mostAway: 0 })
  })
})
describe('LogIndexTextTests', () => {
  it('TimesAreHoursMinutesAndSeconds', () => {
    expect([0, 3196, 4490.9, 3599.5, 30 * 3600 + 5, -5, NaN].map(durationText)).toEqual(['00:00:00', '00:53:16', '01:14:51', '01:00:00', '30:00:05', '00:00:00', '00:00:00'])
  })
  it('DatesAreWrittenAsTheSystemWritesThem', () => {
    const d = new Date(2026, 11, 15, 16, 5, 30).getTime()
    expect(logDateText(d, 'en-US').replaceAll('\u202f', ' ')).toBe('12/15/26, 4:05 PM')
    expect(logDateText(d, 'de-DE')).toBe('15.12.26, 16:05')
    expect(logDateText(null)).toBe('')
  })
  it('LongDistancesAreKilometers', () => {
    expect([distanceText(2685.2, 'en-US'), distanceText(143883.8, 'en-US')]).toEqual(['2,685 m', '143.9 km'])
  })
  const wrap = (p: string, w: number) => wrapPath(p, w, (s) => s.length)
  it('APathBreaksAfterItsSlashes', () => {
    expect(wrap('C:\\logs\\SITL', 12)).toEqual(['C:\\logs\\SITL'])
    expect(wrap('', 10)).toEqual([])
    expect(wrap('C:\\Users\\Documents\\logs\\SITL\\1', 12)).toEqual(['C:\\Users\\', 'Documents\\', 'logs\\SITL\\1'])
    expect(wrap('\\\\server\\share\\logs', 10)).toEqual(['\\\\server\\', 'share\\logs'])
  })
  it('ANameTooWideIsBrokenAndNothingIsLost', () => {
    const path = 'C:\\averyveryverylongfolder\\x'
    for (let w = 0; w < 30; w++) {
      expect(wrap(path, w).join('')).toBe(path)
      expect(wrap(path, w).every((l) => l.length <= Math.max(1, w))).toBe(true)
    }
  })
})
describe('TelemetryLogIndex', () => {
  const entry = (relativePath: string, modified = 0, size = 5000) => ({ relativePath, modified, size })
  it('groups them by the folders of the sorting', () => {
    const at = new Date(2026, 11, 15, 20).getTime()
    const groups = groupTlogs([
      entry('2026-12-15 20-00-00.tlog', at + 60_000), entry('SMALL/2026-12-16 20-00-00.tlog'), entry('QUADROTOR\\1\\2026-12-14 20-00-00.tlog', at), entry('quadrotor/2/x.tlog', at - 1),
      entry('SITL/VTOL_TILTROTOR/3/99/2026-12-01 08-00-00.tlog'), entry('BAD/y.tlog'),
    ])
    expect(groups.map((g) => [g.name, g.aside, g.logs.length])).toEqual([['Not sorted yet', false, 1], ['Quadrotor', false, 2], ['SITL · VTOL Tiltrotor', false, 1], ['Too small to play', true, 1], ['Without a heartbeat', true, 1]])
    expect(groups[0]!.logs[0]).toMatchObject({ start: at, duration: 60 })
    expect(groups[1]!.logs.map((l) => [l.system, l.duration])).toEqual([['2', null], ['1', 86_400]])
    expect(groups[2]!.logs[0]!.system).toBe('3 · 99')
  })
  it('reads the start from the name, and leaves a name that is not one', () => {
    expect(startFromName('2026-12-15 20-00-00-1.tlog')).toBe(new Date(2026, 11, 15, 20).getTime())
    expect([startFromName('2026-13-15 20-00-00.tlog'), startFromName('flight.tlog')]).toEqual([undefined, undefined])
    expect(['GROUND_ROVER', 'My plane', 'TYPE_2'].map(typeFolderName)).toEqual(['Ground Rover', 'My plane', 'Type 2'])
  })
})
