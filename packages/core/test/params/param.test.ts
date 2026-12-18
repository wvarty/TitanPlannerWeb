/** Ports TP MavlinkParamTests.cs. The list tests about renaming and threads have no counterpart here. */
import { describe, expect, it } from 'vitest'
import { ParamList, paramFromWire, paramToWire } from '../../src/params/param.ts'

describe('MavlinkParamTests', () => {
  it('ValuesKeepTheirWireType', () => {
    for (const [type, value, wire] of [
      [1, 200, [200, 0, 0, 0]], [2, -100, [0x9c, 0, 0, 0]], [3, 65000, [0xe8, 0xfd, 0, 0]], [4, -30000, [0xd0, 0x8a, 0, 0]],
      [5, 4000000000, [0, 0x28, 0x6b, 0xee]], [6, -2000000000, [0, 0x6c, 0xca, 0x88]], [9, 0.8, [0xcd, 0xcc, 0x4c, 0x3f]],
    ] as const) {
      const v = new DataView(new ArrayBuffer(4))
      v.setFloat32(0, paramToWire(value, type, true), true)
      expect([...new Uint8Array(v.buffer)], `type ${type}`).toEqual(wire)
      expect(paramFromWire(v.getFloat32(0, true), type, true)).toBe(value)
    }
  })
  it('FloatsAreReportedAtSinglePrecision', () => {
    const p = (x: number) => paramFromWire(Math.fround(x), 9, false)
    for (let i = -1000; i <= 1000; i++) expect([p(i), p(i / 10), p(i / 100)]).toEqual([i, i / 10, i / 100])
    expect([p(0.1), p(1234567), p(-0.000123), p(0), p(1e-9), p(3.4028234663852886e38)]).toEqual([0.1, 1234567, -0.000123, 0, 1e-9, 3.402823e38])
    expect(p(NaN)).toBeNaN()
  })
  it('IntegersAreStoredInFloatsByArduPilot', () => {
    expect(paramFromWire(255, 4, false)).toBe(255)
    expect(paramFromWire(16777216, 6, false)).toBe(16777216)
  })
  it('ListFindsParamsByName', () => {
    const l = new ParamList()
    for (let i = 0; i < 100; i++) l.set({ name: `P${i}`, value: i, type: 9 })
    expect([l.size, l.value('P42'), l.has('P99'), l.get('P100')]).toEqual([100, 42, true, undefined])
    l.set({ name: 'P42', value: 4242, type: 9 })
    expect([l.size, l.value('P42')]).toEqual([100, 4242])
  })
  it('keeps the default value when a PARAM_VALUE without one follows', () => {
    const l = new ParamList()
    l.replaceAll([{ name: 'A', value: 1, type: 9, defaultValue: 5 }], 1)
    l.set({ name: 'A', value: 2, type: 9 })
    expect(l.get('A')).toEqual({ name: 'A', value: 2, type: 9, defaultValue: 5 })
  })
})
