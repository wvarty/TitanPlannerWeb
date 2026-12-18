/** Finding something to connect to, and the links whose radio only a window can reach. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'
import type { Progress, TransportSpec } from './link.ts'

const autoEntry = z.object({
  Label: z.string(), Enabled: z.boolean(), Port: z.number().int(), Protocol: z.enum(['Tcp', 'Udp', 'Serial']),
  Format: z.enum(['MAVLink', 'Video']), Direction: z.enum(['Inbound', 'Outbound']), ConfigString: z.string(),
})
/** Something on this network that announced itself (mDNS): `_mavlink._udp` or `_rtsp._udp`. */
export interface NetworkService { kind: 'mavlink' | 'rtsp'; id: string; name: string; host: string; port: number; path?: string | undefined }
const radio = z.object({ id: z.string() })

export const connectMethods = {
  /** What connects by itself. Nothing does until this is called; each key changes only itself. */
  'connect.configure': method(z.object({
    /** flight controllers as they are plugged in, TP's `auto_connect_usb` */
    usb: z.boolean(),
    /** not now: SETUP's firmware page is open */
    blocked: z.boolean(),
    /** TP's `AutoConnect` list. Its video entries are the video's business. */
    list: z.array(autoEntry),
    /** look for vehicles that announce themselves on this network */
    discover: z.boolean(),
  }).partial()).returns<void>(),
  /** TP's AUTO: listens on every serial port, at the usual speeds, until one speaks MAVLink. */
  'connect.scan': method(z.object({})).returns<{ path: string; baud: number }, Progress>(),
  /** What has announced itself so far. */
  'connect.network': method(z.object({})).returns<NetworkService[]>(),

  /** A window has a radio open (Bluetooth, WinUSB), which `link.connect` may then use by this id. */
  'radio.open': method(radio.extend({ label: z.string() })).returns<void>(),
  'radio.data': method(radio.extend({ data: z.custom<Uint8Array>((v) => v instanceof Uint8Array) })).returns<void>(),
  /** it was lost, or let go */
  'radio.closed': method(radio.extend({ error: z.string().optional() })).returns<void>(),
} as const

export interface ConnectEvents {
  /** A radio or module is being written to by the link host; see host/flashing.ts. The services have an event of the same name for boards. */
  firmwareBusy: boolean
  /** A flight controller was plugged in; it is given time to start before `connectFound` follows. */
  usbWaiting: { path: string; description: string }
  /** Something to connect to was found: the main window connects. */
  connectFound: { transport: TransportSpec; label: string; description: string; by: 'usb' | 'list' }
  networkFound: NetworkService
  radioWrite: { id: string; data: Uint8Array }
  /** the link let go of the radio */
  radioClose: { id: string }
}
