/** The CRC-32 table of both: IEEE 802.3, reflected. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

/** What the PX4 and ArduPilot bootloaders use (crc32_small): CRC-32 that starts at 0 and isn't inverted at the end. */
export function crc32Small(data: Uint8Array, state = 0): number {
  let c = state
  for (const b of data) c = TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return c >>> 0
}
/** The usual CRC-32, as of zip and Ethernet. */
export const crc32 = (data: Uint8Array): number => ~crc32Small(data, 0xffffffff) >>> 0
