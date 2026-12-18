/** u-blox's UBX frames, and the setup of an M8P or F9P as a base station. TP ExtLibs/Utilities/ubx_m8p.cs. */
import { ecefToLla, type LatLngAlt } from './rtcm3.ts'

function checksum(b: Uint8Array): [number, number] {
  let x = 0, y = 0
  for (const v of b) {
    x = (x + v) & 0xff
    y = (y + x) & 0xff
  }
  return [x, y]
}
/** A whole UBX frame. TP generate. */
export function ubx(cls: number, id: number, payload: ArrayLike<number> = []): Uint8Array {
  const f = new Uint8Array(payload.length + 8)
  f.set([0xb5, 0x62, cls, id, payload.length & 0xff, payload.length >> 8])
  f.set(payload, 6)
  f.set(checksum(f.subarray(2, -2)), f.length - 2)
  return f
}
export interface UbxFrame { cls: number; id: number; payload: Uint8Array }
const MAX = 8192
export class UbxParser {
  #b = new Uint8Array(MAX + 8)
  #n = 0
  reset(): void {
    this.#n = 0
  }
  push(byte: number): UbxFrame | undefined {
    const b = this.#b
    if ((this.#n === 0 && byte !== 0xb5) || (this.#n === 1 && byte !== 0x62)) {
      this.#n = 0
      if (byte !== 0xb5) return undefined
    }
    b[this.#n++] = byte
    if (this.#n < 6) return undefined
    const len = b[4]! | (b[5]! << 8)
    if (len > MAX) this.#n = 0
    if (this.#n === 0 || this.#n < len + 8) return undefined
    this.#n = 0
    const [x, y] = checksum(b.subarray(2, len + 6))
    return x === b[len + 6] && y === b[len + 7] ? { cls: b[2]!, id: b[3]!, payload: b.slice(6, len + 6) } : undefined
  }
}

const view = (p: Uint8Array) => new DataView(p.buffer, p.byteOffset, p.byteLength)

/** NAV-SVIN: how the survey goes. */
export interface SurveyIn { valid: boolean; active: boolean; /** s */ duration: number; observations: number; /** m */ accuracy: number; position: LatLngAlt }
export function readSurveyIn(p: Uint8Array): SurveyIn | undefined {
  if (p.length < 40) return undefined
  const v = view(p)
  const axis = (i: number) => v.getInt32(12 + i * 4, true) / 100 + v.getInt8(24 + i) * 1e-4
  return {
    duration: v.getUint32(8, true), accuracy: v.getUint32(28, true) / 10000, observations: v.getUint32(32, true), valid: v.getUint8(36) === 1, active: v.getUint8(37) === 1,
    position: ecefToLla([axis(0), axis(1), axis(2)]),
  }
}
/** NAV-PVT: where it is now, once it has a good 3D fix. */
export function readPvt(p: Uint8Array): LatLngAlt | undefined {
  if (p.length < 84) return undefined
  const v = view(p)
  return v.getUint8(20) >= 3 && v.getUint8(21) & 1 ? { lng: v.getInt32(24, true) / 1e7, lat: v.getInt32(28, true) / 1e7, alt: v.getInt32(32, true) / 1000 } : undefined
}

/** CFG-TMODE3's modes. TP ubx_cfg_tmode3.modeflags. */
export const timeModes: Readonly<Record<number, string>> = { 0: 'Disabled', 1: 'SurveyIn', 2: 'FixedECEF', 256: 'LLA', 258: 'FixedLLA' }
export interface TimeMode { flags: number; position?: LatLngAlt }
export function readTimeMode(p: Uint8Array): TimeMode | undefined {
  if (p.length < 40) return undefined
  const v = view(p)
  const flags = v.getUint16(2, true)
  const n = (i: number) => v.getInt32(4 + i * 4, true), hp = (i: number) => v.getInt8(16 + i)
  if (flags === 2) return { flags, position: ecefToLla([n(0) / 100 + hp(0) * 1e-4, n(1) / 100 + hp(1) * 1e-4, n(2) / 100 + hp(2) * 1e-4]) }
  if (flags === 258) return { flags, position: { lat: n(0) / 1e7 + hp(0) / 1e9, lng: n(1) / 1e7 + hp(1) / 1e9, alt: n(2) / 100 + hp(2) * 1e-4 } }
  return { flags }
}

function timeMode(set: (v: DataView) => void): Uint8Array {
  const p = new Uint8Array(40)
  set(view(p))
  return ubx(0x06, 0x71, p)
}
export const timeModeOff = (): Uint8Array => timeMode(() => {})
export const surveyInMode = (seconds: number, accuracy: number): Uint8Array => timeMode((v) => {
  v.setUint16(2, 1, true)
  v.setUint32(24, Math.trunc(seconds), true)
  v.setUint32(28, Math.round(accuracy * 10000), true)
})
/** A known position, with 0.1 mm kept in the high-precision parts. */
export const fixedMode = ({ lat, lng, alt }: LatLngAlt, accuracy = 0.001): Uint8Array => timeMode((v) => {
  v.setUint16(2, 256 + 2, true)
  ;[lat * 1e7, lng * 1e7, alt * 100].forEach((n, i) => {
    const hundredths = Math.round(n * 100)
    v.setInt32(4 + i * 4, Math.trunc(hundredths / 100), true)
    v.setInt8(16 + i, hundredths % 100)
  })
  v.setUint32(20, Math.round(accuracy * 10000), true) // in 0.1 mm
  v.setUint32(24, 60, true)
  v.setUint32(28, 2000, true)
})
/** CFG-MSG: one message on every port, every so many epochs; 0 stops it. TP turnon_off. */
export const messageEvery = (cls: number, id: number, every: number): Uint8Array => ubx(0x06, 0x01, [cls, id, 0, every, 0, every, 0, 0])
export const poll = (cls: number, id: number): Uint8Array => ubx(cls, id)

/** One thing to do with the port, in turn: change its speed, send, then wait. */
export interface Step { baud?: number; data?: Uint8Array; wait: number }
export const UBLOX_BAUD = 460800

/** TP SetupM8P. `shorter` is its m8p_130plus: MSM4 messages instead of MSM7. */
export function ubloxSetup(baud: number, shorter: boolean): Step[] {
  const steps: Step[] = []
  // the receiver may be at any speed: at each it is told, on its UART1, to go to 460800. "UU" is for its autobaud.
  for (const b of new Set([baud, 9600, 38400, 57600, 115200, 230400, UBLOX_BAUD])) steps.push(
    { baud: b, wait: 50 }, { data: Uint8Array.of(0x55, 0x55), wait: 0 },
    { data: ubx(0x06, 0x00, [1, 0, 0, 0, 0xd0, 0x08, 0, 0, 0x00, 0x08, 0x07, 0x00, 0x23, 0, 0x23, 0, 0, 0, 0, 0]), wait: 100 },
  )
  steps.push(
    { data: ubx(0x06, 0x00, [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x23, 0, 0x23, 0, 0, 0, 0, 0]), wait: 300 }, { baud: UBLOX_BAUD, wait: 0 },
    // once a second
    { data: ubx(0x06, 0x08, [0xe8, 0x03, 1, 0, 1, 0]), wait: 200 },
    // stationary
    { data: ubx(0x06, 0x24, [0xff, 0xff, 2, 3, 0, 0, 0, 0, 0x10, 0x27, 0, 0, 0x0f, 0, 0xfa, 0, 0xfa, 0, 0x64, 0, 0x2c, 1, 0, 0, 0, 0x23, 0x10, 0x27, 0, 0, 0, 0, 0, 0, 0, 0]), wait: 200 },
  )
  const send = (data: Uint8Array) => void steps.push({ data, wait: 10 })
  for (let id = 0; id <= 0xf; id++) if (id !== 0xb && id !== 0xc && id !== 0xe) send(messageEvery(0xf0, id, 0)) // NMEA
  send(poll(0x0a, 0x04)) // MON-VER
  send(messageEvery(0x01, 0x3b, 1)) // NAV-SVIN
  send(messageEvery(0x01, 0x07, 1)) // NAV-PVT
  send(messageEvery(0xf5, 0x05, 5)) // 1005
  const [seven, four] = shorter ? [0, 1] : [1, 0]
  for (const [msm4, msm7] of [[0x4a, 0x4d], [0x54, 0x57], [0x5e, 0x61], [0x7c, 0x7f]] as const) {
    send(messageEvery(0xf5, msm4, four))
    send(messageEvery(0xf5, msm7, seven))
  }
  send(messageEvery(0xf5, 0xfe, 0)) // 4072
  send(messageEvery(0xf5, 0xe6, 5)) // 1230
  send(messageEvery(0x01, 0x12, 1)) // NAV-VELNED
  send(messageEvery(0x02, 0x15, 1)) // RXM-RAWX, for the .gpsbase file
  send(messageEvery(0x02, 0x10, 1)) // RXM-RAW
  send(messageEvery(0x02, 0x13, 2)) // RXM-SFRBX
  send(messageEvery(0x02, 0x11, 2)) // RXM-SFRB
  send(messageEvery(0x0a, 0x09, 2)) // MON-HW
  steps.push({ wait: 100 })
  return steps
}
/** Ends a survey or a fixed position, keeps that, and starts the GNSS part again. TP SetupBasePos with `disable`. */
export const ubloxForget = (): Step[] => [
  { wait: 200 }, { data: timeModeOff(), wait: 0 }, { data: ubx(0x06, 0x09, [0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 1]), wait: 1000 },
  { data: ubx(0x06, 0x04, [0x14, 0xff, 2, 0]), wait: 3000 },
]
/** Where the base is: known, or to be surveyed for at least so long and until so near. TP SetupBasePos, 60 s and 2 m where there is nothing. */
export const ubloxPosition = (at: LatLngAlt | undefined, seconds: number, accuracy: number): Step[] =>
  [{ wait: 200 }, { data: at ? fixedMode(at) : surveyInMode(seconds || 60, accuracy || 2), wait: 10 }]
