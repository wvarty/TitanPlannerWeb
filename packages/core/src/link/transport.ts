import type { Event } from '../util/event.ts'

export type TransportState = 'opening' | 'open' | 'closed' | { error: string }

/** What carries a link's bytes. Mirrors TP's ICommsSerial. */
export interface Transport {
  /** stable: "serial:/dev/ttyACM0", "udp:14550" */
  readonly id: string
  /** as the Connection panel shows it */
  readonly label: string
  readonly kind: 'serial' | 'tcp' | 'udp' | 'udpcl' | 'ws' | 'file' | 'ble' | 'winusb' | 'native' | 'mavlink' | 'test'
  open(): Promise<void>
  close(): Promise<void>
  write(data: Uint8Array): Promise<void>
  readonly onData: Event<Uint8Array>
  readonly onState: Event<TransportState>
  readonly stats: { bytesIn: number; bytesOut: number }
  /** the serial port's speed, where there is one */
  readonly baud?: number
  /** changes it while the port stays open */
  setBaud?(baud: number): Promise<void>
}
