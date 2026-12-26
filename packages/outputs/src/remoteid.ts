/** Remote ID. It speaks to a vehicle once a transmitter was heard on it, and only then. TP Plugins/OpenDroneID2/OpenDroneID_Plugin.cs. */
import type { Tone } from '@tgcs/core/api/outputs.ts'
import type { remoteIdMethods, RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { LinkError, type Link, type Vehicle } from '@tgcs/core/link/index.ts'
import { MAV_COMPONENT, MAV_ODID_ARM_STATUS } from '@tgcs/core/mavlink/generated/enums.ts'
import { remoteIdMessages, remoteIdUpdate, type RemoteIdIdentity, type RemoteIdMessage } from '@tgcs/core/outputs/opendroneid.ts'
import { GpsSource } from './streams.ts'
import { nameOf } from './endpoint.ts'

const QUIET = 5000
const transmitters = new Set<number>([MAV_COMPONENT.MAV_COMP_ID_ODID_TXRX_1, MAV_COMPONENT.MAV_COMP_ID_ODID_TXRX_2, MAV_COMPONENT.MAV_COMP_ID_ODID_TXRX_3, MAV_COMPONENT.MAV_COMP_ID_AUTOPILOT1])
interface Heard { link: Link; vehicle: Vehicle; time: number; status: number; error: string; turn: number }
// the pairs are right by their type; a call can't see that through the union
const send = (link: Link, v: Vehicle, [name, data]: RemoteIdMessage) => { link.send(name, data as never, v) }

export const remoteid: FeatureFactory<typeof remoteIdMethods> = (ctx) => {
  let identity: RemoteIdIdentity = { uasId: '', uasIdType: 0, uaType: 0, operatorId: '', operatorIdType: 0, selfIdType: 0, selfId: '' }
  let gps: GpsSource | undefined, name = '', emergency = false, lines: { time: number; text: string; used: boolean }[] = []
  /** by link and system */
  const heard = new Map<string, Heard>()

  ctx.onLink((link) => {
    const off = link.onFrame(({ frame, vehicle }) => {
      if (!frame.is('OPEN_DRONE_ID_ARM_STATUS') || !transmitters.has(frame.compid) || link.playback) return
      const key = `${link.id}/${frame.sysid}`
      heard.set(key, { turn: 0, ...heard.get(key), link, vehicle, time: Date.now(), status: frame.data.status, error: frame.data.error.replace(/\0.*$/s, '').trim() })
    })
    return () => {
      off()
      for (const [k, h] of heard) if (h.link === link) heard.delete(k)
    }
  })
  const place = () => {
    const f = gps?.now
    // without the geoid's height in the sentence it is the height above the sea, as TP has it
    return f && { lat: f.lat, lng: f.lng, altEllipsoid: f.altEllipsoid ?? f.alt }
  }
  const state = (): RemoteIdState => {
    const now = Date.now(), at = ctx.selected()
    const h = (at && heard.get(`${at[0].id}/${at[1].sysid}`)) ?? (at ? undefined : [...heard.values()][0])
    const alive = h !== undefined && now - h.time < QUIET
    const comms: { text: string; tone: Tone } = !h ? { text: 'No transmitter heard', tone: 'off' } : alive ? { text: `Connected to system ${h.vehicle.sysid}`, tone: 'good' } : { text: 'Remote ID Msg Timeout', tone: 'bad' }
    const ready = h?.status === MAV_ODID_ARM_STATUS.GOOD_TO_ARM
    const arm: { text: string; tone: Tone } = !alive ? { text: '–', tone: 'off' } : ready ? { text: 'Ready', tone: 'good' } : { text: h.error || 'Not ready', tone: 'bad' }
    const fix = gps?.now
    const g: RemoteIdState['gps'] = !gps ? { connected: false, text: 'Disconnected', tone: 'off' }
      : fix ? { connected: true, text: `Connected to ${name}`, tone: 'good', fix: gps.shown, ...(fix.altEllipsoid !== undefined && { altEllipsoid: fix.altEllipsoid }) } : { connected: true, text: gps.problem.status, tone: gps.problem.tone }
    const status: { text: string; tone: Tone } = emergency ? { text: 'Pilot Emergency Status Declared', tone: 'bad' } : !h ? { text: '', tone: 'off' } : !alive ? { text: 'Remote ID Msg Timeout', tone: 'bad' }
      : h.link.readOnly ? { text: 'This connection is read only', tone: 'caution' }
      : !ready ? { text: 'Remote ID ARM Error', tone: 'bad' } : !fix ? { text: 'GCS GPS Invalid', tone: 'caution' } : { text: 'Remote ID OK', tone: 'good' }
    return { found: h !== undefined, comms, arm, gps: g, status, emergency }
  }
  const each = (f: (h: Heard) => void) => { for (const h of heard.values()) if (h.link.isOpen && !h.link.readOnly) f(h) }
  let told = ''
  const tell = () => {
    const s = state()
    if (told !== (told = JSON.stringify(s))) ctx.emit('remoteid', s)
  }
  // the place every second, and each of the four messages every ten
  const second = setInterval(() => {
    const at = place()
    if (at) each(({ link, vehicle }) => { send(link, vehicle, remoteIdUpdate(at, vehicle.sysid, Date.now())) })
    tell()
  }, 1000)
  const turns = setInterval(() => {
    const selected = ctx.selected()?.[1].sysid
    each((h) => {
      const message = remoteIdMessages(identity, place(), emergency, h.vehicle.sysid, Date.now())[h.turn++ % 4]!
      // the aircraft's own ID was typed for the one that is selected
      if (message[0] !== 'OPEN_DRONE_ID_BASIC_ID' || heard.size === 1 || selected === h.vehicle.sysid) send(h.link, h.vehicle, message)
    })
  }, 2500)
  return {
    handlers: {
      'remoteid.identity': (i) => { identity = i },
      'remoteid.gps': async ({ from }) => {
        const old = gps
        gps = undefined
        await old?.close()
        if (from) {
          try {
            gps = await GpsSource.open(from, () => {})
          } catch (e) {
            tell()
            throw new LinkError(`Error Connecting to ${nameOf(from)}. Try again. ${e instanceof Error ? e.message : String(e)}`)
          }
          name = nameOf(from)
          gps.onLine = (text, used) => { lines = [...lines, { time: Date.now(), text, used }].slice(-200) }
        }
        tell()
      },
      'remoteid.emergency': ({ on }) => {
        emergency = on
        // at once, and then in its turn
        const at = place()
        each((h) => { send(h.link, h.vehicle, remoteIdMessages(identity, at, emergency, h.vehicle.sysid, Date.now())[2]!) })
        tell()
      },
      'remoteid.state': () => state(),
      'remoteid.lines': () => lines,
    },
    stop: async () => {
      clearInterval(second)
      clearInterval(turns)
      await gps?.close()
    },
  }
}
