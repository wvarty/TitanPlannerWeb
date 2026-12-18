/** Takes a base station's stream apart and says what goes to the vehicles. TP ConfigSerialInjectGPS.cs mainloop, sbp.cs, nmea.cs. */
import { messageType, Rtcm3Parser } from './rtcm3.ts'
import { UbxParser, type UbxFrame } from './ubx.ts'

/** Swift Navigation's binary protocol. */
class SbpParser {
  #b: number[] = []
  reset(): void {
    this.#b = []
  }
  push(byte: number): { type: number; data: Uint8Array } | undefined {
    const b = this.#b
    if (b.length === 0 && byte !== 0x55) return undefined
    b.push(byte)
    if (b.length < 6 || b.length < b[5]! + 8) return undefined
    this.#b = []
    let crc = 0
    for (const v of b.slice(1, -2)) {
      crc ^= v << 8
      for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
    return crc === (b.at(-2)! | (b.at(-1)! << 8)) ? { type: b[1]! | (b[2]! << 8), data: Uint8Array.from(b) } : undefined
  }
}
class NmeaParser {
  #line = ''
  reset(): void {
    this.#line = ''
  }
  push(byte: number): boolean {
    if (byte === 0x24) this.#line = ''
    else if (!this.#line) return false
    this.#line += String.fromCharCode(byte)
    if (byte !== 10) {
      if (this.#line.length > 1000) this.#line = ''
      return false
    }
    const m = /^\$(G[^*]*)\*([0-9A-F]{2})\s*$/i.exec(this.#line)
    this.#line = ''
    if (!m) return false
    let sum = 0
    for (const c of m[1]!) sum ^= c.charCodeAt(0)
    return sum === parseInt(m[2]!, 16)
  }
}
/** uavcan.equipment.gnss.RTCMStream */
const RTCM_STREAM = 1062
/** Messages in the text of a CAN adapter (SLCAN): "T" + 8 hex digits of id + length + data. RTCM has a CRC of its own, so the transfer's isn't checked. */
class SlcanParser {
  #text = ''
  readonly #transfers = new Map<number, { toggle: number; data: number[] }>()
  /** Something for any CAN frame; its `type` and `data` once a broadcast is whole. */
  push(byte: number): { type?: number; data?: number[] } | undefined {
    const c = String.fromCharCode(byte)
    if (/[0-9a-fA-FtTn]/.test(c)) {
      if (this.#text.length < 64) this.#text += c
      return undefined
    }
    const text = this.#text
    this.#text = ''
    if (c !== '\r' && c !== '\n') return undefined
    const m = /^T([0-9a-f]{8})([0-8])([0-9a-f]*)$/i.exec(text)
    if (!m) return /^[tn]/.test(text) ? {} : undefined
    const id = parseInt(m[1]!, 16), size = Number(m[2])
    const bytes = Array.from({ length: size }, (_, i) => parseInt(m[3]!.slice(i * 2, i * 2 + 2), 16))
    // a service, not a broadcast; or nothing in it
    if (id & 0x80 || size === 0 || bytes.some(Number.isNaN)) return {}
    const tail = bytes.pop()!
    const key = id & 0x1fffffff, type = (id >> 8) & 0xffff
    const start = (tail & 0x80) !== 0, end = (tail & 0x40) !== 0, toggle = (tail >> 5) & 1
    if (start && end) return { type, data: bytes }
    if (start) {
      this.#transfers.set(key, { toggle: 0, data: bytes.slice(2) }) // after its CRC
      return {}
    }
    const t = this.#transfers.get(key)
    if (!t || toggle === t.toggle) return {}
    t.toggle = toggle
    t.data.push(...bytes)
    if (!end) return {}
    this.#transfers.delete(key)
    return { type, data: t.data }
  }
}

export type Correction =
  /** to the vehicles as it came, while nobody knows what it is */
  | { kind: 'raw'; data: Uint8Array }
  | { kind: 'rtcm' | 'sbp'; name: string; type: number; data: Uint8Array }
  | { kind: 'ubx'; name: string; frame: UbxFrame }
  | { kind: 'other'; name: string }
/** The most that goes in one GPS_RTCM_DATA. */
export const FRAGMENT = 180

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0')
export class CorrectionStream {
  readonly #rtcm = new Rtcm3Parser()
  readonly #canRtcm = new Rtcm3Parser()
  readonly #sbp = new SbpParser()
  readonly #ubx = new UbxParser()
  readonly #nmea = new NmeaParser()
  readonly #can = new SlcanParser()
  #known = false
  #isCan = false

  read(chunk: Uint8Array): Correction[] {
    const out: Correction[] = []
    for (let i = 0; i < chunk.length; i += FRAGMENT) {
      const part = chunk.subarray(i, i + FRAGMENT)
      if (!this.#known) out.push({ kind: 'raw', data: part.slice() })
      for (const b of part) this.#byte(b, out)
    }
    return out
  }

  #byte(b: number, out: Correction[]): void {
    const { rtcm, sbp, ubx, nmea } = { rtcm: this.#rtcm, sbp: this.#sbp, ubx: this.#ubx, nmea: this.#nmea }
    // whichever finds a whole message has the others start again behind it
    if (!this.#isCan) for (const data of rtcm.push(b)) {
      for (const p of [sbp, ubx, nmea]) p.reset()
      this.#found(data, out)
    }
    const s = sbp.push(b)
    if (s) {
      for (const p of [rtcm, ubx, nmea]) p.reset()
      this.#known = true
      out.push({ kind: 'sbp', name: `SBP ${hex4(s.type)}`, ...s })
    }
    const frame = ubx.push(b)
    if (frame) {
      for (const p of [rtcm, sbp, nmea]) p.reset()
      out.push({ kind: 'ubx', name: `UBX ${hex4((frame.cls << 8) | frame.id)}`, frame })
    }
    if (nmea.push(b)) {
      for (const p of [rtcm, sbp, ubx]) p.reset()
      out.push({ kind: 'other', name: 'NMEA' })
    }
    const can = this.#can.push(b)
    if (!can) return
    for (const p of [sbp, ubx, nmea]) p.reset()
    out.push({ kind: 'other', name: 'CAN' })
    if (can.type === undefined) return
    out.push({ kind: 'other', name: `CAN ${can.type}` })
    if (can.type !== RTCM_STREAM) return
    // its first byte is the protocol's number
    for (const v of can.data!.slice(1)) for (const data of this.#canRtcm.push(v)) {
      this.#isCan = true
      this.#found(data, out)
    }
  }
  #found(data: Uint8Array, out: Correction[]): void {
    this.#known = true
    const type = messageType(data)
    out.push({ kind: 'rtcm', name: `RTCM ${type}`, type, data })
  }
}

export interface RtcmFragment { flags: number; len: number; data: Uint8Array }
/**
 * A message as GPS_RTCM_DATA packets: flags are "there is more than one" (1), which one (2 bits) and the message's number
 * (5 bits). A last one that is full is followed by an empty one, unless it is the fourth. Undefined when it doesn't fit in
 * four. TP MAVLinkInterface.cs InjectGpsData.
 */
export function rtcmFragments(message: Uint8Array, sequence: number): RtcmFragment[] | undefined {
  if (message.length > FRAGMENT * 4) return undefined
  const count = Math.min(4, Math.trunc(message.length / FRAGMENT) + 1)
  return Array.from({ length: count }, (_, i) => {
    const part = message.subarray(i * FRAGMENT, (i + 1) * FRAGMENT)
    const data = new Uint8Array(FRAGMENT)
    data.set(part)
    return { flags: (count > 1 ? 1 : 0) | (i << 1) | ((sequence & 0x1f) << 3), len: part.length, data }
  })
}
