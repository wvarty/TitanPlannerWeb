/** What the app sends on to others beside the vehicle links: mirrors, NMEA, Cursor on Target, the web server; and what it takes in for Follow Me and Moving Base. */
import { z } from 'zod'
import { method } from '../rpc/index.ts'

const port = z.number().int().min(1).max(65535)
const host = z.string().trim().min(1)
/** Where an output goes or a GPS comes from. `tcplisten`: this computer is the server, for as many as connect; `local` only for programs on it. */
export const endpoint = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('serial'), path: z.string().min(1), baud: z.number().int().positive() }),
  z.object({ kind: z.literal('tcp'), host, port }),
  z.object({ kind: z.literal('tcplisten'), port, local: z.boolean().optional() }),
  z.object({ kind: z.literal('udp'), port }),
  z.object({ kind: z.literal('udpcl'), host, port }),
  /** one that the Android app has open (docs/adr/0016-android.md) */
  z.object({ kind: z.literal('native'), id: z.string(), label: z.string() }),
  /** `adapter`: the address of one, '' for the one the internet is on, '*' for all */
  z.object({ kind: z.literal('multicast'), group: z.ipv4(), port, adapter: z.string() }),
])
export type Endpoint = z.infer<typeof endpoint>

export interface MirrorLink {
  id: string
  type: 'TCP' | 'UDP' | 'Serial'
  direction: 'Inbound' | 'Outbound' | ''
  address: string
  status: string
  tone: Tone
  write: boolean
  bytesOut: number
  bytesIn: number
}
export interface MirrorState { links: MirrorLink[]; log: string[] }
export type Tone = 'good' | 'caution' | 'bad' | 'off'

export const cotSettings = z.object({
  type: z.string(), details: z.boolean(), indent: z.boolean(), interval: z.number().min(1).max(3600),
  rows: z.array(z.object({ sysid: z.string(), uid: z.string(), takv: z.boolean().optional(), callsign: z.string().optional(), endpoint: z.string().optional(), vmf: z.string().optional() })),
})
const rate = z.number().min(0.01).max(50)
const height = z.number()
export const outputStart = z.discriminatedUnion('id', [
  /** `rate`: times a second */
  z.object({ id: z.literal('nmea'), to: endpoint, rate }),
  z.object({ id: z.literal('cot'), to: endpoint, settings: cotSettings }),
  z.object({ id: z.literal('microdrones'), to: endpoint }),
  z.object({ id: z.literal('proxy'), to: endpoint }),
  /** `height`: meters above home */
  z.object({ id: z.literal('followme'), from: endpoint, rate, height }),
  /** `rally`: the vehicle's first rally point goes along, `height` meters above the GPS */
  z.object({ id: z.literal('movingbase'), from: endpoint, rate, rally: z.boolean(), height }),
])
export type OutputStart = z.infer<typeof outputStart>
export type OutputId = OutputStart['id']
export interface OutputState {
  id: OutputId
  running: boolean
  status: string
  tone: Tone
  /** what was sent last, for a person to look at */
  last?: string
  gps?: { lat: number; lng: number; alt: number; satellites: number; hdop: number }
}
export interface WebState { running: boolean; status: string; tone: Tone; address: string; clients: number }
/** Pictures of the interface that somebody is watching through the web server */
export type WebImage = 'hud' | 'map' | 'both'

const point = z.object({ lat: z.number(), lng: z.number(), alt: z.number(), tag: z.string() })
export const outputsMethods = {
  /** Copies the selected vehicle's connection; `write` lets the other end control the vehicle. */
  'mirror.add': method(z.object({ to: endpoint, write: z.boolean() })).returns<void>(),
  'mirror.remove': method(z.object({ id: z.string() })).returns<void>(),
  'mirror.state': method(z.object({})).returns<MirrorState>(),
  'mirror.clearLog': method(z.object({})).returns<void>(),

  'output.start': method(outputStart).returns<void>(),
  /** Changes one that runs. */
  'output.set': method(z.object({ id: z.enum(['nmea', 'cot', 'followme', 'movingbase']), rate: rate.optional(), settings: cotSettings.optional(), height: height.optional(), rally: z.boolean().optional() })).returns<void>(),
  'output.stop': method(z.object({ id: z.enum(['nmea', 'cot', 'microdrones', 'proxy', 'followme', 'movingbase']) })).returns<void>(),
  'output.states': method(z.object({})).returns<OutputState[]>(),
  'output.adapters': method(z.object({})).returns<{ name: string; address: string }[]>(),

  /** `lan`: other computers may look, but never send. */
  'web.configure': method(z.object({ on: z.boolean(), port, lan: z.boolean(), dataDir: z.string() })).returns<WebState>(),
  'web.state': method(z.object({})).returns<WebState>(),
  'web.image': method(z.object({ which: z.enum(['hud', 'map', 'both']), jpeg: z.instanceof(Uint8Array) })).returns<void>(),
  /** The plan's points, for /wps.kml; altitudes above the sea. */
  'web.plan': method(z.object({ points: z.array(point) })).returns<void>(),
  /** What the geotag tool made: its KML, and the folder of its pictures. */
  'web.georef': method(z.object({ kml: z.string().optional(), folder: z.string().optional() })).returns<void>(),
} as const
export interface OutputsEvents {
  mirror: MirrorState
  output: OutputState
  web: WebState
  /** which pictures are wanted, about five a second */
  webImages: { wanted: WebImage[] }
}
