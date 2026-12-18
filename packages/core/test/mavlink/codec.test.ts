/** Ports TP MissionPlannerTests/Mavlink/MavlinkCodecTests.cs and the codec half of Sysid32Tests.cs. */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  allMessages, decodePayload, encodePayload, encodeV1, encodeV2, FIELD_SIZE, FrameParser, MAV_CMD, MAV_MISSION_TYPE,
  MAV_PARAM_TYPE, MavFrame, MAX_FRAME_LENGTH, sha256, Signer, type MavMessageName,
} from '../../src/mavlink/index.ts'

// Packed by pymavlink 2.4 (ardupilotmega dialect); the frames are TP's.
const V2Heartbeat = 'FD0900000501010000000400000002035103030C84'
const V2ParamValue = 'FD1900000601011600000080BB44B0042A0052544C5F414C5400000000000000000009B589'
const V2CommandLong = 'FD2000000701014C00000000803F00000000000000000000000000000000000000000000000090010101A00F'
const V2MissionCount = 'FD0500000801012C00000700010102C303'
const V2GpsRawInt = 'FD34000009010118000015CD5B07000000009EFEEBEACCCEE85840E908007900FFFF0000FFFF030AC0270900E8030000D0070000B80B0000A00F00009F8C76C7'
const V2StatusText = 'FD1600000A0101FD00000641726475436F707465722056342E372E302D646576CE88'
const V1Heartbeat = 'FE090B010100040000000203510303B98D'
const V1Attitude = 'FE1C0C01011EE8030000CDCCCC3DCDCC4CBE000040400AD7233C0AD7A33C8FC2F5BC858D'
const V2SignedHeartbeat = 'FD0901000D01010000000400000002035103032F2C03050403020100713739292783'

const hex = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'))
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex').toUpperCase()
const read = (b: Uint8Array) => new FrameParser().push(b)[0]
const hb = { type: 2, autopilot: 3, base_mode: 81, custom_mode: 4, system_status: 3, mavlink_version: 3 }

describe('MavlinkCodecTests', () => {
  it('DecodesPymavlinkFrames', () => {
    const f = read(hex(V2Heartbeat))!
    expect(f).toMatchObject({ v2: true, sysid: 1, compid: 1, seq: 5, msgid: 0, name: 'HEARTBEAT' })
    expect(f.data).toEqual(hb)
    expect(read(hex(V2ParamValue))!.as('PARAM_VALUE')).toEqual({
      param_id: 'RTL_ALT', param_value: 1500, param_type: MAV_PARAM_TYPE.REAL32, param_count: 1200, param_index: 42,
    })
    const c = read(hex(V2CommandLong))!
    expect(c.payloadLength).toBeLessThan(33)
    expect(c.as('COMMAND_LONG')).toMatchObject({
      command: MAV_CMD.COMPONENT_ARM_DISARM, param1: 1, param7: 0, target_system: 1, target_component: 1, confirmation: 0,
    })
    expect(read(hex(V2MissionCount))!.as('MISSION_COUNT')).toMatchObject({ count: 7, mission_type: MAV_MISSION_TYPE.RALLY })
    expect(read(hex(V2GpsRawInt))!.as('GPS_RAW_INT')).toMatchObject({
      time_usec: 123456789n, lat: -353632610, lon: 1491652300, alt: 584000, epv: 65535, satellites_visible: 10,
      alt_ellipsoid: 600000, hdg_acc: 4000, yaw: 35999,
    })
    expect(read(hex(V2StatusText))!.as('STATUSTEXT')).toMatchObject({ severity: 6, text: 'ArduCopter V4.7.0-dev' })
    expect(read(hex(V1Heartbeat))!).toMatchObject({ v2: false, seq: 11, data: hb })
    const a = read(hex(V1Attitude))!.as('ATTITUDE')
    expect(a.time_boot_ms).toBe(1000)
    expect([a.roll, a.pitch, a.yaw, a.yawspeed]).toEqual([0.1, -0.2, 3, -0.03].map(Math.fround))
  })

  it('EncodesTheSameBytesAsPymavlink', () => {
    const o = { sysid: 1, compid: 1 }
    expect(toHex(encodeV2('HEARTBEAT', hb, { ...o, seq: 5 }))).toBe(V2Heartbeat)
    expect(toHex(encodeV1('HEARTBEAT', hb, { ...o, seq: 11 }))).toBe(V1Heartbeat)
    expect(toHex(encodeV2('PARAM_VALUE', { param_value: 1500, param_count: 1200, param_index: 42, param_id: 'RTL_ALT', param_type: 9 }, { ...o, seq: 6 }))).toBe(V2ParamValue)
    expect(toHex(encodeV2('COMMAND_LONG', { param1: 1, command: MAV_CMD.COMPONENT_ARM_DISARM, target_system: 1, target_component: 1 }, { ...o, seq: 7 }))).toBe(V2CommandLong)
    expect(toHex(encodeV2('MISSION_COUNT', { target_system: 1, target_component: 1, count: 7, mission_type: 2 }, { ...o, seq: 8 }))).toBe(V2MissionCount)
    expect(toHex(encodeV1('ATTITUDE', { time_boot_ms: 1000, roll: 0.1, pitch: -0.2, yaw: 3, rollspeed: 0.01, pitchspeed: 0.02, yawspeed: -0.03 }, { ...o, seq: 12 }))).toBe(V1Attitude)
  })

  it('SignedPymavlinkFrameVerifiesWithTheSameKey', () => {
    const f = read(hex(V2SignedHeartbeat))!
    expect(f.signature).toEqual({ linkId: 3, timestamp: 0x0102030405n })
    const key = Uint8Array.from({ length: 32 }, (_, i) => i)
    expect(f.verify(key)).toBe(true)
    key[0] = 9
    expect(f.verify(key)).toBe(false)
  })

  // xorshift, so a failure repeats
  const random = (seed: number) => () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
    return (seed >>> 0) / 2 ** 32
  }
  const randomPayload = (rnd: () => number, def: ReturnType<typeof allMessages>[number]) => {
    const p = Uint8Array.from({ length: def.length }, () => Math.floor(rnd() * 256))
    for (const f of def.fields)
      for (let i = 0; i < Math.max(1, f.array); i++) {
        const last = f.offset + (i + 1) * FIELD_SIZE[f.type] - 1
        if (f.type === 'float' || f.type === 'double') p[last]! &= 0x3f
        // char arrays decode to strings: keep them printable, as the bytes themselves are raw()'s
        if (f.type === 'char') p[last] = 0x41 + (p[last]! % 26)
      }
    if (p[p.length - 1] === 0) p[p.length - 1] = 1
    return p
  }

  it('EveryMessageTypeRoundTripsThroughV2', () => {
    const rnd = random(1234)
    for (const def of allMessages()) {
      const payload = randomPayload(rnd, def)
      const f = read(encodeV2(def.name, decodePayload(def, payload) as never, { sysid: 1, compid: 1 }))!
      expect(f.name).toBe(def.name)
      expect(toHex(f.payload), def.name).toBe(toHex(payload))
      expect(toHex(encodePayload(def, f.data)), def.name).toBe(toHex(payload))
    }
  })

  it('MessagesBelow256RoundTripThroughV1', () => {
    const rnd = random(4321)
    for (const def of allMessages().filter((d) => d.id < 256)) {
      const payload = randomPayload(rnd, def)
      const f = read(encodeV1(def.name, decodePayload(def, payload) as never, { sysid: 7, compid: 9 }))!
      expect([f.v2, f.sysid, f.compid, f.msgid]).toEqual([false, 7, 9, def.id])
      // MAVLink 1 carries no extension fields; MAVLinkInterface cuts them on sending (MavlinkParse alone did not)
      expect(toHex(encodePayload(def, f.data).subarray(0, def.minLength)), def.name).toBe(toHex(payload.subarray(0, def.minLength)))
    }
  })

  it('ZeroPayloadIsSentAsOneByteAndDecodesAsZero', () => {
    const f = read(encodeV2('ATTITUDE', {}))!
    expect(f.payloadLength).toBe(1)
    expect(f.as('ATTITUDE')).toMatchObject({ time_boot_ms: 0, yawspeed: 0 })
  })

  it('ParserSkipsNoiseAndBadFramesAndKeepsStreamAligned', () => {
    const frames = [V2Heartbeat, V1Heartbeat, V2ParamValue, V2SignedHeartbeat, V2GpsRawInt]
    const rnd = random(99)
    const noise = Uint8Array.from({ length: 37 }, () => Math.floor(rnd() * 0xfc))
    const bad = hex(V2StatusText)
    bad[bad.length - 1]! ^= 0x55
    const stream = Buffer.concat([noise, hex(frames[0]!), bad, ...frames.slice(1).map(hex)])
    for (const size of [1, 7, stream.length]) {
      const p = new FrameParser()
      const got: string[] = []
      for (let i = 0; i < stream.length; i += size) got.push(...p.push(stream.subarray(i, i + size)).map((f) => toHex(f.bytes)))
      expect(got).toEqual(frames)
      expect(p.stats.badCrc).toBe(1)
      expect(p.stats.skippedBytes).toBe(37)
    }
  })

  it('a frame that swallowed the start of the next is rewound (MAVLinkInterface.readPacketAsync)', () => {
    const cut = hex(V2GpsRawInt)
    const lost = 15 // bytes dropped on the radio
    const next = hex(V2Heartbeat)
    const p = new FrameParser()
    const got = p.push(Buffer.concat([cut.subarray(0, cut.length - lost), next, hex(V2ParamValue)]))
    expect(got.map((f) => f.name)).toEqual(['HEARTBEAT', 'PARAM_VALUE'])
    expect(p.stats.badCrc).toBe(1)
  })

  it('TruncatedFramesAtTheEndOfAStreamReturnNull', () => {
    const f = hex(V2GpsRawInt)
    for (let n = 1; n < f.length; n++) expect(read(f.subarray(0, n))).toBeUndefined()
  })

  it('SingleBitErrorsAreRejected', () => {
    const f = hex(V2ParamValue)
    for (let i = 4; i < f.length; i++) {
      const c = f.slice()
      c[i]! ^= 0x10
      expect(read(c), `byte ${i}`).toBeUndefined()
    }
  })
})

/** Builds the 32-bit proposal's wire format without the encoder's helpers, as Sysid32Tests.Frame does. */
function frame(flags: number, source: number, target = 255, payload = [0, 0, 0, 0, 2, 3, 81, 4, 3], message = 0, extra = 50): Uint8Array {
  const le = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255]
  const b = [253, payload.length, flags, 0, 17, ...(flags & 2 ? le(source) : [source & 255]), 1, ...le(message).slice(0, 3), ...(flags & 4 ? le(target) : []), ...payload]
  let crc = 0xffff
  for (const x of [...b.slice(1), extra]) {
    crc ^= x
    for (let i = 0; i < 8; i++) crc = (crc >> 1) ^ (crc & 1 ? 0x8408 : 0)
  }
  b.push(crc & 255, crc >> 8)
  if (flags & 1) {
    b.push(3, 1, 0, 0, 0, 0, 0)
    b.push(...createHash('sha256').update(Buffer.alloc(32, 42)).update(Uint8Array.from(b)).digest().subarray(0, 6))
  }
  return Uint8Array.from(b)
}
const commandPayload = (target: number) => {
  const p = new Array<number>(33).fill(0)
  p[28] = 44; p[29] = 1; p[30] = Math.min(target, 255); p[31] = 190; p[32] = 1
  return p
}

describe('Sysid32Tests (P-CORE-03)', () => {
  it('IndependentFramesDecodeAllFlagCombinations', () => {
    for (let flags = 0; flags < 8; flags++)
      for (const id of [1, 255, 256, 0x7fffffff, 0x80000000, 0xffffffff]) {
        if (!(flags & 2) && id > 255) continue
        const target = flags & 4 ? 0xffffffff : 7
        const f = read(frame(flags, id, target, commandPayload(target), 76, 152))!
        expect(f).toMatchObject({ sysid: id, compid: 1, seq: 17, msgid: 76, targetSystem: target, targetComponent: 190 })
        expect(f.as('COMMAND_LONG').command).toBe(300)
        expect(f.signature !== undefined).toBe((flags & 1) !== 0)
      }
  })
  it('EncoderMatchesIndependentFramesAndSignatures', () => {
    const key = new Uint8Array(32).fill(42)
    for (const source of [1, 255, 256, 0xffffffff])
      for (const target of [0, 7, 0x80000000, 0xffffffff])
        for (const sign of [false, true]) {
          const got = encodeV2('COMMAND_LONG', { command: 300, confirmation: 1 }, {
            sysid: source, compid: 1, seq: 17, targetSystem: target, targetComponent: 190, signer: sign ? new Signer(key) : undefined,
          })
          const flags = (source > 255 ? 2 : 0) | (target > 255 ? 4 : 0) | (sign ? 1 : 0)
          const want = frame(flags, source, target, commandPayload(target), 76, 152)
          const n = sign ? got.length - 13 : got.length
          expect(toHex(got.subarray(0, n))).toBe(toHex(want.subarray(0, n)))
          if (sign) expect(read(got)!.verify(key)).toBe(true)
        }
    expect(() => encodeV2('HEARTBEAT', hb, { targetSystem: 0xffffffff })).toThrow(TypeError)
    expect(() => encodeV1('HEARTBEAT', hb, { sysid: 256 })).toThrow(RangeError)
  })
  it('WideHeaderTargetKeepsPayloadComponent', () => {
    const p = new Array<number>(33).fill(0)
    p[30] = 99; p[31] = 12
    for (const target of [256, 0x80000000, 0xffffffff]) {
      const f = new MavFrame(frame(4, 1, target, p, 76, 152))
      expect([f.targetSystem, f.targetComponent, f.isTargetedTo(target, 12), f.isTargetedTo(target, 190), f.isTargetedTo(1, 190)]).toEqual([target, 12, true, false, false])
    }
    expect(new MavFrame(frame(0, 1, 255, p, 76, 152)).targetSystem).toBe(99)
  })
  it('RejectUnknownFlagsAndTruncatedOrCorruptFrames', () => {
    for (const flags of [128, 129, 134, 135]) {
      const p = new FrameParser()
      const got = p.push(Buffer.concat([frame(flags, 1, 255, [...frame(0, 42)]), frame(2, 0xffffffff)]))
      expect(got.map((f) => f.sysid)).toEqual([0xffffffff])
    }
    const valid = frame(7, 0xffffffff)
    for (let n = 0; n < valid.length; n++) expect(() => new MavFrame(valid.subarray(0, n))).toThrow(RangeError)
    expect(frame(7, 0xffffffff, 255, new Array<number>(255).fill(0)).length).toBe(MAX_FRAME_LENGTH)
  })
  it('SmallDestinationPreservesPayloadBroadcast', () => {
    for (const target of [0, 255, 256, 0xffffffff]) {
      const f = new MavFrame(encodeV2('MANUAL_CONTROL' as MavMessageName, { target: 7, x: 1 } as never, { targetSystem: target }))
      expect(f.targetSystem).toBe(target)
      expect((f.incompatFlags & 4) !== 0).toBe(target > 255)
    }
  })
})

it('sha256 equals Node', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) {
    const b = Uint8Array.from({ length: n }, (_, i) => i)
    expect(toHex(sha256(b))).toBe(createHash('sha256').update(b).digest('hex').toUpperCase())
  }
})
