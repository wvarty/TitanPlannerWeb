/** Mode S extended squitters (DF 17): position, velocity and identity. TP ExtLibs/Utilities/adsb.cs ReadMessage; DO-260B. */
import { icao, type PlaneUpdate } from './plane.ts'

/** The parity of a message with its own parity bits: 0 when it arrived whole. */
export function crc24(data: Uint8Array): number {
  let crc = 0
  for (const b of data) {
    crc ^= b << 16
    for (let i = 0; i < 8; i++) crc = crc & 0x800000 ? ((crc << 1) ^ 0xfff409) & 0xffffff : crc << 1
  }
  return crc
}

/** Longitude zones at a latitude */
function zones(lat: number): number {
  const a = Math.abs(lat)
  if (a >= 87) return a > 87 ? 1 : 2
  if (a === 0) return 59
  return Math.floor((2 * Math.PI) / Math.acos(1 - (1 - Math.cos(Math.PI / 30)) / Math.cos((a * Math.PI) / 180) ** 2))
}
const mod = (a: number, b: number): number => ((a % b) + b) % b

export interface Cpr { lat: number; lng: number; time: number }
/** A position from an even and an odd frame, as of the newer one; none when they are from different zones. */
export function globalPosition(even: Cpr, odd: Cpr): { lat: number; lng: number } | undefined {
  const [le, lo, ne, no] = [even.lat, odd.lat, even.lng, odd.lng].map((v) => v / 131072) as [number, number, number, number]
  const j = Math.floor(59 * le - 60 * lo + 0.5)
  const south = (lat: number) => (lat >= 270 ? lat - 360 : lat)
  const latEven = south(6 * (mod(j, 60) + le)), latOdd = south((360 / 59) * (mod(j, 59) + lo))
  const nl = zones(latEven)
  if (nl !== zones(latOdd) || Math.abs(latEven) > 90 || Math.abs(latOdd) > 90) return undefined
  const isOdd = odd.time > even.time
  const n = Math.max(nl - (isOdd ? 1 : 0), 1)
  const m = Math.floor(ne * (nl - 1) - no * nl + 0.5)
  const lng = (360 / n) * (mod(m, n) + (isOdd ? no : ne))
  return { lat: isOdd ? latOdd : latEven, lng: lng > 180 ? lng - 360 : lng }
}

/** Feet, from the 12 bits of an airborne position */
export function altitude12(code: number): number | undefined {
  if (code === 0) return undefined
  if (code & 0x10) return (((code & 0xfe0) >> 1) | (code & 15)) * 25 - 1000
  // Above 50,175 ft: hundreds of feet in Gillham's Gray code, its pulses C1 A1 C2 A2 C4 A4 B1 D1 B2 D2 B4 D4
  const bit = (n: number, mask: number) => (code & (1 << n) ? mask : 0)
  let hundreds = bit(11, 7) ^ bit(9, 3) ^ bit(7, 1)
  if ((hundreds & 5) === 5) hundreds ^= 2
  if (hundreds === 0 || hundreds > 5) return undefined
  const five = bit(2, 0xff) ^ bit(0, 0x7f) ^ bit(10, 0x3f) ^ bit(8, 0x1f) ^ bit(6, 0x0f) ^ bit(5, 7) ^ bit(3, 3) ^ bit(1, 1)
  return (five * 5 + (five & 1 ? 6 - hundreds : hundreds) - 13) * 100
}

const letters = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ##### ###############0123456789######'
const FEET = 0.3048, KNOTS = 0.51444

/** Reads a receiver's squitters; a position takes two of them, so it keeps each aircraft's last pair. */
export class ModeS {
  readonly #frames = new Map<string, { even?: Cpr; odd?: Cpr }>()

  read(data: Uint8Array, now: number): PlaneUpdate | undefined {
    if (data.length !== 14 || data[0]! >> 3 !== 17 || crc24(data) !== 0) return undefined
    const id = icao((data[1]! << 16) | (data[2]! << 8) | data[3]!)
    const me = data.subarray(4, 11)
    const tc = me[0]! >> 3
    if (tc >= 1 && tc <= 4) {
      const bits = [me.subarray(1, 4), me.subarray(4, 7)].flatMap(([a, b, c]) => [a! >> 2, ((a! & 3) << 4) | (b! >> 4), ((b! & 15) << 2) | (c! >> 6), c! & 63])
      return { id, callsign: bits.map((b) => letters[b]).join('').replaceAll('#', '').trim(), category: `${'DCBA'[tc - 1]}${me[0]! & 7}` }
    }
    if (tc === 19) return this.#velocity(id, me)
    if (!((tc >= 9 && tc <= 18) || (tc >= 20 && tc <= 22))) return undefined

    const frame: Cpr = { lat: ((me[2]! & 3) << 15) | (me[3]! << 7) | (me[4]! >> 1), lng: ((me[4]! & 1) << 16) | (me[5]! << 8) | me[6]!, time: now }
    const kept = this.#frames.get(id) ?? {}
    kept[me[2]! & 4 ? 'odd' : 'even'] = frame
    this.#frames.set(id, kept)
    if (this.#frames.size > 2000) this.#forget(now)
    const { even, odd } = kept
    if (!even || !odd || Math.abs(even.time - odd.time) > 30_000) return undefined
    const at = globalPosition(even, odd)
    const feet = altitude12((me[1]! << 4) | (me[2]! >> 4))
    // types 20 to 22 give the height in meters, above the ellipsoid
    return at && { id, ...at, ...(tc >= 20 ? { alt: (me[1]! << 4) | (me[2]! >> 4) } : feet === undefined ? {} : { alt: feet * FEET }), onGround: false, positionTime: now }
  }

  #velocity(id: string, me: Uint8Array): PlaneUpdate | undefined {
    const subtype = me[0]! & 7
    const rate = ((me[4]! & 7) << 6) | (me[5]! >> 2)
    const vertical = rate ? { verticalSpeed: (rate - 1) * 64 * (me[4]! & 8 ? -1 : 1) * (FEET / 60) } : {}
    const first = ((me[1]! & 3) << 8) | me[2]!, second = ((me[3]! & 127) << 3) | (me[4]! >> 5)
    if (subtype === 3 || subtype === 4) return { id, ...vertical, ...(me[1]! & 4 ? { heading: (first * 360) / 1024, trackKnown: true } : {}) }
    // 0 says it isn't known, so 1 is a speed of 0; subtype 2 is for supersonic ones
    if ((subtype !== 1 && subtype !== 2) || !first || !second) return Object.keys(vertical).length ? { id, ...vertical } : undefined
    const scale = subtype === 2 ? 4 : 1
    const east = (first - 1) * scale * (me[1]! & 4 ? -1 : 1), north = (second - 1) * scale * (me[3]! & 128 ? -1 : 1)
    return { id, ...vertical, heading: ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, trackKnown: true, speed: Math.hypot(east, north) * KNOTS }
  }

  #forget(now: number): void {
    for (const [id, f] of this.#frames) if (now - Math.max(f.even?.time ?? 0, f.odd?.time ?? 0) > 30_000) this.#frames.delete(id)
  }
}
