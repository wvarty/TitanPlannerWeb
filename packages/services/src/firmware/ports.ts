/** The boards on USB, and a serial port the flashing protocols can ask and wait on. */
import { ByteQueue, type BytePort } from '@tgcs/core/firmware/port.ts'
import type { Transport } from '@tgcs/core/link/transport.ts'
import { listSerialPorts, SerialTransport } from '@tgcs/transports'
import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { listUsb, openDfu, type DfuHandle, type UsbInfo } from './usb.ts'

/** What this part needs of the computer; replaced in tests. */
export interface Hardware {
  serialPorts(): Promise<SerialPortInfo[]>
  serial(path: string): Transport
  usb(): Promise<UsbInfo[]>
  dfu(id: string): Promise<DfuHandle>
}
export const computer: Hardware = {
  serialPorts: () => listSerialPorts(),
  // a bootloader on USB doesn't mind the speed, and on a wire has this one
  serial: (path) => new SerialTransport(path, 115200, { settle: 0 }),
  usb: listUsb,
  dfu: openDfu,
}

export type OpenPort = BytePort & { close(): Promise<void> }
export async function openPort(hw: Hardware, path: string): Promise<OpenPort> {
  const t = hw.serial(path)
  const queue = new ByteQueue()
  t.onData((d) => queue.push(d))
  t.onState((s) => {
    if (typeof s === 'object') queue.close(new Error(s.error))
  })
  await t.open()
  return { write: (d) => t.write(d), read: (n, ms) => queue.read(n, ms), discard: () => queue.discard(), close: () => t.close() }
}
