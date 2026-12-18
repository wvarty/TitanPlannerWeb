/**
 * What an ArduPilot image says of itself, and what a bootloader checks before it starts it: a CRC of each side of it, the
 * board and, on boards set up for it, a signature. ArduPilot libraries/AP_CheckFirmware/AP_CheckFirmware.{h,cpp}.
 */
import { crc32Small } from './crc.ts'
import { find, view } from './bytes.ts'

const SIGNED = [0x41, 0xa3, 0xe5, 0xf2, 0x65, 0x69, 0x92, 0x07]
const UNSIGNED = [0x40, 0xa2, 0xe4, 0xf1, 0x64, 0x68, 0x91, 0x06]
/** the two CRCs, the size and the git hash; in a signed one the signature's size, version and the signature too */
const LENGTH = { signed: 92, unsigned: 16 }

export interface Descriptor {
  kind: 'signed' | 'unsigned'
  /** where it starts, after its 8 bytes of mark: the CRCs and the signature leave out what is from here */
  at: number
  /** up to here */
  end: number
}
export function findDescriptor(image: Uint8Array): Descriptor | undefined {
  for (const [kind, mark] of [['signed', SIGNED], ['unsigned', UNSIGNED]] as const) {
    const i = find(image, mark)
    if (i >= 0 && i + 8 + LENGTH[kind] <= image.length) return { kind, at: i + 8, end: i + 8 + LENGTH[kind] }
  }
  return undefined
}
export const imageCrcs = (image: Uint8Array, d: Descriptor): [number, number] => [crc32Small(image.subarray(0, d.at)), crc32Small(image.subarray(d.end))]

/** The size and both CRCs are right: a bootloader that checks them starts it. */
export function isIntact(image: Uint8Array, d: Descriptor): boolean {
  const v = view(image)
  const [before, after] = imageCrcs(image, d)
  return v.getUint32(d.at, true) === before && v.getUint32(d.at + 4, true) === after && v.getUint32(d.at + 8, true) === image.length
}
/** Puts the CRCs right after a change to the image, in place. Without it a bootloader refuses to start the firmware and waits for another. */
export function updateCrcs(image: Uint8Array, d: Descriptor): void {
  const v = view(image)
  const [before, after] = imageCrcs(image, d)
  v.setUint32(d.at, before, true)
  v.setUint32(d.at + 4, after, true)
}
