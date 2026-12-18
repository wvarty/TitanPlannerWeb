/** Writes dataflash logs for tests, without our reader. TP MissionPlannerTests/Utilities/DataFlashLogWriter.cs: scaled formats take the raw integer. */
import { tlogRecord } from '../../src/link/tlog.ts'
import { encodeV2, type MavMessageName, type MavMessages } from '../../src/mavlink/index.ts'

const SIZES: Record<string, number> = { b: 1, B: 1, M: 1, h: 2, H: 2, c: 2, C: 2, g: 2, i: 4, I: 4, f: 4, e: 4, E: 4, L: 4, n: 4, q: 8, Q: 8, d: 8, N: 16, Z: 64, a: 64 }
export type Value = number | bigint | string | readonly number[]
export const messageLength = (format: string): number => 3 + [...format].reduce((n, c) => n + SIZES[c]!, 0)

export class LogWriter {
  readonly #parts: Uint8Array[] = []
  readonly #formats = new Map<string, { type: number; format: string }>([['FMT', { type: 0x80, format: 'BBnNZ' }]])
  length = 0
  constructor() {
    this.#fmt(0x80, 89, 'FMT', 'BBnNZ', 'Type,Length,Name,Format,Columns')
  }
  define(type: number, name: string, format: string, columns: string): this {
    this.#formats.set(name, { type, format })
    this.#fmt(type, messageLength(format), name, format, columns)
    return this
  }
  #fmt(type: number, length: number, name: string, format: string, columns: string): void {
    this.write('FMT', type, length, name, format, columns)
  }
  write(name: string, ...values: Value[]): this {
    const { type, format } = this.#formats.get(name)!
    if (values.length !== format.length) throw new Error(`${name} takes ${format.length} values`)
    const b = new Uint8Array(messageLength(format))
    const v = new DataView(b.buffer)
    b.set([0xa3, 0x95, type])
    let at = 3
    for (const [i, c] of [...format].entries()) {
      const x = values[i]!
      const n = Number(x)
      switch (c) {
        case 'b': v.setInt8(at, n); break
        case 'B': case 'M': v.setUint8(at, n); break
        case 'h': case 'c': v.setInt16(at, n, true); break
        case 'H': case 'C': case 'g': v.setUint16(at, n, true); break
        case 'i': case 'e': case 'L': v.setInt32(at, n, true); break
        case 'I': case 'E': v.setUint32(at, n, true); break
        case 'q': v.setBigInt64(at, BigInt(x as number | bigint), true); break
        case 'Q': v.setBigUint64(at, BigInt(x as number | bigint), true); break
        case 'f': v.setFloat32(at, n, true); break
        case 'd': v.setFloat64(at, n, true); break
        case 'a': (x as readonly number[]).forEach((s, k) => v.setInt16(at + k * 2, s, true)); break
        default: b.set(new TextEncoder().encode(x as string).subarray(0, SIZES[c]), at)
      }
      at += SIZES[c]!
    }
    return this.bytes(...b)
  }
  bytes(...b: number[]): this {
    this.#parts.push(Uint8Array.from(b))
    this.length += b.length
    return this
  }
  toArray(): Uint8Array {
    const out = new Uint8Array(this.length)
    let at = 0
    for (const p of this.#parts) {
      out.set(p, at)
      at += p.length
    }
    return out
  }
  defineUnits(): this {
    this.define(177, 'UNIT', 'QbZ', 'TimeUS,Id,Label').define(178, 'MULT', 'Qbd', 'TimeUS,Id,Mult').define(179, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
    for (const [id, label] of [['s', 's'], ['v', 'V'], ['A', 'A'], ['d', 'deg'], ['m', 'm'], ['#', 'instance'], ['-', '']]) this.write('UNIT', 0, id!.charCodeAt(0), label!)
    for (const [id, mult] of [['F', 1e-6], ['0', 1], ['B', 0.01], ['-', 0]] as const) this.write('MULT', 0, id.charCodeAt(0), mult)
    return this
  }
}

export const SHORTS = Array.from({ length: 32 }, (_, i) => (i + 1) * ((i + 1) % 2 === 0 ? 1 : -100))
/** One message of every format letter, GPS, battery instances and units. */
export function sampleLog(): LogWriter {
  const log = new LogWriter().defineUnits()
  log.define(200, 'TSTA', 'QbBhHiIqQfd', 'TimeUS,b,B,h,H,i,I,q,Q,f,d')
  log.define(201, 'TSTB', 'QcCeELnNZMa', 'TimeUS,c,C,e,E,L,n,N,Z,M,a')
  log.define(202, 'GPS', 'QBBIHBcLLeffffB', 'TimeUS,I,Status,GMS,GWk,NSats,HDop,Lat,Lng,Alt,Spd,GCrs,VZ,Yaw,U')
  log.define(203, 'BAT', 'QBf', 'TimeUS,Inst,Volt')
  log.define(204, 'ATT', 'QccC', 'TimeUS,Roll,Pitch,Yaw')
  log.write('FMTU', 0, 203, 's#v', 'F-0').write('FMTU', 0, 204, 'sddd', 'FBBB').write('FMTU', 0, 202, 's#-------------', 'F--------------')
  log.write('TSTA', 1000, -5, 250, -30000, 65000, -2000000000, 4000000000, -9000000000000000000n, 18446744073709551615n, 1.5, 2.25)
  log.write('TSTB', 2000, -12345, 54321, -1234567, 4000000000, -353632610, 'ABCD', 'sixteen_chars_ok', 'hello world', 5, SHORTS)
  // no fix yet: not used for the log's time
  log.write('GPS', 9000000, 0, 1, 0, 0, 3, 121, 0, 0, 0, 0, 0, 0, 0, 1)
  log.write('GPS', 10000000, 0, 3, 100000, 2300, 10, 121, -353632610, 1491652300, 58400, 0, 0, 0, 0, 1)
  for (let i = 0; i < 4; i++) {
    log.write('BAT', 10000000 + i * 100000, i % 2, 12.5 + i)
    log.write('ATT', 10000000 + i * 100000 + 50000, i * 100, -150, 35999)
  }
  return log
}

export const START = Date.UTC(2026, 11, 15, 20)
export function telemetryLog(): Uint8Array {
  const parts: Uint8Array[] = []
  const write = <N extends MavMessageName>(second: number, name: N, m: Partial<MavMessages[N]>, sysid = 3) =>
    parts.push(tlogRecord(encodeV2(name, m, { sysid, compid: 1 }), START + second * 1000))
  for (let second = 0; second <= 120; second++) {
    const armed = second >= 30 && second < 90
    write(second, 'HEARTBEAT', { type: 6, autopilot: 8 }, 255)
    write(second, 'HEARTBEAT', { type: 1, autopilot: 3, base_mode: armed ? 128 : 0, custom_mode: armed ? 10 : 0 })
    const lat = second < 10 ? 0.00001 : 34 + Math.min(60, Math.max(0, second - 30)) * 0.00009
    write(second, 'GLOBAL_POSITION_INT', { lat: Math.trunc(lat * 1e7), lon: second < 10 ? 100 : -1180000000 })
    write(second, 'VFR_HUD', { groundspeed: armed ? 10 : 0, throttle: armed ? 50 : 0 })
    // bytes that aren't a packet
    parts.push(Uint8Array.of(0xfd, 7))
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
