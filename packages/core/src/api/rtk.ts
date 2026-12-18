/** RTK/GPS Inject: corrections from a base station to every vehicle. */
import { z } from 'zod'
import type { Observations, Part, System } from '../rtcm/rtcm3.ts'
import { method } from '../rpc/index.ts'
import type { Progress } from './link.ts'

const num = z.number()
const port = num.int().min(1).max(65535)
const place = { lat: num.min(-90).max(90), lng: num.min(-180).max(180), alt: num }
const basePosition = z.object({ ...place, name: z.string() })
export type BasePosition = z.infer<typeof basePosition>

export const rtkSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('serial'), path: z.string().min(1), baud: num.int().positive() }),
  z.object({ kind: z.literal('tcp'), host: z.string().min(1), port }),
  z.object({ kind: z.literal('udp'), port }),
  z.object({ kind: z.literal('udpcl'), host: z.string().min(1), port }),
  /** `position`: tells the service where the vehicle is, or `home` until it has a fix */
  z.object({ kind: z.literal('ntrip'), url: z.string().min(1), v1: z.boolean(), position: z.boolean(), home: z.object(place).nullable() }),
])
export type RtkSource = z.infer<typeof rtkSource>

const survey = { accuracy: num.min(0.01).max(100), seconds: num.int().min(1).max(86400), shorter: z.boolean() }
const septentrio = {
  /** null: it finds its own */
  position: z.object({ lat: place.lat, lng: place.lng, alt: num.min(-1000).max(30000) }).nullable(),
  corrections: z.object({ gps: z.boolean(), glonass: z.boolean(), galileo: z.boolean(), beidou: z.boolean(), level: z.enum(['Lite', 'Basic', 'Full']), interval: num.min(0.1).max(600) }),
}
/** How the receiver on the port is set up as it is connected. */
export const rtkReceiver = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ublox'), ...survey, position: basePosition.nullable() }),
  z.object({ type: z.literal('septentrio'), ...septentrio }),
  z.object({ type: z.literal('unicore') }),
])
export type RtkReceiver = z.infer<typeof rtkReceiver>

export interface RtkSurvey {
  valid: boolean
  active: boolean
  /** s */
  duration: number
  observations: number
  /** m */
  accuracy: number
  position: { lat: number; lng: number; alt: number }
}
export interface RtkStatus {
  state: 'stopped' | 'connecting' | 'setup' | 'connected' | 'reconnecting'
  /** "COM5", "NTRIP rtk.example.net:2101/MOUNT" */
  source: string
  /** what is wrong, or what it waits for */
  text: string
  /** bytes in the last second */
  received: number
  sent: number
  /** messages too long for MAVLink, so not sent on */
  tooLong: number
  /** "RTCM 1077" and how many, by name */
  messages: { name: string; count: number }[]
  /** ms since each was heard last */
  heard: Partial<Record<Part, number>>
  satellites: Partial<Record<System, Observations['satellites']>>
  base: { lat: number; lng: number; alt: number } | null
  /** a u-blox receiver's own survey */
  survey: RtkSurvey | null
  /** what a u-blox receiver says it uses: "SurveyIn", "FixedLLA" */
  mode: string
  /** everything received, in the log folder */
  file: string
}

export const rtkMethods = {
  'rtk.status': method(z.object({})).returns<RtkStatus>(),
  /** Resolves once corrections can come in; then it goes on, and connects again by itself, until rtk.stop. */
  'rtk.start': method(z.object({ source: rtkSource, receiver: rtkReceiver.nullable(), logDir: z.string().optional() })).returns<void, Progress>(),
  'rtk.stop': method(z.object({})).returns<void>(),
  /** Survey Again: a u-blox receiver forgets where it is and surveys from the beginning. */
  'rtk.survey': method(z.object(survey)).returns<void, Progress>(),
  /** A u-blox receiver uses a position that is known. */
  'rtk.usePosition': method(basePosition).returns<void>(),
  /** A Septentrio receiver is set up again with what changed. */
  'rtk.septentrio': method(z.object(septentrio).partial()).returns<void>(),
  'rtk.clearMessages': method(z.object({})).returns<void>(),
  /** baseposlist.xml in the app's data folder, which Titan Planner reads too */
  'rtk.positions': method(z.object({ dataDir: z.string() })).returns<BasePosition[]>(),
  'rtk.savePositions': method(z.object({ dataDir: z.string(), positions: z.array(basePosition) })).returns<void>(),
} as const
export interface RtkEvents {
  /** every second while it runs, and when it changes */
  rtk: RtkStatus
}
