/** MAVLink 1 and 2 framing with 32-bit system IDs. Ports TP MavlinkHeader.cs, MAVLinkMessage.cs and MavlinkParse.cs. */
import { crcAccumulate, crcCalculate } from './crc.ts'
import { decodePayload, encodePayload, messageById, messageByName, type MessageDef } from './payload.ts'
import type { MavMessageName, MavMessages } from './generated/messages.ts'
import { sha256 } from './sha256.ts'

export const STX2 = 0xfd
export const STX1 = 0xfe
export const IFLAG_SIGNED = 0x01
export const IFLAG_SYSID32 = 0x02
export const IFLAG_TARGET32 = 0x04
const IFLAGS_SUPPORTED = IFLAG_SIGNED | IFLAG_SYSID32 | IFLAG_TARGET32
export const SIGNATURE_LENGTH = 13
export const MAX_FRAME_LENGTH = 255 + 17 + 2 + SIGNATURE_LENGTH
/** TP: MAV_COMP_ID_MISSIONPLANNER */
export const GCS_COMPONENT = 190

export const headerLength2 = (flags: number): number =>
  10 + (flags & IFLAG_SYSID32 ? 3 : 0) + (flags & IFLAG_TARGET32 ? 4 : 0)

const u32 = (b: Uint8Array, o: number): number => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0

export class MavFrame {
  readonly bytes: Uint8Array
  /** when it was received, ms since 1970 */
  readonly time: number
  readonly v2: boolean
  readonly incompatFlags: number
  readonly seq: number
  readonly sysid: number
  readonly compid: number
  readonly msgid: number
  readonly headerLength: number
  readonly payloadLength: number
  /** the 32-bit target in the header, when there is one */
  readonly headerTarget: number | undefined
  readonly def: MessageDef | undefined
  #data: Record<string, unknown> | undefined

  constructor(bytes: Uint8Array, time = Date.now()) {
    if (bytes.length < 2) throw new RangeError('Truncated MAVLink frame')
    this.bytes = bytes
    this.time = time
    this.payloadLength = bytes[1]!
    this.v2 = bytes[0] === STX2
    if (this.v2) {
      if (bytes.length < 10) throw new RangeError('Truncated MAVLink header')
      const flags = (this.incompatFlags = bytes[2]!)
      if (flags & ~IFLAGS_SUPPORTED) throw new RangeError('Unsupported MAVLink incompatible flags')
      this.headerLength = headerLength2(flags)
    } else if (bytes[0] === STX1) {
      this.incompatFlags = 0
      this.headerLength = 6
    } else throw new RangeError('Invalid MAVLink magic')
    const sig = this.incompatFlags & IFLAG_SIGNED ? SIGNATURE_LENGTH : 0
    if (bytes.length !== this.headerLength + this.payloadLength + 2 + sig) throw new RangeError('Invalid MAVLink frame length')
    if (this.v2) {
      this.seq = bytes[4]!
      const wide = (this.incompatFlags & IFLAG_SYSID32) !== 0
      this.sysid = wide ? u32(bytes, 5) : bytes[5]!
      let o = wide ? 9 : 6
      this.compid = bytes[o++]!
      this.msgid = bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16)
      o += 3
      this.headerTarget = this.incompatFlags & IFLAG_TARGET32 ? u32(bytes, o) : undefined
    } else {
      this.seq = bytes[2]!
      this.sysid = bytes[3]!
      this.compid = bytes[4]!
      this.msgid = bytes[5]!
      this.headerTarget = undefined
    }
    this.def = messageById(this.msgid)
  }

  get name(): string {
    return this.def?.name ?? `UNKNOWN_${this.msgid}`
  }
  get payload(): Uint8Array {
    return this.bytes.subarray(this.headerLength, this.headerLength + this.payloadLength)
  }
  get crc(): number {
    const o = this.headerLength + this.payloadLength
    return this.bytes[o]! | (this.bytes[o + 1]! << 8)
  }
  get signature(): { linkId: number; timestamp: bigint } | undefined {
    if (!(this.incompatFlags & IFLAG_SIGNED)) return undefined
    const o = this.bytes.length - SIGNATURE_LENGTH
    let timestamp = 0n
    for (let i = 5; i >= 0; i--) timestamp = (timestamp << 8n) | BigInt(this.bytes[o + 1 + i]!)
    return { linkId: this.bytes[o]!, timestamp }
  }
  /** The decoded payload; empty for a message we have no definition of. */
  get data(): Record<string, unknown> {
    return (this.#data ??= this.def ? decodePayload(this.def, this.payload) : {})
  }
  is<N extends MavMessageName>(name: N): this is MavFrame & { readonly data: MavMessages[N] } {
    return this.def?.name === name
  }
  as<N extends MavMessageName>(name: N): MavMessages[N] {
    if (!this.is(name)) throw new TypeError(`${this.name} is not ${name}`)
    return this.data as MavMessages[N]
  }
  /** One field's bytes as sent, zero-filled where the sender trimmed them. */
  raw(field: string): Uint8Array {
    const f = this.def?.fields.find((x) => x.name === field)
    if (!f) return new Uint8Array()
    const out = new Uint8Array(Math.max(1, f.array))
    out.set(this.payload.subarray(f.offset, f.offset + out.length))
    return out
  }
  /** A wide header target takes precedence over the payload's byte. */
  get targetSystem(): number | undefined {
    if (this.headerTarget !== undefined) return this.headerTarget
    const f = this.def?.targetSystem
    return f && (f.offset < this.payloadLength ? this.payload[f.offset]! : 0)
  }
  get targetComponent(): number | undefined {
    const f = this.def?.targetComponent
    return f && (f.offset < this.payloadLength ? this.payload[f.offset]! : 0)
  }
  isTargetedTo(system: number, component: number): boolean {
    const s = this.targetSystem
    const c = this.targetComponent
    return (!s || s === system) && (!c || c === component)
  }
  /** Whether the signature is the one `key` gives. False when unsigned. */
  verify(key: Uint8Array): boolean {
    if (!(this.incompatFlags & IFLAG_SIGNED)) return false
    const end = this.bytes.length - 6
    const want = sha256(key, this.bytes.subarray(0, end))
    for (let i = 0; i < 6; i++) if (this.bytes[end + i] !== want[i]) return false
    return true
  }
}

/** Why bytes were dropped, for Link Stats. */
export interface ParserStats {
  badCrc: number
  badLength: number
  unsupported: number
  skippedBytes: number
}

/**
 * Cuts frames out of a byte stream. A frame that fails its checks is dropped, as TP's MavlinkParse does.
 */
export class FrameParser {
  readonly stats: ParserStats = { badCrc: 0, badLength: 0, unsupported: 0, skippedBytes: 0 }
  #buf = new Uint8Array(1024)
  #len = 0

  /** bytes that were not part of a frame: a board's boot text, say */
  onSkipped: ((byte: number) => void) | undefined
  /** a whole frame of a message we don't know, which a mirror still passes on */
  onUnknown: ((bytes: Uint8Array) => void) | undefined

  reset(): void {
    this.#len = 0
  }

  push(chunk: Uint8Array, time = Date.now()): MavFrame[] {
    if (this.#len + chunk.length > this.#buf.length) {
      const bigger = new Uint8Array(Math.max(this.#buf.length * 2, this.#len + chunk.length))
      bigger.set(this.#buf.subarray(0, this.#len))
      this.#buf = bigger
    }
    this.#buf.set(chunk, this.#len)
    this.#len += chunk.length
    const b = this.#buf
    const out: MavFrame[] = []
    let o = 0
    for (;;) {
      while (o < this.#len && b[o] !== STX2 && b[o] !== STX1) {
        this.onSkipped?.(b[o]!)
        o++
        this.stats.skippedBytes++
      }
      const total = frameLength(b, o, this.#len)
      if (total === undefined || o + total > this.#len) break
      const bytes = b.slice(o, o + total)
      const bad = this.stats.badCrc
      const frame = checkFrame(bytes, time, this.stats)
      o += total
      if (frame) out.push(frame)
      else if (this.stats.badCrc > bad) {
        if (total > 5 && !messageById(msgidOf(bytes))) this.onUnknown?.(bytes)
        // TP MAVLinkInterface: the frame may have swallowed the start of the next, so look back over its last 20 bytes
        const at = bytes.indexOf(STX2, Math.max(1, total - 20))
        if (at > 0) o -= total - at
      }
    }
    b.copyWithin(0, o, this.#len)
    this.#len -= o
    return out
  }
}

const msgidOf = (b: Uint8Array): number => {
  if (b[0] === STX1) return b[5]!
  const o = b[2]! & IFLAG_SYSID32 ? 10 : 7
  return b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)
}

/** The whole length of the frame starting at `o`, or undefined while its header hasn't all arrived. */
export function frameLength(b: Uint8Array, o: number, end: number): number | undefined {
  if (end - o < 3) return undefined
  if (b[o] === STX1) return b[o + 1]! + 8
  const flags = b[o + 2]!
  return headerLength2(flags) + b[o + 1]! + 2 + (flags & IFLAG_SIGNED ? SIGNATURE_LENGTH : 0)
}

/** The frame if its flags and CRC are good. A message we have no definition of is kept: its CRC can't be checked. */
export function checkFrame(bytes: Uint8Array, time: number, stats?: ParserStats): MavFrame | undefined {
  if (bytes[0] === STX2 && bytes[2]! & ~IFLAGS_SUPPORTED) {
    if (stats) stats.unsupported++
    return undefined
  }
  const frame = new MavFrame(bytes, time)
  // MAVLink 1 has no trimming, so a known message has one length
  if (!frame.v2 && frame.def && frame.payloadLength !== frame.def.minLength) {
    if (stats) stats.badLength++
    return undefined
  }
  // TP looks the CRC extra up in its table, where an unknown message's is 0, so one never passes
  const crc = crcAccumulate(frame.def?.crcExtra ?? 0, crcCalculate(bytes, 1, frame.headerLength + frame.payloadLength))
  if (crc !== frame.crc) {
    if (stats) stats.badCrc++
    return undefined
  }
  return frame
}

const SIGNING_EPOCH = Date.UTC(2015, 0, 1)

/** Signing state for one link: the key, our link ID and the last timestamp used (10 us units since 2015). */
export class Signer {
  key: Uint8Array
  linkId: number
  #last = 0n
  constructor(key: Uint8Array, linkId = 0) {
    this.key = key
    this.linkId = linkId
  }
  nextTimestamp(now = Date.now()): bigint {
    let t = BigInt(now - SIGNING_EPOCH) * 100n
    if (t <= this.#last) t = this.#last + 1n
    this.#last = t
    return t
  }
  /**
   * The time of a message the other end signed with this key: ours go on from there when its clock is ahead, or it takes
   * them for old ones once that is a minute. https://mavlink.io/en/guide/message_signing.html, "Timestamp Handling"
   */
  heard(timestamp: bigint): void {
    if (timestamp > this.#last) this.#last = timestamp
  }
}

export interface EncodeOptions {
  sysid?: number
  compid?: number
  seq?: number
  /** the full destination; over 255 it also goes in the header */
  targetSystem?: number
  targetComponent?: number
  signer?: Signer | undefined
}

export function encodeV2<N extends MavMessageName>(name: N, values: Partial<MavMessages[N]>, opt: EncodeOptions = {}): Uint8Array {
  const def = messageByName(name)!
  const sysid = opt.sysid ?? 255
  const payload = encodePayload(def, values)
  if (opt.targetSystem !== undefined) {
    if (!def.targetSystem) throw new TypeError(`${name} has no target system field`)
    payload[def.targetSystem.offset] = Math.min(opt.targetSystem, 255)
    if (def.targetComponent) payload[def.targetComponent.offset] = opt.targetComponent ?? 0
  }
  let length = payload.length
  while (length > 1 && payload[length - 1] === 0) length--
  const target = opt.targetSystem ?? 0
  const flags = (opt.signer ? IFLAG_SIGNED : 0) | (sysid > 255 ? IFLAG_SYSID32 : 0) | (target > 255 ? IFLAG_TARGET32 : 0)
  const header = headerLength2(flags)
  const out = new Uint8Array(header + length + 2 + (opt.signer ? SIGNATURE_LENGTH : 0))
  const v = new DataView(out.buffer)
  out[0] = STX2
  out[1] = length
  out[2] = flags
  out[4] = opt.seq ?? 0
  let o = 5
  if (sysid > 255) {
    v.setUint32(o, sysid, true)
    o += 4
  } else out[o++] = sysid
  out[o++] = opt.compid ?? GCS_COMPONENT
  out[o++] = def.id & 0xff
  out[o++] = (def.id >> 8) & 0xff
  out[o++] = (def.id >> 16) & 0xff
  if (target > 255) v.setUint32(o, target, true)
  out.set(payload.subarray(0, length), header)
  const end = header + length
  v.setUint16(end, crcAccumulate(def.crcExtra, crcCalculate(out, 1, end)), true)
  if (opt.signer) {
    out[end + 2] = opt.signer.linkId
    let t = opt.signer.nextTimestamp()
    for (let i = 0; i < 6; i++, t >>= 8n) out[end + 3 + i] = Number(t & 0xffn)
    out.set(sha256(opt.signer.key, out.subarray(0, end + 9)).subarray(0, 6), end + 9)
  }
  return out
}

export function encodeV1<N extends MavMessageName>(name: N, values: Partial<MavMessages[N]>, opt: EncodeOptions = {}): Uint8Array {
  const def = messageByName(name)!
  const sysid = opt.sysid ?? 255
  if (sysid > 255) throw new RangeError('MAVLink 1 cannot represent 32-bit system IDs')
  const payload = encodePayload(def, values).subarray(0, def.minLength)
  const out = new Uint8Array(payload.length + 8)
  out.set([STX1, payload.length, opt.seq ?? 0, sysid, opt.compid ?? GCS_COMPONENT, def.id])
  out.set(payload, 6)
  const end = payload.length + 6
  new DataView(out.buffer).setUint16(end, crcAccumulate(def.crcExtra, crcCalculate(out, 1, end)), true)
  return out
}
