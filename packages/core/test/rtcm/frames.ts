/** RTCM 3 messages for tests. */
import { crc24q } from '../../src/rtcm/rtcm3.ts'

/** The example in RTCM 10403: station 2003 at 1114104.5999, -4850729.7108, 3975521.4643 */
export const rtcm1005 = Uint8Array.from('D300133ED7D30202980EDEEF34B4BD62AC0941986F33360B98'.match(/../g)!.map((h) => parseInt(h, 16)))
export function frame(payload: readonly number[]): Uint8Array {
  const head = [0xd3, payload.length >> 8, payload.length & 255, ...payload]
  const crc = crc24q(Uint8Array.from(head))
  return Uint8Array.from([...head, crc >> 16, (crc >> 8) & 255, crc & 255])
}
/** One L1 signal (1C) of each satellite. Fields by tables 3.5-78, 3.5-81 and 3.5-91 of RTCM 10403.3. */
export function Msm7(type: number, epoch: number, satellites: readonly (readonly [prn: number, snr: number])[]): Uint8Array {
  let b = ''
  const put = (value: number, size: number) => void (b += (value >>> 0).toString(2).padStart(size, '0').slice(-size))
  put(type, 12); put(0, 12); put(epoch, 30); put(0, 19)
  for (let i = 1; i <= 64; i++) put(satellites.some(([p]) => p === i) ? 1 : 0, 1)
  for (let i = 1; i <= 32; i++) put(i === 2 ? 1 : 0, 1)
  for (const _ of satellites) put(1, 1)
  for (const size of [8, 4, 10, 14]) for (const _ of satellites) put(0, size)
  for (const size of [20, 24, 10, 1]) for (const _ of satellites) put(0, size)
  for (const [, snr] of satellites) put(Math.round(snr * 16), 10)
  for (const _ of satellites) put(0, 15)
  b = b.padEnd(Math.ceil(b.length / 8) * 8, '0')
  return frame(b.match(/.{8}/g)!.map((x) => parseInt(x, 2)))
}
