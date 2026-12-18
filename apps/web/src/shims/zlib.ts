import { Buffer } from 'buffer'
import { deflateSync, gunzipSync as gunzipAll, inflateSync } from 'fflate'

interface Limit { maxOutputLength?: number }
function limited(b: Uint8Array, { maxOutputLength = Infinity }: Limit): Buffer {
  if (b.length > maxOutputLength) throw new RangeError(`Cannot create a Buffer larger than ${maxOutputLength} bytes`)
  return Buffer.from(b.buffer, b.byteOffset, b.length)
}
export const gunzipSync = (b: Uint8Array, o: Limit = {}): Buffer => limited(gunzipAll(b), o)
export const inflateRawSync = (b: Uint8Array, o: Limit = {}): Buffer => limited(inflateSync(b), o)
export const deflateRawSync = (b: Uint8Array): Buffer => limited(deflateSync(b), {})

type Done = (e: Error | null, b?: Buffer) => void
const later = (work: (b: Uint8Array, o: Limit) => Buffer) => (b: Uint8Array, o: Limit | Done, done?: Done): void => {
  const answer = (typeof o === 'function' ? o : done)!
  queueMicrotask(() => {
    let r: Buffer
    try {
      r = work(b, typeof o === 'function' ? {} : o)
    } catch (e) {
      return answer(e as Error)
    }
    answer(null, r)
  })
}
export const gunzip = later(gunzipSync)
export const inflateRaw = later(inflateRawSync)

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
export function crc32(b: Uint8Array, start = 0): number {
  let c = ~start
  for (const x of b) c = table[(c ^ x) & 0xff]! ^ (c >>> 8)
  return ~c >>> 0
}
