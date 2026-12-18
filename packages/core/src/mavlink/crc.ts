/** CRC-16/MCRF4XX as TP's MavlinkCRC.cs. */
export function crcAccumulate(b: number, crc: number): number {
  let t = (b ^ crc) & 0xff
  t = (t ^ (t << 4)) & 0xff
  return ((crc >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff
}

/** Over bytes [start, end), from the initial value. */
export function crcCalculate(buf: Uint8Array, start: number, end: number): number {
  let crc = 0xffff
  for (let i = start; i < end; i++) crc = crcAccumulate(buf[i]!, crc)
  return crc
}
