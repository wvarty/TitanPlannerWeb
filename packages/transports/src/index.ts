import type { TransportSpec } from '@tgcs/core/api/link.ts'
import type { Transport } from '@tgcs/core/link/transport.ts'
import { RadioTransport } from './radio.ts'
import { SerialTransport } from './serial.ts'
import { TcpListenTransport, TcpTransport } from './tcp.ts'
import { UdpClientTransport, UdpTransport } from './udp.ts'
import { WebSocketTransport } from './websocket.ts'

export { connectFeature } from './connect.ts'
export { listSerialPorts } from './ports.ts'
export { radios, RadioTransport } from './radio.ts'
export { SerialTransport, type SerialOptions } from './serial.ts'
export { TcpListenTransport, TcpTransport, type TcpOptions } from './tcp.ts'
export { UdpClientTransport, UdpTransport } from './udp.ts'
export { WebSocketTransport } from './websocket.ts'

/** A transport that is not open yet. */
export function createTransport(spec: TransportSpec): Transport {
  switch (spec.kind) {
    case 'serial': return new SerialTransport(spec.path, spec.baud, { reset: spec.reset ?? false })
    case 'tcp': return new TcpTransport(spec.host, spec.port)
    case 'tcplisten': return new TcpListenTransport(spec.port)
    case 'udp': return new UdpTransport(spec.port)
    case 'udpcl': return new UdpClientTransport(spec.host, spec.port)
    case 'ws': return new WebSocketTransport(spec.url)
    case 'ble':
    case 'winusb':
    case 'native': return new RadioTransport(spec.kind, spec.id, spec.label)
  }
}
export { serialGate } from './serial-gate.ts'
