/**
 * CAN frames, and the transfers DroneCAN makes of them. TP ExtLibs/DroneCAN CANFrame.cs, CANPayload.cs, TransferCRC.cs and
 * DroneCAN.cs PackageMessage, ProcessFrame.
 * https://dronecan.github.io/Specification/4._CAN_bus_transport_layer/
 */
import type { Event } from '../util/event.ts'
import { messageById, serviceById, signatureBytes, type DsdlType } from './dsdl.ts'

export interface CanFrame {
  /** 29 bits */
  id: number
  data: Uint8Array
  fd: boolean
}
/** Where the frames come from and go to. */
export interface CanBus {
  send(frame: CanFrame): void
  readonly onFrame: Event<CanFrame>
}

export interface Transfer {
  type: DsdlType
  kind: 'message' | 'request' | 'response'
  /** 0: a node that has no id yet */
  source: number
  /** a service's other end; 0 for a message, which is for all */
  dest: number
  priority: number
  transferId: number
  payload: Uint8Array
  fd: boolean
}

const FD_LENGTHS = [12, 16, 20, 24, 32, 48, 64]
/** The lengths CAN FD has over 8 bytes. */
export const fdLength = (n: number): number => (n <= 8 ? n : FD_LENGTHS.find((l) => l >= n) ?? 64)
export const dlcToLength = (dlc: number): number => (dlc <= 8 ? dlc : FD_LENGTHS[dlc - 9] ?? 64)
export const lengthToDlc = (n: number): number => (n <= 8 ? n : 9 + FD_LENGTHS.findIndex((l) => l >= n))

/** CRC-16-CCITT */
export function crc16(data: Iterable<number>, crc = 0xffff): number {
  for (const b of data) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  }
  return crc
}
const transferCrc = (type: DsdlType, payload: Uint8Array): number => crc16(payload, crc16(signatureBytes(type.signature)))

function canId(t: Transfer): number {
  const low = t.kind === 'message'
    // without a node id there are 14 bits of chance, so that two nodes asking at once differ, and 2 of the type
    ? t.source === 0 ? (((crc16(t.payload) & 0x3fff) << 2) | (t.type.id & 3)) << 8 : (t.type.id << 8) | t.source
    : (t.type.id << 16) | (t.kind === 'request' ? 0x8000 : 0) | (t.dest << 8) | 0x80 | t.source
  return (((t.priority & 0x1f) << 24) | low) >>> 0
}

export function toFrames(t: Transfer): CanFrame[] {
  const id = canId(t)
  const size = t.fd ? 63 : 7
  let { payload } = t
  const single = payload.length <= size
  if (t.fd) {
    // the tail byte is the frame's last, so a frame is filled up before it, and the checksum is over that too
    const last = single ? payload.length + 1 : ((payload.length + 2) % size) + 1
    const padded = new Uint8Array(payload.length + (last === 1 ? 0 : fdLength(last) - last))
    padded.set(payload)
    payload = padded
  }
  if (!single) {
    const crc = transferCrc(t.type, payload)
    payload = Uint8Array.of(crc & 0xff, crc >> 8, ...payload)
  }
  const frames: CanFrame[] = []
  for (let at = 0; at === 0 || at < payload.length; at += size) {
    const part = payload.subarray(at, at + size)
    const tail = (at === 0 ? 0x80 : 0) | (at + size >= payload.length ? 0x40 : 0) | (frames.length % 2 ? 0x20 : 0) | (t.transferId & 0x1f)
    frames.push({ id, fd: t.fd, data: Uint8Array.of(...part, tail) })
  }
  return frames
}

interface Partial { parts: Uint8Array[]; toggle: boolean }
/** Puts frames together. */
export class TransferReader {
  #partial = new Map<string, Partial>()
  /** transfers that didn't come whole */
  errors = 0

  /** The transfer this frame ends, when it is one of a type known here. */
  add({ id, data, fd }: CanFrame): Transfer | undefined {
    const tail = data.at(-1)
    if (tail === undefined) return undefined
    const start = (tail & 0x80) !== 0
    const end = (tail & 0x40) !== 0
    const toggle = (tail & 0x20) !== 0
    const transferId = tail & 0x1f
    const key = `${id}/${transferId}`
    if (start) {
      if (this.#partial.delete(key)) this.errors++
      if (!toggle) this.#partial.set(key, { parts: [], toggle: false })
    }
    const partial = this.#partial.get(key)
    if (!partial) return undefined
    if (partial.toggle !== toggle) {
      this.errors++
      this.#partial.delete(key)
      return undefined
    }
    partial.toggle = !toggle
    partial.parts.push(data.subarray(0, -1))
    if (!end) return undefined
    this.#partial.delete(key)

    const service = (id & 0x80) !== 0
    const source = id & 0x7f
    const type = service ? serviceById((id >> 16) & 0xff) : messageById(source === 0 ? (id >> 8) & 3 : (id >> 8) & 0xffff)
    if (!type) return undefined
    let payload = partial.parts.length === 1 ? partial.parts[0]! : Uint8Array.from(partial.parts.flatMap((p) => [...p]))
    if (!start) {
      const crc = payload[0]! | (payload[1]! << 8)
      payload = payload.subarray(2)
      if (transferCrc(type, payload) !== crc) {
        this.errors++
        return undefined
      }
    }
    return {
      type, source, transferId, payload, fd, priority: (id >> 24) & 0x1f,
      kind: !service ? 'message' : id & 0x8000 ? 'request' : 'response',
      dest: service ? (id >> 8) & 0x7f : 0,
    }
  }
}
