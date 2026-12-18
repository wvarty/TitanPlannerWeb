/** RTCM 10403 frames and the parts of them the page shows. TP ExtLibs/Utilities/rtcm3.cs. */

const PREAMBLE = 0xd3
/** CRC-24Q: x^24+x^23+x^18+x^17+x^14+x^11+x^10+x^7+x^6+x^5+x^4+x^3+x+1 */
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let crc = i << 16
  for (let k = 0; k < 8; k++) crc = crc & 0x800000 ? ((crc << 1) ^ 0x1864cfb) & 0xffffff : crc << 1
  return crc
})
export function crc24q(data: Uint8Array): number {
  let crc = 0
  for (const b of data) crc = ((crc << 8) & 0xffffff) ^ table[(crc >> 16) ^ b]!
  return crc
}

/** Finds the frames in a stream. Where one fails its CRC the bytes after its first are looked at again, so that a chance 0xD3 doesn't swallow the frames behind it. */
export class Rtcm3Parser {
  #buffer = new Uint8Array(2048)
  #n = 0

  reset(): void {
    this.#n = 0
  }
  /** The whole frames this byte completes, preamble and CRC included: one, or after a false start more. */
  push(byte: number): Uint8Array[] {
    if (this.#n === 0 && byte !== PREAMBLE) return []
    this.#buffer[this.#n++] = byte
    const out: Uint8Array[] = []
    for (;;) {
      const b = this.#buffer
      if (this.#n < 3) return out
      const size = (((b[1]! & 3) << 8) | b[2]!) + 6
      if (this.#n < size) return out
      const good = crc24q(b.subarray(0, size)) === 0
      if (good) out.push(b.slice(0, size))
      const next = b.subarray(0, this.#n).indexOf(PREAMBLE, good ? size : 1)
      if (next < 0) {
        this.#n = 0
        return out
      }
      b.copyWithin(0, next, this.#n)
      this.#n -= next
    }
  }
}

/** Unsigned, up to 32 bits. */
export function bits(b: Uint8Array, at: number, len: number): number {
  let v = 0
  for (let i = at; i < at + len; i++) v = v * 2 + ((b[i >> 3]! >> (7 - (i & 7))) & 1)
  return v
}
const signed = (b: Uint8Array, at: number, len: number): number => {
  const v = bits(b, at, len)
  return v >= 2 ** (len - 1) ? v - 2 ** len : v
}
export const messageType = (frame: Uint8Array): number => (frame.length >= 8 ? bits(frame, 24, 12) : 0)

export interface LatLngAlt { lat: number; lng: number; alt: number }
const RE = 6378137, FE = 1 / 298.257223563, E2 = FE * (2 - FE)
const DEG = Math.PI / 180

/** Meters from the Earth's middle to degrees and meters over the WGS84 ellipsoid. */
export function ecefToLla([x, y, z0]: readonly [number, number, number]): LatLngAlt {
  const r2 = x * x + y * y
  let z = z0, zk = 0, v = RE
  while (Math.abs(z - zk) >= 1e-4) {
    zk = z
    const s = z / Math.sqrt(r2 + z * z)
    v = RE / Math.sqrt(1 - E2 * s * s)
    z = z0 + v * E2 * s
  }
  return {
    lat: (r2 > 1e-12 ? Math.atan(z / Math.sqrt(r2)) : z0 > 0 ? Math.PI / 2 : -Math.PI / 2) / DEG,
    lng: (r2 > 1e-12 ? Math.atan2(y, x) : 0) / DEG, alt: Math.sqrt(r2 + z * z) - v,
  }
}
export function llaToEcef({ lat, lng, alt }: LatLngAlt): [number, number, number] {
  const s = Math.sin(lat * DEG), c = Math.cos(lat * DEG), v = RE / Math.sqrt(1 - E2 * s * s)
  return [(v + alt) * c * Math.cos(lng * DEG), (v + alt) * c * Math.sin(lng * DEG), (v * (1 - E2) + alt) * s]
}

/** Where the base's antenna is, from a 1005 or 1006. */
export function stationPosition(frame: Uint8Array): LatLngAlt | undefined {
  const type = messageType(frame)
  if ((type !== 1005 && type !== 1006) || frame.length < 25) return undefined
  const at = (i: number) => signed(frame, i, 38) * 1e-4
  const r: [number, number, number] = [at(58), at(98), at(138)]
  return r.every((v) => v === 0) ? undefined : ecefToLla(r)
}

export type System = 'G' | 'R' | 'E' | 'B' | 'Q'
export interface Satellite { prn: number; /** dB-Hz; 0 when the message doesn't have it */ snr: number }
export interface Observations {
  system: System
  epoch: number
  satellites: Satellite[]
}
const msmSystems: Readonly<Record<number, System>> = { 107: 'G', 108: 'R', 109: 'E', 111: 'Q', 112: 'B' }
/** Bits in a legacy observation's header and in each satellite, and where its L1 signal strength is. */
const legacy: Readonly<Record<number, { system: System; time: number; size: number; snr: number }>> = {
  1002: { system: 'G', time: 30, size: 74, snr: 66 }, 1004: { system: 'G', time: 30, size: 125, snr: 66 },
  1010: { system: 'R', time: 27, size: 79, snr: 71 }, 1012: { system: 'R', time: 27, size: 130, snr: 71 },
}
/** For each MSM: bits of a satellite's data, of a signal's before its strength, and of the strength. RTCM 10403.3, tables 3.5-79 to 3.5-98. */
const msm = [[10, 15, 0], [10, 27, 0], [10, 42, 0], [18, 42, 6], [36, 42, 6], [18, 55, 10], [36, 55, 10]] as const
/** L1, G1, E1 and B1 are the first signals of each system's mask, and L1C and B1C its last. */
const isL1 = (signal: number) => signal <= 6 || signal >= 30

/** The satellites in an observation message. TP type1002 to type1127; undefined for any other message. */
export function observations(frame: Uint8Array): Observations | undefined {
  const type = messageType(frame)
  const end = (frame.length - 3) * 8
  const old = legacy[type]
  if (old) {
    const count = bits(frame, 24 + 24 + old.time + 1, 5)
    const satellites: Satellite[] = []
    let i = 24 + 24 + old.time + 10
    for (let k = 0; k < count && i + old.size <= end; k++, i += old.size) {
      // a phase range that is all ones and zeroes there is none for
      const phase = signed(frame, i + (old.system === 'G' ? 31 : 37), 20)
      if (phase !== -524288) satellites.push({ prn: bits(frame, i, 6), snr: Math.trunc(bits(frame, i + old.snr, 8) * 0.25) })
    }
    return { system: old.system, epoch: bits(frame, 48, old.time), satellites: satellites.sort((a, b) => a.prn - b.prn) }
  }
  const system = msmSystems[Math.trunc(type / 10)]
  const layout = msm[(type % 10) - 1]
  if (!system || !layout || end < 24 + 169) return undefined
  const epoch = bits(frame, 48, 30)
  const set = (at: number, n: number) => Array.from({ length: n }, (_, k) => k + 1).filter((k) => bits(frame, at + k - 1, 1))
  const sats = set(24 + 73, 64), signals = set(24 + 137, 32)
  const cells = sats.length * signals.length
  if (cells > 64 || 24 + 169 + cells > end) return undefined
  const mask = Array.from({ length: cells }, (_, k) => bits(frame, 24 + 169 + k, 1) === 1)
  const used = mask.filter(Boolean).length
  const [perSat, before, size] = layout
  const at = 24 + 169 + cells + sats.length * perSat + used * before
  if (at + used * size > end) return undefined
  let cell = 0
  const satellites = sats.map((prn, s) => {
    let l1 = 0, other = 0
    signals.forEach((signal, k) => {
      if (!mask[s * signals.length + k]) return
      const snr = size ? Math.trunc(bits(frame, at + cell * size, size) * (size === 10 ? 0.0625 : 1)) : 0
      cell++
      if (isL1(signal)) l1 = Math.max(l1, snr)
      else other = Math.max(other, snr)
    })
    return { prn, snr: l1 || other }
  })
  return { system, epoch, satellites }
}

/** What a message tells of. TP ConfigSerialInjectGPS.Layout.cs KindOf. */
export type Part = 'Base' | 'GPS' | 'GLONASS' | 'Galileo' | 'BeiDou' | 'QZSS'
export function partOf(type: number): Part | undefined {
  // 4072: a moving u-blox base
  if (type === 1005 || type === 1006 || type === 4072) return 'Base'
  if ((type >= 1001 && type <= 1004) || (type >= 1071 && type <= 1077)) return 'GPS'
  if ((type >= 1009 && type <= 1012) || (type >= 1081 && type <= 1087)) return 'GLONASS'
  if (type >= 1091 && type <= 1097) return 'Galileo'
  if (type >= 1111 && type <= 1117) return 'QZSS'
  if (type >= 1121 && type <= 1127) return 'BeiDou'
  return undefined
}
