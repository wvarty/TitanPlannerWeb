/** LogOutput's test of MissionPlannerTests/Utilities/DataFlashLogTests.cs, and what each export writes. */
import { describe, expect, it } from 'vitest'
import { exportLog, type ExportOptions, type Sink } from '../../src/logs/export.ts'
import { drain, type DataLog } from '../../src/logs/format.ts'
import { BinLog } from '../../src/logs/bin.ts'
import { magOffsets } from '../../src/logs/mag.ts'
import { TextLog } from '../../src/logs/text.ts'
import { TlogLog } from '../../src/logs/tlog.ts'
import { encodeV1, encodeV2 } from '../../src/mavlink/index.ts'
import { tlogRecord } from '../../src/link/tlog.ts'
import { readWaypoints } from '../../src/mission/files.ts'
import type { LogFormatName } from '../../src/api/services-logs.ts'
import { LogWriter, sampleLog, SHORTS, START, telemetryLog } from './writer.ts'

class Memory implements Sink {
  readonly #parts: number[] = []
  get position(): number {
    return this.#parts.length
  }
  write(d: string | Uint8Array): void {
    for (const b of typeof d === 'string' ? new TextEncoder().encode(d) : d) this.#parts.push(b)
  }
  patch(at: number, b: Uint8Array): void {
    b.forEach((x, i) => (this.#parts[at + i] = x))
  }
  get bytes(): Uint8Array {
    return Uint8Array.from(this.#parts)
  }
}
function run(log: DataLog, to: LogFormatName, o: ExportOptions = {}): Record<string, Memory> {
  const files: Record<string, Memory> = {}
  drain(exportLog(log, to, (suffix) => (files[suffix] = new Memory()), o))
  return files
}
const text = (m: Memory | undefined) => new TextDecoder().decode(m!.bytes)
const fromText = (s: string) => TextLog.from(new TextEncoder().encode(s))
const concat = (parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]))

/** Enough of a reader to see that each size in a MAT-file is right: names with their class, dimensions and values. */
type Mat = { name: string; rows: number; cols: number; values: (number | string | Mat)[] }
function readMat(b: Uint8Array): Map<string, Mat> {
  const v = new DataView(b.buffer)
  expect(new TextDecoder().decode(b.subarray(0, 19))).toBe('MATLAB 5.0 MAT-file')
  expect([v.getUint16(124, true), v.getUint16(126, true)]).toEqual([0x100, 0x4d49])
  const element = (at: number) => ({ type: v.getUint32(at, true), size: v.getUint32(at + 4, true), body: at + 8, next: at + 8 + ((v.getUint32(at + 4, true) + 7) & ~7) })
  const matrix = (at: number): Mat => {
    const whole = element(at)
    expect(whole.type).toBe(14)
    const flags = element(whole.body), dims = element(flags.next), name = element(dims.next)
    const m: Mat = { name: new TextDecoder().decode(b.subarray(name.body, name.body + name.size)), rows: v.getInt32(dims.body, true), cols: v.getInt32(dims.body + 4, true), values: [] }
    let p = name.next
    const kind = v.getUint8(flags.body)
    if (kind === 1) {
      for (; p < whole.next; p = element(p).next) m.values.push(matrix(p))
    } else {
      const d = element(p)
      if (kind === 4) m.values.push(String.fromCharCode(...new Uint16Array(b.slice(d.body, d.body + d.size).buffer)))
      else for (let i = 0; i < d.size; i += 8) m.values.push(v.getFloat64(d.body + i, true))
      p = d.next
    }
    expect(p).toBe(whole.next)
    if (kind !== 4) expect(m.values).toHaveLength(m.rows * m.cols)
    return m
  }
  const out = new Map<string, Mat>()
  for (let p = 128; p < b.length; p = element(p).next) {
    const m = matrix(p)
    out.set(m.name, m)
  }
  return out
}
const texts = (m: Mat | undefined) => m!.values.map((x) => (x as Mat).values[0])

describe('exports', () => {
  it('LogExportsUseInvariantDecimals', () => {
    const log = fromText([
      'FMT, 146, 45, CMD, QHHHffffLLfB, TimeUS,CTot,CNum,CId,Prm1,Prm2,Prm3,Prm4,Lat,Lng,Alt,Frame',
      'FMT, 147, 23, RALY, QHHLLh, TimeUS,Tot,Seq,Lat,Lng,Alt',
      'FMT, 148, 40, GRAW, QIHBBddfBbB, TimeUS,WkMS,Week,numSV,sv,cpMes,prMes,doMes,mesQI,cno,lli',
      'CMD, 1000, 3, 0, 16, 0, 0, 0, 0, 47.3977419, 8.5455938, 488.5, 0',
      'CMD, 1001, 3, 1, 22, 15.5, 0, 0, 0, 47.3977419, 8.5455938, 50.5, 3',
      'RALY, 1003, 2, 0, 47.3977419, 8.5455938, 100.5',
      'GRAW, 1005, 86418125, 2295, 1, 7, 123456.125, 23456789.125, 12.345678, 5, 42, 0',
    ].join('\r\n'))
    const files = run(log, 'waypoints')
    expect(Object.keys(files)).toEqual(['-0.waypoints', '-rally-0.waypoints'])
    const plan = readWaypoints(text(files['-0.waypoints']))
    expect(plan.errors).toEqual([])
    expect(plan.home).toMatchObject({ lat: 47.3977419, lng: 8.5455938, alt: 488.5 })
    expect(plan.items).toEqual([expect.objectContaining({ command: 22, p1: 15.5, lat: 47.3977419, lng: 8.5455938, alt: 50.5, frame: 3 })])
    expect(text(files['-rally-0.waypoints'])).toContain('\t5100\t0\t0\t0\t0\t47.3977419\t8.5455938\t100.5\t1')
    const lines = text(run(log, 'rinex')['.obs']).split('\r\n')
    const g07 = lines.find((l) => l.startsWith('G07'))!
    expect(g07.slice(35, 49).trim()).toBe('12.345678')
    expect(g07.slice(3, 17).trim()).toBe('23456789.125')
    expect(lines.filter((l) => l.startsWith('>'))).toEqual(['> 2024 01 01 00 00 18.1250000  0  1'])
    expect(lines.slice(0, 18).every((l) => l.length === 80 || l.startsWith('>') || l.startsWith('G07'))).toBe(true)
  })

  const bin = () => BinLog.from(sampleLog().toArray())
  it('writes text that reads back', () => {
    const log = bin(), back = fromText(text(run(log, 'log')['.log']))
    expect(back.count).toBe(log.count)
    expect([...back.of('BAT')].map((r) => r.number('Volt'))).toEqual([12.5, 13.5, 14.5, 15.5])
    expect(() => run(back, 'log')).toThrow('text already')
  })
  it('writes CSV, with a title for one message', () => {
    const one = text(run(bin(), 'csv', { types: ['ATT'] })['.csv']).split('\r\n')
    expect(one[0]).toBe('Line,Time,Type,TimeUS,Roll,Pitch,Yaw')
    expect(one).toHaveLength(6)
    expect(one[2]!.split(',').slice(1)).toEqual(['10.150000', 'ATT', '10150000', '1', '-1.5', '359.99'])
    const all = text(run(bin(), 'csv')['.csv']).trimEnd().split('\r\n')
    expect(all).toHaveLength(bin().count)
    expect(all.find((l) => l.includes('FMT') && l.includes('"TimeUS,Roll,Pitch,Yaw"'))).toBeTruthy()
  })
  it('writes a DashWare table: a column for each field', () => {
    const rows = text(run(bin(), 'dashware', { types: ['ATT', 'BAT'] })['-dashware.csv']).trimEnd().split('\r\n').map((l) => l.split(','))
    expect(rows[0]).toEqual(['GLOBAL_TimeMS', 'BAT_TimeUS', 'BAT_Inst', 'BAT_Volt', 'ATT_TimeUS', 'ATT_Roll', 'ATT_Pitch', 'ATT_Yaw'])
    expect(rows).toHaveLength(9)
    expect(new Set(rows.map((r) => r.length))).toEqual(new Set([8]))
    expect(rows[1]).toEqual(['10000', '10000000', '0', '12.5', '', '', '', ''])
  })
  it('writes MATLAB matrices named as TP names them', () => {
    const w = sampleLog().define(205, 'MSG', 'QZ', 'TimeUS,Message').define(206, 'PARM', 'QNf', 'TimeUS,Name,Value').define(207, 'ISBD', 'QHHaaa', 'TimeUS,N,seqno,x,y,z')
    w.write('MSG', 5, 'hello').write('MSG', 6, 'again, and: more').write('PARM', 7, 'B', 2).write('PARM', 8, 'A', 1.5).write('ISBD', 9, 1, 0, SHORTS, SHORTS, SHORTS)
    const m = readMat(run(BinLog.from(w.toArray()), 'mat')['.mat']!.bytes)
    expect(texts(m.get('ATT_label'))).toEqual(['LineNo', 'TimeUS', 'Roll', 'Pitch', 'Yaw'])
    const att = m.get('ATT')!
    expect([att.rows, att.cols]).toEqual([4, 5])
    expect(att.values.slice(8, 12)).toEqual([0, 1, 2, 3])
    expect([...m.keys()].filter((k) => k.startsWith('BAT'))).toEqual(['BAT_label', 'BAT_0', 'BAT_1'])
    expect((m.get('MSG1')!.values as Mat[]).map((c) => texts(c))).toEqual([['MSG', 5, 'hello'], ['MSG', 6, 'again, and: more']])
    const parts = (m.get('ISBD1')!.values[0] as Mat).values as Mat[]
    expect([parts.length, parts[4]!.rows, texts(parts[4])[1]]).toEqual([7, 32, SHORTS[1]])
    const parm = m.get('PARM')!
    expect([parm.rows, parm.cols, texts(parm)]).toEqual([2, 2, ['A', 'B', 1.5, 2]])
    expect(texts(m.get('Seen'))).toContain('TSTA')
  })
  it('writes a telemetry log for MATLAB with its time as days', () => {
    const m = readMat(run(TlogLog.from(telemetryLog()), 'mat')['.mat']!.bytes)
    const speed = m.get('groundspeed_mavlink_vfr_hud_t')!
    expect([speed.rows, speed.cols]).toEqual([121, 2])
    const local = START - new Date(START).getTimezoneOffset() * 60_000
    expect(speed.values[0]).toBeCloseTo(local / 86_400_000 + 719_529, 6)
    expect(m.get('custom_mode_mavlink_heartbeat_t')!.rows).toBe(121)
  })

  const flight = () => fromText([
    'FMT, 1, 0, GPS, QBBIHBcLLef, TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd', 'FMT, 2, 0, ATT, Qccc, TimeUS,Roll,Pitch,Yaw', 'FMT, 3, 0, MODE, QMB, TimeUS,Mode,ModeNum',
    'FMT, 4, 0, MSG, QZ, TimeUS,Message', 'MSG, 1, ArduCopter V4.6.0 (1234abcd)',
    'GPS, 1000000, 0, 1, 0, 0, 2, 9, 0, 0, 0, 0', 'GPS, 2000000, 0, 3, 100000, 2300, 10, 1, 47.1, 8.1, 400, 0', 'MODE, 2000001, Loiter, 5',
    'ATT, 2500000, 1, -2, 350', 'GPS, 3000000, 0, 3, 101000, 2300, 10, 1, 47.2, 8.2, 410, 0', 'GPS, 4000000, 0, 3, 102000, 2300, 10, 1, 47.3, 8.3, 420, 0', '',
  ].join('\r\n'))
  it('writes the flight for Google Earth, a part for each mode', () => {
    const files = run(flight(), 'kmz')
    expect(Object.keys(files)).toEqual(['.kml', '-fp.kml'])
    const kml = text(files['.kml'])
    expect([...kml.matchAll(/<name>(\d Flight Path \w*)<\/name>/g)].map((m) => m[1])).toEqual(['0 Flight Path ', '1 Flight Path Loiter'])
    expect(kml).toContain('<coordinates>8.1,47.1,400 8.2,47.2,410</coordinates>')
    expect(kml).toContain('<heading>350</heading><tilt>2</tilt><roll>-1</roll>')
    expect(text(files['-fp.kml'])).toContain('<gx:duration>1</gx:duration>')
    expect(() => run(bin(), 'waypoints')).toThrow('no mission')
    expect(() => run(fromText('FMT, 2, 0, ATT, Qccc, TimeUS,Roll,Pitch,Yaw\nATT, 1, 1, 1, 1\n'), 'gpx')).toThrow('no GPS positions')
  })
  it('writes GPX with its times in UTC', () => {
    const gpx = text(run(flight(), 'gpx')['.gpx'])
    // week 2300 + 100 s, less 18 leap seconds
    expect(gpx).toContain('<trkpt lat="47.1" lon="8.1"><ele>400</ele><time>2024-02-04T00:01:22.000Z</time>')
    expect(gpx).toContain('<course>350</course><roll>1</roll><pitch>-2</pitch><mode>Loiter</mode>')
    expect(gpx.indexOf('<wpt')).toBeLessThan(gpx.indexOf('<trk>'))
  })

  it('splits a log into parts that read on their own', () => {
    const log = bin(), parts = Object.values(run(log, 'split', { pieces: 3 })).map((m) => BinLog.from(m.bytes))
    const count = (type: string) => parts.reduce((n, p) => n + (p.counts.get(type) ?? 0), 0)
    expect(parts).toHaveLength(3)
    expect([count('ATT'), count('BAT'), count('GPS')]).toEqual([4, 4, 2])
    expect(parts.every((p) => p.skipped === 0 && p.unit('BAT', 'Volt').unit === 'V')).toBe(true)
  })
  it('takes the files out of a log, and puts none elsewhere', () => {
    const w = new LogWriter().define(10, 'FILE', 'NIBZ', 'FileName,Offset,Length,Data')
    w.write('FILE', '@SYS/uarts.txt', 5, 3, 'two').write('FILE', '@SYS/uarts.txt', 0, 5, 'one, ').write('FILE', '@SYS/uarts.txt', 5, 3, 'twoXX').write('FILE', '../../evil', 0, 1, 'x')
    const files = run(BinLog.from(w.toArray()), 'files')
    expect(Object.keys(files)).toEqual(['-SYS_uarts.txt', '-evil'])
    expect(text(files['-SYS_uarts.txt'])).toBe('one, two')
  })
  it('moves every position of a .bin by the same, and nothing else', () => {
    const w = sampleLog().define(205, 'PARM', 'QNf', 'TimeUS,Name,Value').define(206, 'GRXS', 'QB', 'TimeUS,sv')
    w.write('PARM', 1, 'AHRS_ORIGIN_LAT', -35).write('PARM', 1, 'FLTMODE1', 5).write('GRXS', 1, 2)
    const log = BinLog.from(w.toArray())
    const out = BinLog.from(run(log, 'anonymous', { offset: { lat: 1, lng: 31.25 } })['_anon.bin']!.bytes)
    expect([out.count, out.counts.has('GRXS')]).toEqual([log.count - 1, false])
    const [none, fix] = [...out.of('GPS')]
    expect([none!.number('Lat'), none!.number('Lng')]).toEqual([0, 0])
    expect(fix!.number('Lat')).toBeCloseTo(-34.363261, 7)
    // over the date line
    expect(fix!.number('Lng')).toBeCloseTo(149.16523 + 31.25 - 360, 7)
    expect([...out.of('PARM')].map((r) => r.number('Value'))).toEqual([-34, 5])
    expect([...out.of('ATT', 'BAT')].map((r) => r.texts())).toEqual([...log.of('ATT', 'BAT')].map((r) => r.texts()))
    const asText = fromText(text(run(flight(), 'anonymous', { offset: { lat: 1, lng: 1 } })['_anon.log']))
    expect([...asText.of('GPS')].map((r) => r.text('Lat'))).toEqual(['0', '48.1000000', '48.2000000', '48.3000000'])
  })

  it('moves those of a telemetry log, and leaves out what holds others', () => {
    const at = (bytes: Uint8Array, s: number) => tlogRecord(bytes, START + s * 1000)
    const o = { sysid: 1, compid: 1 }
    const log = TlogLog.from(concat([
      at(encodeV2('HEARTBEAT', { type: 2, autopilot: 3 }, o), 0),
      at(encodeV1('GLOBAL_POSITION_INT', { lat: 470000000, lon: 80000000, alt: 5 }, { ...o, seq: 9 }), 1),
      at(encodeV2('MISSION_COUNT', { count: 3 }, o), 2),
      at(encodeV2('MISSION_ITEM_INT', { seq: 0, frame: 3, command: 16, x: 471000000, y: 81000000, z: 30 }, o), 2),
      at(encodeV2('MISSION_ITEM', { seq: 1, frame: 3, command: 16, x: 47.5, y: 8.5, z: 40 }, o), 2),
      at(encodeV2('MISSION_ITEM_INT', { seq: 2, frame: 1, command: 16, x: 100, y: 200, z: 3 }, o), 2),
      at(encodeV2('SIMSTATE', { lat: 470000000, lng: 80000000 }, o), 3),
      at(encodeV2('GPS_RTCM_DATA', { len: 3, data: [0xd3, 1, 2, 9, 9] as never }, o), 4),
      at(encodeV2('STATUSTEXT', { text: 'hi, "you"' }, o), 5),
    ]))
    const out = TlogLog.from(run(log, 'anonymous', { offset: { lat: 1, lng: -1 } })['-anon.tlog']!.bytes)
    expect([out.count, out.skipped, out.bootTime]).toEqual([log.count - 1, 0, log.bootTime])
    expect([...out.of('GLOBAL_POSITION_INT', 'SIMSTATE')].map((r) => [r.number('lat'), r.number('lon') || r.number('lng')])).toEqual([[480000000, 70000000], [480000000, 70000000]])
    expect([...out.of('MISSION_ITEM_INT', 'MISSION_ITEM')].map((r) => [r.number('x'), r.number('y')])).toEqual([[481000000, 71000000], [48.5, 7.5], [100, 200]])
    expect([...run(log, 'rtcm')['.rtcm']!.bytes]).toEqual([0xd3, 1, 2])
    expect(text(run(log, 'waypoints')['-0.waypoints']).split('\r\n').slice(1, 3)).toEqual(['0\t0\t3\t16\t0\t0\t0\t0\t47.1\t8.1\t30\t1', '1\t0\t3\t16\t0\t0\t0\t0\t47.5\t8.5\t40\t1'])
    const csv = text(run(log, 'csv')['.csv']).split('\r\n')
    expect(csv[1]).toMatch(/^2026-12-1\dT\d\d:00:01\.000,FE,1C, 0, 0, 9, 1, 1, {4}21,mavlink_global_position_int_t,time_boot_ms,0,lat,470000000,lon,80000000,/)
    expect(csv.find((l) => l.includes('statustext'))).toContain(',text,"hi, ""you""",')
  })

  it('finds a compass\'s offsets in a flown log', () => {
    const w = new LogWriter().defineUnits().define(10, 'MAG', 'QBhhhhhh', 'TimeUS,I,MagX,MagY,MagZ,OfsX,OfsY,OfsZ')
    w.write('FMTU', 0, 10, 's#------', 'F-------')
    for (let i = 0; i < 600; i++) {
      // all around, with the field off its center by what is asked for
      const z = 1 - (2 * (i + 0.5)) / 600, r = Math.sqrt(1 - z * z), a = i * 2.399963
      for (const k of [0, 1]) w.write('MAG', i, k, Math.round(450 * r * Math.cos(a)) + 30 + 5, Math.round(450 * r * Math.sin(a)) - 40, Math.round(450 * z) + 20 * k, 5, 0, 0)
    }
    const [one, two, ...rest] = drain(magOffsets(BinLog.from(w.toArray())))
    expect(rest).toEqual([])
    expect(one).toMatchObject({ compass: 'Compass 1', old: [5, 0, 0] })
    for (const [i, v] of [-30, 40, 0].entries()) expect(one!.offsets[i]).toBeCloseTo(v, 0)
    expect(two!.offsets[2]).toBeCloseTo(-20, 0)
    expect(() => drain(magOffsets(bin()))).toThrow('does not contain enough')
  })
})
