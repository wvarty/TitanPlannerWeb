import { encodeV2, MAV_TYPE } from '@tgcs/core/mavlink/index.ts'
import { tlogRecord } from '@tgcs/core/link/tlog.ts'
import { existsSync, readdirSync, truncateSync, utimesSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSystemId } from '../src/index.ts'
import { hostWith, noFetch, put, tempDir } from './helpers.ts'

const heartbeat = (type: number, sysid: number, compid = 1) => encodeV2('HEARTBEAT', { type, autopilot: 3, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 }, { sysid, compid, seq: 0 })
const tlog = (...frames: Uint8Array[]) => Buffer.concat(frames.flatMap((f) => Array.from({ length: 60 }, (_, i) => tlogRecord(f, 1_700_000_000_000 + i * 1000))))
const old = (path: string, days = 1) => {
  const t = Date.now() / 1000 - days * 86_400
  utimesSync(path, t, t)
  return path
}

/** A dataflash log of these messages. */
function dataflash(params: [string, number][], messages: string[], sim = false): Buffer {
  const text = (s: string, n: number) => Buffer.from(s.padEnd(n, '\0'), 'latin1')
  const fmt = (type: number, length: number, name: string, format: string, columns: string) =>
    Buffer.concat([Buffer.of(0xa3, 0x95, 128, type, length), text(name, 4), text(format, 16), text(columns, 64)])
  const time = Buffer.alloc(8)
  return Buffer.concat([
    fmt(128, 89, 'FMT', 'BBnNZ', 'Type,Length,Name,Format,Columns'), fmt(40, 35, 'PARM', 'QNff', 'TimeUS,Name,Value,Default'),
    fmt(41, 75, 'MSG', 'QZ', 'TimeUS,Message'), fmt(42, 11, 'SIM', 'Q', 'TimeUS'),
    ...params.map(([n, v]) => {
      const f = Buffer.alloc(8)
      f.writeFloatLE(v)
      return Buffer.concat([Buffer.of(0xa3, 0x95, 40), time, text(n, 16), f])
    }),
    ...messages.map((m) => Buffer.concat([Buffer.of(0xa3, 0x95, 41), time, text(m, 64)])),
    ...(sim ? [Buffer.concat([Buffer.of(0xa3, 0x95, 42), time])] : []),
    Buffer.alloc(1024),
  ])
}
const tree = (dir: string) => (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/')).sort()

describe('logs', () => {
  it('lists telemetry logs in every folder, newest first', async () => {
    const { client, logDir } = hostWith(noFetch)
    expect(await client.call('logs.tlogs', {})).toEqual([])
    old(put(join(logDir, 'a.tlog'), 'x'), 3)
    old(put(join(logDir, 'QUADROTOR/1/b.TLOG'), 'xy'), 1)
    old(put(join(logDir, 'c.tlog'), 'x'), 2)
    put(join(logDir, 'd.rlog'), 'x')
    const list = await client.call('logs.tlogs', {})
    expect(list.map((l) => [l.name, l.size])).toEqual([['b.TLOG', 2], ['c.tlog', 1], ['a.tlog', 1]])
  })
  // MissionPlannerTests/Mavlink/Sysid32Tests.cs
  it('SignedParameterStorageIsInterpretedAsUnsigned', () => {
    expect(parseSystemId('-1')).toBe(4294967295)
    expect(parseSystemId('-2147483648')).toBe(0x80000000)
    expect(parseSystemId('-2.147483648E9')).toBe(0x80000000)
    expect(parseSystemId('256')).toBe(256)
    expect(parseSystemId('4294967295')).toBe(4294967295)
    expect(() => parseSystemId('4294967296')).toThrow(RangeError)
    expect(() => parseSystemId('-2147483649')).toThrow(RangeError)
    expect(() => parseSystemId('')).toThrow()
    expect(() => parseSystemId('1.5')).toThrow()
  })
  it('sorts by vehicle type and system id', async () => {
    const { client, logDir } = hostWith(noFetch, tempDir())
    const write = (name: string, data: Uint8Array | string) => old(put(join(logDir, name), data))
    write('empty.tlog', '')
    write('small.tlog', 'x')
    write('bad.tlog', new Uint8Array(3000))
    write('quad.tlog', tlog(heartbeat(MAV_TYPE.QUADROTOR, 7), heartbeat(MAV_TYPE.GCS, 255, 190)))
    write('quad.tlog.param', 'goes with it')
    write('quad.rlog', tlog(heartbeat(MAV_TYPE.QUADROTOR, 7)))
    write('quad2.txt', 'does not')
    write('tracked.tlog', tlog(heartbeat(MAV_TYPE.FIXED_WING, 3), heartbeat(MAV_TYPE.ANTENNA_TRACKER, 2)))
    const param = encodeV2('PARAM_VALUE', { param_id: 'BRD_SERIAL_NUM', param_value: 42, param_type: 9, param_count: 1, param_index: 0 }, { sysid: 1, compid: 1, seq: 0 })
    const sim = encodeV2('SIMSTATE', {}, { sysid: 1, compid: 1, seq: 0 })
    write('sim.tlog', tlog(param, sim, heartbeat(MAV_TYPE.GROUND_ROVER, 1)))
    write('writing.tlog', tlog(heartbeat(MAV_TYPE.QUADROTOR, 7)))
    put(join(logDir, 'fresh.tlog'), tlog(heartbeat(MAV_TYPE.QUADROTOR, 7)))
    write('00000001.bin', dataflash([['SYSID_THISMAV', 5], ['BRD_SERIAL_NUM', 9]], ['ArduCopter V4.6.0', 'Frame: HEXA/X']))
    write('00000002.bin', dataflash([['MAV_SYSID', -1]], ['ArduPlane V4.7.0'], true))
    write('00000003.bin', dataflash([], ['ArduCopter V4.6.0']))
    write('4.log', 'FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns\r\nPARM, 68613507, SYSID_THISMAV, 1\r\nMSG, 1, ArduRover V4.5\r\n' + '\r\n'.repeat(600))
    const exclude = [join(logDir, 'writing.tlog')]

    // as TP starts: telemetry logs in the folder itself
    const first = await client.call('logs.sort', { recursive: false, exclude })
    // the folder as it is, should the count be off on a system (seen on the Windows runner: 9)
    expect(first, tree(logDir).join(', ')).toEqual({ moved: 7, deleted: 1, skipped: [{ path: join(logDir, 'fresh.tlog'), reason: expect.stringContaining('less than a minute') }, { path: join(logDir, 'writing.tlog'), reason: 'It is being written' }] })
    expect(await client.call('logs.sort', { recursive: true, exclude })).toMatchObject({ moved: 3, deleted: 0, skipped: [{ path: join(logDir, '00000003.bin'), reason: 'It does not say which vehicle it is from' }, {}, {}] })
    const sorted = [
      '00000003.bin', 'BAD/bad.tlog', 'FIXED_WING/3/tracked.tlog', 'GROUND_ROVER/1/4.log', 'HEXAROTOR/5/9/00000001.bin', 'QUADROTOR/7/quad.rlog', 'QUADROTOR/7/quad.tlog',
      'QUADROTOR/7/quad.tlog.param', 'SITL/FIXED_WING/4294967295/00000002.bin', 'SITL/GROUND_ROVER/1/42/sim.tlog', 'SMALL/small.tlog', 'fresh.tlog', 'quad2.txt', 'writing.tlog',
    ]
    expect(tree(logDir)).toEqual(sorted)
    // again: everything is where it belongs
    expect(await client.call('logs.sort', { recursive: true, exclude })).toMatchObject({ moved: 0, deleted: 0 })
    expect(tree(logDir)).toEqual(sorted)
  })
  it('leaves a log whose place is taken', async () => {
    const { client, logDir } = hostWith(noFetch)
    old(put(join(logDir, 'a.tlog'), 'x'))
    put(join(logDir, 'SMALL/a.tlog'), 'the other')
    expect(await client.call('logs.sort', { recursive: false, exclude: [] })).toEqual({ moved: 0, deleted: 0, skipped: [{ path: join(logDir, 'a.tlog'), reason: `There is one of that name in ${join(logDir, 'SMALL')}` }] })
    expect(existsSync(join(logDir, 'a.tlog'))).toBe(true)
  })
  it('sorts another folder, and logs too big to read whole', async () => {
    const { client, logDir } = hostWith(noFetch)
    const other = tempDir()
    old(put(join(logDir, 'a.tlog'), 'x'))
    // holes take no room on the disk, and are read like the rest
    const big = old(put(join(other, 'big.bin'), dataflash([['SYSID_THISMAV', 5]], ['ArduCopter V4.6.0'])))
    truncateSync(big, 2 ** 31 + 4096)
    old(big)
    // one whose heartbeats come after the first 16 MB
    old(put(join(other, 'late.tlog'), Buffer.concat([Buffer.alloc(17 * 1024 * 1024, 0x55), tlog(heartbeat(MAV_TYPE.FIXED_WING, 3))])))
    expect(await client.call('logs.sort', { recursive: true, exclude: [], folder: other })).toEqual({ moved: 2, deleted: 0, skipped: [] })
    expect(tree(other)).toEqual(['FIXED_WING/3/late.tlog', 'QUADROTOR/5/big.bin'])
    expect(tree(logDir)).toEqual(['a.tlog'])
  }, 60_000)
})
