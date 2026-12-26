/** TP temp.cs StringToByteArray and but_packetbytes_Click: bytes as someone pasted them, and the packet in them. */
import { FrameParser, type MavFrame } from '@tgcs/core/mavlink/index.ts'

const hex = (pairs: readonly string[]): Uint8Array | undefined => (pairs.every((p) => /^[0-9a-f]{1,2}$/i.test(p)) ? Uint8Array.from(pairs, (p) => parseInt(p, 16)) : undefined)
/** "fd0500001a0c1...", with or without spaces */
export function bytesFromHex(text: string): Uint8Array | undefined {
  const digits = text.replace(/0x|[\s,;:]/gi, '')
  return digits.length % 2 === 0 ? hex(digits.match(/../g) ?? []) : undefined
}
/** "0xfd,0x05,0x00" or "253 5 0": hex when there is an 0x or a letter in it */
export function bytesFromList(text: string): Uint8Array | undefined {
  const list = text.replaceAll(/0x/gi, ',').split(/[,;\s]+/).filter(Boolean)
  if (/0x|[a-f]/i.test(text)) return hex(list)
  return list.every((n) => /^\d+$/.test(n) && Number(n) < 256) ? Uint8Array.from(list, Number) : undefined
}
export function decodePacket(bytes: Uint8Array | undefined): MavFrame | undefined {
  return bytes && new FrameParser().push(bytes)[0]
}
export const asJson = (frame: MavFrame): string => JSON.stringify({
  name: frame.name, msgid: frame.msgid, sysid: frame.sysid, compid: frame.compid, seq: frame.seq, length: frame.payloadLength, mavlink: frame.v2 ? 2 : 1, data: frame.data,
}, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : ArrayBuffer.isView(v) ? [...(v as Uint8Array)] : v), 2)
