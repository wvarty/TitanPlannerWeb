import { describe, expect, it } from 'vitest'
import { MAV_PARAM_TYPE } from '../../src/mavlink/generated/enums.ts'
import { unpackParams } from '../../src/params/parampck.ts'

type P = [name: string, type: 1 | 2 | 3 | 4, value: number, def?: number]
const WIDTH = { 1: 1, 2: 2, 3: 4, 4: 4 }

/** As AP_Filesystem_Param.cpp packs them, padding so that no value crosses a `block`. */
function pack(list: P[], { defaults = false, block = 110, count = list.length, total = list.length } = {}): Uint8Array {
  const out: number[] = []
  const u16 = (n: number) => out.push(n & 255, n >> 8)
  u16(defaults ? 0x671c : 0x671b)
  u16(count)
  u16(total)
  let last = ''
  for (const [name, type, value, def] of list) {
    let common = 0
    while (common < 15 && common < name.length - 1 && last[common] === name[common]) common++
    last = name
    const rest = name.slice(common)
    const own = defaults && def !== undefined && def !== value
    const data = new Uint8Array(WIDTH[type] * (own ? 2 : 1))
    const v = new DataView(data.buffer)
    ;[value, def!].slice(0, own ? 2 : 1).forEach((x, i) => {
      if (type === 1) v.setInt8(i, x)
      else if (type === 2) v.setInt16(i * 2, x, true)
      else if (type === 3) v.setInt32(i * 4, x, true)
      else v.setFloat32(i * 4, x, true)
    })
    const at = out.length + 2 + rest.length
    if (Math.floor(at / block) !== Math.floor((at + data.length - 1) / block)) while (out.length % block) out.push(0)
    out.push(type | (own ? 16 : 0), common | ((rest.length - 1) << 4), ...[...rest].map((c) => c.charCodeAt(0)), ...data)
  }
  return Uint8Array.from(out)
}

const LIST: P[] = [
  ['ACRO_BAL_PITCH', 4, 1, 1], ['ACRO_BAL_ROLL', 4, 0.8, 1], ['ARMING_CHECK', 3, -70_000, 1], ['ARMING_RUDDER', 1, -2, 2],
  ['ATC_ACCEL_P_MAX', 4, 110_000, 110_000], ['BATT_CAPACITY', 3, 3300, 3300], ['MOT_PWM_MAX', 2, 2000, 0], ['MOT_PWM_MIN', 2, -1000, 1000],
]
describe('param.pck', () => {
  it('reads names, types and values, floats rounded as TP has them', () => {
    const t = [0, MAV_PARAM_TYPE.INT8, MAV_PARAM_TYPE.INT16, MAV_PARAM_TYPE.INT32, MAV_PARAM_TYPE.REAL32]
    expect(unpackParams(pack(LIST))).toEqual(LIST.map(([name, type, value]) =>
      ({ name, type: t[type], value, defaultValue: undefined })))
  })
  it('reads defaults, which are left out where they are the value', () =>
    expect(unpackParams(pack(LIST, { defaults: true }))!.map((p) => p.defaultValue)).toEqual(LIST.map((p) => p[3])))
  it('skips the padding between packets', () => {
    const many = Array.from({ length: 500 }, (_, i): P => [`SERVO${i}_FUNCTION`, ((i % 4) + 1) as 1 | 2 | 3 | 4, i % 100, 5])
    for (const block of [23, 80, 110, 239])
      expect(unpackParams(pack(many, { defaults: true, block }))!.map((p) => [p.name, p.value])).toEqual(many.map((p) => [p[0], p[2]]))
  })
  it('reads a view into a larger buffer', () => {
    const p = pack(LIST)
    const big = new Uint8Array(p.length + 20).fill(0xaa)
    big.set(p, 7)
    expect(unpackParams(big.subarray(7, 7 + p.length))).toHaveLength(LIST.length)
  })
  it('refuses what is not a whole file', () => {
    const good = pack(LIST)
    expect(unpackParams(new Uint8Array(5))).toBeUndefined()
    expect(unpackParams(Uint8Array.of(1, 2, 0, 0, 0, 0))).toBeUndefined()
    expect(unpackParams(pack(LIST, { count: 9, total: 9 }))).toBeUndefined()
    expect(unpackParams(pack(LIST, { total: 7 }))).toBeUndefined()
    for (let n = 6; n < good.length; n++) expect(unpackParams(good.subarray(0, n))).toBeUndefined()
    expect(unpackParams(Uint8Array.of(0x1b, 0x67, 1, 0, 1, 0, 7, 0, 65, 1))).toBeUndefined() // no type 7
    expect(unpackParams(Uint8Array.of(0x1b, 0x67, 1, 0, 1, 0, 1, 3, 65, 1))).toBeUndefined() // in common with nothing
  })
})
