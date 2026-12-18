/** Ported from MissionPlannerTests/Utilities/DataFlashLogTests.cs, under its names. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BinLog } from '../../src/logs/bin.ts'
import { gpsTimeToEpoch, halfFloat } from '../../src/logs/format.ts'
import { lineAtTime, logModes, logParams, logTracks, logTypes, vehicleOf } from '../../src/logs/query.ts'
import { recordLine, TextLog } from '../../src/logs/text.ts'
import { LogWriter, messageLength, sampleLog, SHORTS } from './writer.ts'

const open = (w: LogWriter) => BinLog.from(w.toArray())
const all = (log: BinLog | TextLog, ...types: string[]) => [...log.of(...types)]
const asText = (log: BinLog) => new TextEncoder().encode([...log.records()].map((r) => `${recordLine(log, r)}\r\n`).join(''))
const testdata = (name: string) => new Uint8Array(readFileSync(new URL(`../../../../testdata/logs/${name}`, import.meta.url)))

describe('DataFlashLogTests', () => {
  it('DecodesEveryFormatCharacter', () => {
    const log = open(sampleLog())
    const [a] = all(log, 'TSTA')
    expect(a!.type).toBe('TSTA')
    expect(['TimeUS', 'b', 'B', 'h', 'H', 'i', 'I', 'q', 'Q', 'f', 'd'].map((f) => a!.value(f))).toEqual(
      [1000, -5, 250, -30000, 65000, -2000000000, 4000000000, -9000000000000000000n, 18446744073709551615n, 1.5, 2.25])
    expect(a!.text('Q')).toBe('18446744073709551615')
    expect(a!.text('b')).toBe('-5')
    expect(a!.timeMs).toBe(1)
    const [b] = all(log, 'TSTB')
    for (const [f, x] of [['c', -123.45], ['C', 543.21], ['e', -12345.67], ['E', 40000000], ['L', -35.363261]] as const) expect(b!.number(f)).toBeCloseTo(x, 9)
    expect(['n', 'N', 'Z', 'M'].map((f) => b!.text(f))).toEqual(['ABCD', 'sixteen_chars_ok', 'hello world', '5'])
    expect(Array.from(b!.value('a') as Int16Array)).toEqual(SHORTS)
    expect(b!.text('a')).toBe(`[${SHORTS.join(' ')}]`)
    expect(b!.value('NoSuchField')).toBeUndefined()
  })
  it('reads half floats', () => {
    expect([0x3c00, 0xc000, 0x7bff, 0x0001, 0x7c00, 0x8000].map(halfFloat)).toEqual([1, -2, 65504, 2 ** -24, Infinity, -0])
  })
  it('IndexesMessagesAndFormats', () => {
    const log = open(sampleLog())
    expect(log.count).toBe(9 + 7 + 4 + 3 + 1 + 1 + 2 + 4 + 4)
    expect(all(log, 'FMT')).toHaveLength(9)
    expect([...log.counts.keys()].sort()).toEqual(['ATT', 'BAT', 'FMT', 'FMTU', 'GPS', 'MULT', 'TSTA', 'TSTB', 'UNIT'])
    expect(all(log, 'NONE')).toEqual([])
    const bat = log.formats.get('BAT')!
    expect([bat.id, bat.length, bat.letters, bat.fields.join()]).toEqual([203, messageLength('QBf'), 'QBf', 'TimeUS,Inst,Volt'])
    expect([bat.indexOf('Volt'), bat.indexOf('Nope')]).toEqual([2, -1])
    const lines = all(log, 'ATT', 'BAT')
    expect(lines.map((r) => r.type)).toEqual(['BAT', 'ATT', 'BAT', 'ATT', 'BAT', 'ATT', 'BAT', 'ATT'])
    expect(lines.every((r, i) => i === 0 || r.line > lines[i - 1]!.line)).toBe(true)
    for (const r of lines) expect(log.record(r.line).type).toBe(r.type)
  })
  it('SelectsInstances', () => {
    const log = open(sampleLog())
    expect(log.formats.get('BAT')!.instanceField).toBe(1)
    expect(log.instances.get('BAT')).toEqual(['0', '1'])
    expect(all(log, 'BAT[0]').map((r) => r.number('Volt'))).toEqual([12.5, 14.5])
    expect(all(log, 'BAT[0]').every((r) => r.instance === '0')).toBe(true)
    const second = all(log, 'BAT[1]')
    expect(second.map((r) => r.number('Volt'))).toEqual([13.5, 15.5])
    expect(all(log, 'BAT2').map((r) => r.line)).toEqual(second.map((r) => r.line))
    expect(all(log, 'BAT')).toHaveLength(4)
    expect(all(log, 'BAT[1]', 'GPS[0]')).toHaveLength(4)
  })
  it('InstanceColumnIsTheOneOfEachLog', () => {
    const other = new LogWriter().defineUnits().define(203, 'BAT', 'QfB', 'TimeUS,Volt,Inst')
    other.write('FMTU', 0, 203, 'sv#', 'F0-').write('BAT', 1, 11.1, 3)
    expect(all(open(sampleLog()), 'BAT')[1]!.instance).toBe('1')
    expect(all(open(other), 'BAT')[0]!.instance).toBe('3')
    expect(all(open(other), 'BAT[3]')).toHaveLength(1)
  })
  it('ReadsUnitsAndMultipliers', () => {
    const log = open(sampleLog())
    expect(log.units.get('v')).toBe('V')
    expect(log.multipliers.get('F')).toBe(1e-6)
    expect(log.unit('BAT', 'Volt')).toEqual({ unit: 'V', multiplier: 1 })
    expect(log.unit('BAT', 'TimeUS')).toEqual({ unit: 's', multiplier: 1e-6 })
    // c and C are scaled as they are read
    expect(log.unit('ATT', 'Roll')).toEqual({ unit: 'deg', multiplier: 1 })
    expect(log.unit('TSTA', 'b')).toEqual({ unit: '', multiplier: 1 })
    expect(log.unit('BAT[1]', 'Inst')).toEqual({ unit: 'instance', multiplier: 1 })
  })
  it('TimesAreRelativeToTheFirstGpsFix', () => {
    const log = open(sampleLog())
    const fix = gpsTimeToEpoch(2300, 100_000)
    expect(new Date(fix).toISOString()).toBe('2024-02-04T00:01:22.000Z')
    const gps = all(log, 'GPS').at(-1)!
    expect(log.epoch(gps.timeMs)).toBe(fix)
    expect(all(log, 'ATT').map((r) => log.epoch(r.timeMs) - fix)).toEqual([50, 150, 250, 350])
    expect(lineAtTime(log, fix - 500 - log.bootTime!)).toBe(gps.line)
  })
  it('SkipsNoiseAndBadBytesBetweenMessages', () => {
    const noisy = new LogWriter().defineUnits().define(203, 'BAT', 'QBf', 'TimeUS,Inst,Volt')
    noisy.bytes(0, 1, 2, 0xa3, 0x00, 0xa3, 0xa3, 0x95, 0x00).write('BAT', 1, 0, 1)
    // a lone first header byte, then a message whose body has the header's bytes
    noisy.bytes(0x55, 0x66, 0xa3).write('BAT', 2, 0, new DataView(Uint8Array.of(0xa3, 0x95, 0x80, 0x41).buffer).getFloat32(0, true))
    noisy.bytes(0xa3, 0x95, 0x07, 9, 9, 9).write('BAT', 3, 1, 3).bytes(0xa3, 0x95, 203, 4, 0, 0)
    const log = open(noisy)
    const bat = all(log, 'BAT')
    // the one cut short by the end isn't a message here; TP gives it whatever is there
    expect(bat.map((r) => r.number('TimeUS'))).toEqual([1, 2, 3])
    expect([bat[0]!.number('Volt'), bat[2]!.number('Inst')]).toEqual([1, 1])
    expect(log.skipped).toBe(9 + 3 + 6 + 6)
    for (let i = 0; i < log.count; i++) expect(log.record(i).texts().length).toBeGreaterThan(0)
  })
  it('RandomAccessMatchesFileOrderInALargeLog', () => {
    const w = new LogWriter().defineUnits().define(204, 'ATT', 'QffI', 'TimeUS,Roll,Pitch,Seq').define(205, 'IMU', 'QBfffZ', 'TimeUS,I,AccX,AccY,AccZ,Pad')
    w.write('FMTU', 0, 205, 's#ooo-', 'F-----')
    const count = 12_000
    for (let i = 0; i < count; i++) {
      w.write('ATT', i * 2500, i * 0.5, -i * 0.25, i)
      if (i % 3 === 0) w.write('IMU', i * 2500 + 1, i % 2, i, i * 2, i * 3, 'x')
    }
    const log = open(w)
    const forward = all(log, 'ATT')
    expect(forward.map((r) => r.number('Seq'))).toEqual(Array.from({ length: count }, (_, i) => i))
    for (let i = count - 1; i >= 0; i -= 7) expect(log.record(forward[(i * 7919) % count]!.line).number('Seq')).toBe((i * 7919) % count)
    const imu = all(log, 'IMU')
    expect(imu).toHaveLength(count / 3)
    expect(imu.every((r) => r.number('AccZ') === 3 * r.number('AccX'))).toBe(true)
    expect(all(log, 'IMU[1]')).toHaveLength(count / 6)
    const both = all(log, 'ATT', 'IMU')
    expect(both.every((r, i) => i === 0 || r.timeMs >= both[i - 1]!.timeMs)).toBe(true)
    // the quick way gives the same
    const quick: number[] = []
    log.numbers(log.select('IMU[1]')!, 'AccY', (_l, _t, v) => quick.push(v))
    expect(quick).toEqual(all(log, 'IMU[1]').map((r) => r.number('AccY')))
  })
  it('TextConversionReadsBackTheSameValues', () => {
    const w = sampleLog().define(210, 'MSG', 'QZ', 'TimeUS,Message').define(211, 'NUM', 'Qfd', 'TimeUS,f,d')
    w.write('MSG', 11e6, 'Frame: QUAD/X, 4 motors\t\\ é').write('NUM', 11e6, 1e-6, 1e22).write('NUM', 11e6, NaN, -0.1)
    const bin = open(w)
    const text = TextLog.from(asText(bin))
    expect(text.count).toBe(bin.count)
    expect([...text.counts]).toEqual(expect.arrayContaining([...bin.counts]))
    for (let i = 0; i < bin.count; i++) {
      const [a, b] = [bin.record(i), text.record(i)]
      expect(b.type).toBe(a.type)
      if (a.type !== 'FMT') expect(b.texts()).toEqual(a.texts())
    }
    expect(recordLine(bin, all(bin, 'NUM')[0]!)).toBe('NUM, 11000000, 1E-06, 1E+22')
    expect(all(text, 'GPS').at(-1)!.text('Lat')).toBe('-35.363261')
    expect(text.bootTime).toBe(bin.bootTime)
    expect(all(text, 'BAT[1]')).toHaveLength(2)
  })
  it('ArduCopterLogMatchesPymavlink', () => {
    const expected = JSON.parse(readFileSync(new URL('../../../../testdata/logs/copter-sitl.expected.json', import.meta.url), 'utf8').replace(/\bNaN\b/g, 'null')) as
      { counts: Record<string, number>; first: Record<string, Record<string, unknown>>; last: Record<string, Record<string, unknown>> }
    const log = BinLog.from(testdata('copter-sitl.bin'))
    let total = 0
    for (const [type, n] of Object.entries(expected.counts)) {
      const items = all(log, type)
      expect(items.length, type).toBe(n)
      total += n
      for (const [want, have] of [[expected.first[type]!, items[0]!], [expected.last[type]!, items.at(-1)!]] as const) {
        for (const [field, x] of Object.entries(want)) {
          const v = have.value(field)
          const what = `${type}.${field}`
          if (x === null) expect(v, what).toBeNaN()
          else if (typeof x === 'number') expect(Math.abs(Number(v) - x), what).toBeLessThanOrEqual(Math.max(1e-9, Math.abs(x) * 1e-7))
          else if (typeof x === 'string') expect(type === 'FMT' && field === 'Columns' ? String(v).replaceAll(' ', '') : v, what).toBe(x)
          else expect(Array.from(v as Int16Array), what).toEqual(x)
        }
      }
    }
    expect(log.count).toBe(total)
    expect(log.skipped).toBe(0)
    expect(vehicleOf(log).version).toMatch(/^ArduCopter V/)
    expect(logParams(log).find((p) => p.name === 'LOG_DISARMED')?.value).toBe(1)
    expect(log.bootTime).toBeDefined()
    expect(log.unit('BAT', 'Volt')).toEqual({ unit: 'V', multiplier: 1 })
    expect(log.unit('BAT', 'TimeUS').unit).toBe('s')
    expect(log.unit('BAT', 'TimeUS').multiplier).toBeCloseTo(1e-6, 13)
    expect(log.unit('IMU', 'AccX').unit).toBe('m/s/s')
    const imus = log.instances.get('IMU')!
    expect(imus.length).toBeGreaterThan(1)
    expect(imus.reduce((n, i) => n + all(log, `IMU[${i}]`).length, 0)).toBe(log.counts.get('IMU'))
    expect(log.firmware).toBe('ArduCopter2')
    expect(logModes(log)[0]).toMatchObject({ mode: 0, name: 'Stabilize' })
    expect(logTracks(log).map((t) => t.source)).toContain('GPS[0]')
    expect(logTypes(log).find((t) => t.name === 'IMU')).toMatchObject({ instances: imus })
  })
})
describe('text logs', () => {
  it('reads the ones of old firmware', () => {
    const log = TextLog.from(new TextEncoder().encode([
      'ArduCopter V3.1.5 (3c57e771)', 'Free RAM: 1331', 'FMT, 130, 45, GPS, BIHBcLLeeEefI, Status,TimeMS,Week,NSats,HDop,Lat,Lng,RelAlt,Alt,Spd,GCrs,VZ,T',
      'FMT, 3, 5, MODE, Mh, Mode,ThrCrs', 'GPS, 3, 130040903, 1769, 10, 0.00, -35.3547178, 149.1696673, 885.52, 870.45, 24.56, 321.44, 2.450000, 127615', 'MODE, AUTO, 452', 'MODE, AUT',
    ].join('\n')))
    const gps = all(log, 'GPS')[0]!
    expect([gps.number('Lat'), gps.timeMs]).toEqual([-35.3547178, 127615])
    expect(new Date(log.epoch(gps.timeMs)).toISOString()).toBe('2013-12-02T12:07:04.903Z')
    expect(logModes(log).map((m) => m.name)).toEqual(['AUTO', 'AUT'])
  })
})
