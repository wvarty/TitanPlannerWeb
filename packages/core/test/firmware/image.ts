import { zlibSync } from 'fflate'
import { toBase64, ascii, concat, u32 } from '../../src/firmware/bytes.ts'
import { updateCrcs, findDescriptor } from '../../src/firmware/descriptor.ts'

export const noise = (n: number, seed = 1): Uint8Array => {
  let x = seed
  return Uint8Array.from({ length: n }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16)
}
export const apj = (image: Uint8Array, more: Record<string, unknown> = {}): string => JSON.stringify({
  board_id: 1063, magic: 'APJFWv1', description: 'Firmware for a STM32H743xx board', image: toBase64(zlibSync(image)), image_size: image.length, summary: 'CubeOrangePlus', version: '0.1',
  git_identity: 'd9c5097c', USBID: '0x2dae/0x1058', flash_total: 1966080, ...more,
})
/** An image with room for parameters and a descriptor, as ArduPilot builds one. */
export function arduImage(signed: boolean, room = 64): Uint8Array {
  const mark = signed ? [0x41, 0xa3, 0xe5, 0xf2, 0x65, 0x69, 0x92, 0x07] : [0x40, 0xa2, 0xe4, 0xf1, 0x64, 0x68, 0x91, 0x06]
  const tail = concat(ascii('xPARMDEF\0'), Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8), ascii('PARMDEF\0'), Uint8Array.of(0x55, 0x37, 0xf4, 0xa0, 0x38, 0x5d, 0x48, 0x5b, room, 0, 0, 0), new Uint8Array(room), noise(101, 5))
  const head = concat(noise(500), Uint8Array.from(mark))
  const body = new Uint8Array(signed ? 92 : 16)
  const image = concat(head, body, tail)
  image.set(u32(image.length), head.length + 8)
  updateCrcs(image, findDescriptor(image)!)
  return image
}
