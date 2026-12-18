/** What a graph is made of: expressions, TP's ready-made ones, changes of scale, thinning; and PX4's logs. */
import { describe, expect, it } from 'vitest'
import { BinLog } from '../../src/logs/bin.ts'
import { expressionSeries, magneticField, parseExpression } from '../../src/logs/expression.ts'
import { drain } from '../../src/logs/format.ts'
import { itemsFor, parseGraphs, parseItems, presets } from '../../src/logs/presets.ts'
import { logEvents, logParams, logTypes } from '../../src/logs/query.ts'
import { applyModifier, decimate, fieldSeries, parseModifier, stats } from '../../src/logs/series.ts'
import { ULog } from '../../src/logs/ulog.ts'
import { sampleLog } from './writer.ts'

const log = BinLog.from(sampleLog().toArray())
const values = (text: string, l = log) => Array.from(drain(expressionSeries(l, parseExpression(text))).y)

describe('graphs', () => {
  it('reads a field of one instance, in its unit', () => {
    const s = drain(fieldSeries(log, 'BAT[1]', 'Volt'))
    expect([...s.x]).toEqual([10100, 10300])
    expect([...s.y]).toEqual([13.5, 15.5])
  })
  it('works expressions out', () => {
    expect(values('ATT.Roll*2+1')).toEqual([1, 3, 5, 7])
    // a sum has a point for each of its messages, with the other's last value
    expect(values('BAT[0].Volt+BAT[1].Volt')).toEqual([26, 28, 30])
    expect(values('abs(ATT.Pitch)').every((v) => v === 1.5)).toBe(true)
    expect(values('max(ATT.Roll,2)')).toEqual([2, 2, 2, 3])
    expect(values('ATT.Roll**2 - -1')).toEqual([1, 2, 5, 10])
    // what is kept between samples starts anew with each graph
    expect(values('delta(ATT.Roll,"r")')).toEqual(values('delta(ATT.Roll,"r")'))
  })
  it('says what is wrong with one', () => {
    for (const bad of ['', 'ATT.Roll +', 'nope(1)', '(ATT.Roll', 'ATT.Roll 2']) expect(() => parseExpression(bad)).toThrow()
  })
  it('changes the scale as TP\'s modifiers do', () => {
    expect(applyModifier(10, parseModifier('x2 +5')!)).toBe(25)
    expect(applyModifier(10, parseModifier('+5 x2')!)).toBe(30)
    expect(applyModifier(10, parseModifier('/4')!)).toBe(2.5)
    expect(applyModifier(10, parseModifier('-1')!)).toBe(9)
    expect(parseModifier('/0')).toBeUndefined()
    expect(parseModifier('twice')).toBeUndefined()
  })
  it('thins a line and keeps every peak', () => {
    const n = 100_000, x = Float64Array.from({ length: n }, (_, i) => i), y = new Float64Array(n)
    y[12_345] = 9
    y[77_777] = -9
    const d = decimate({ x, y }, 0, n, 500)
    expect(d.x.length).toBeLessThanOrEqual(2002)
    expect([Math.max(...d.y), Math.min(...d.y)]).toEqual([9, -9])
    expect([...d.x].every((v, i) => i === 0 || v >= d.x[i - 1]!)).toBe(true)
    const near = decimate({ x, y }, 100, 110, 500)
    expect(near.x.length).toBeGreaterThanOrEqual(11)
    expect(stats({ x: Float64Array.of(1, 2, 3, 4), y: Float64Array.of(2, 4, NaN, 6) }, 1, 4)).toMatchObject({ count: 3, min: 2, max: 6, mean: 4, first: 2, last: 6 })
  })
  it('has TP\'s graphs, and shows those a log has the messages of', () => {
    expect(presets()).toHaveLength(363)
    const broken = presets().flatMap((g) => g.expressions).flatMap(parseItems).filter((i) => {
      try {
        parseExpression(i.text)
        return false
      } catch {
        return true
      }
    })
    // of functions TP doesn't have either
    expect(broken.every((i) => /flow_vel_ef|gps_vel_body|link_up/.test(i.text))).toBe(true)
    const [g] = parseGraphs('<graphs><graph name="A"><expression>NOPE.X</expression><expression>ATT.Roll ATT.Pitch:2</expression><description>d</description></graph></graphs>')
    expect(itemsFor(log, g!)).toEqual([{ text: 'ATT.Roll', type: 'ATT', field: 'Roll', right: false }, { text: 'ATT.Pitch', type: 'ATT', field: 'Pitch', right: true }])
    expect(presets().filter((p) => itemsFor(log, p).length > 0).length).toBeGreaterThan(0)
  })
  it('knows the earth\'s field', () => {
    // Canberra: about 12.5 degrees east, 66 up and 0.58 gauss by ArduPilot's tables
    const f = magneticField(-35.36, 149.17)!
    expect(f.declination).toBeGreaterThan(11)
    expect(f.declination).toBeLessThan(14)
    expect(f.inclination).toBeCloseTo(-66, -1)
    expect(f.intensity).toBeCloseTo(0.58, 1)
  })
})

/** A ULog by PX4's format: https://docs.px4.io/main/en/dev_log/ulog_file_format.html */
class ULogWriter {
  readonly #b: number[] = [0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35, 1, ...num(1_000_000n)]
  message(type: string, ...body: number[]): this {
    this.#b.push(body.length & 255, body.length >> 8, type.charCodeAt(0), ...body)
    return this
  }
  keyed(type: string, key: string, value: number[]): this {
    return this.message(type, key.length, ...str(key), ...value)
  }
  get bytes(): Uint8Array {
    return Uint8Array.from(this.#b)
  }
}
const str = (s: string) => [...new TextEncoder().encode(s)]
const num = (v: bigint) => [...new Uint8Array(BigUint64Array.of(v).buffer)]
const f32 = (...v: number[]) => [...new Uint8Array(Float32Array.from(v).buffer)]
const u16 = (v: number) => [v & 255, v >> 8]

describe('ULog', () => {
  const w = new ULogWriter().message('B', ...Array.from({ length: 40 }, () => 0))
    .message('F', ...str('vehicle_attitude:uint64_t timestamp;float[2] q;int8_t small;uint8_t[1] _padding0;'))
    .message('F', ...str('battery:uint64_t timestamp;point_s p;float v;')).message('F', ...str('point_s:float x;bool ok;'))
    .keyed('I', 'char[4] sys_name', str('PX4 ')).keyed('P', 'float MPC_XY_P', f32(0.95)).keyed('P', 'int32_t SYS_AUTOSTART', [0xa1, 0x0f, 0, 0])
    .message('A', 0, ...u16(0), ...str('vehicle_attitude')).message('A', 0, ...u16(1), ...str('battery')).message('A', 1, ...u16(2), ...str('battery'))
  for (let i = 0; i < 3; i++) {
    const t = num(BigInt(2_000_000 + i * 100_000))
    w.message('D', ...u16(0), ...t, ...f32(i, -i), 256 - 1 - i).message('D', ...u16(1 + (i % 2)), ...t, ...f32(7), 1, ...f32(12 + i))
  }
  w.message('L', 52, ...num(2_500_000n), ...str('Takeoff, now')).message('O', ...u16(50)).keyed('P', 'float MPC_XY_P', f32(1.5))
  const u = ULog.from(w.bytes)
  it('reads topics, nested ones and their instances', () => {
    expect([...u.of('vehicle_attitude')].map((r) => [r.timeMs, r.number('q[1]'), r.number('small')])).toEqual([[2000, -0, -1], [2100, -1, -2], [2200, -2, -3]])
    expect(u.formats.get('vehicle_attitude')!.fields.some((f) => f.includes('padding'))).toBe(false)
    expect(u.instances.get('battery')).toEqual(['0', '1'])
    expect([...u.of('battery[1]')].map((r) => [r.number('p.x'), r.number('p.ok'), r.number('v')])).toEqual([[7, 1, 13]])
    expect(drain(fieldSeries(u, 'battery[0]', 'v')).y).toEqual(Float64Array.of(12, 14))
  })
  it('has its messages and parameters as a dataflash log does', () => {
    expect(logParams(u).map((p) => [p.name, Number(p.value.toFixed(2)), p.changes.length])).toEqual([['MPC_XY_P', 1.5, 2], ['SYS_AUTOSTART', 4001, 1]])
    expect(logEvents(u).filter((e) => e.kind === 'message').map((e) => e.text)).toEqual(['Takeoff, now'])
    expect(logTypes(u).map((t) => t.name)).toEqual(expect.arrayContaining(['MSG', 'PARM', 'battery', 'vehicle_attitude']))
  })
  it('reads one that was cut short to its last whole message', () => {
    const cut = ULog.from(w.bytes.slice(0, -30))
    expect([...cut.of('vehicle_attitude')]).toHaveLength(3)
    expect(ULog.from(Uint8Array.of(1, 2, 3)).count).toBe(0)
  })
})
