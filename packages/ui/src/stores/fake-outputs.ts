// The outputs of the link host, of the vehicles in fake.ts: nothing leaves this computer.
import type { MirrorState, OutputsEvents, OutputState, outputsMethods, WebState } from '@tgcs/core/api/outputs.ts'
import type { RemoteIdEvents, remoteIdMethods, RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import type { signingMethods } from '@tgcs/core/api/signing.ts'
import type { TrackerEvents, trackerMethods, TrackerState } from '@tgcs/core/api/tracker.ts'
import type { DowdingEvents, dowdingMethods, DowdingState } from '@tgcs/core/api/dowding.ts'
import type { TrafficEvents, trafficMethods, TrafficState } from '@tgcs/core/api/traffic.ts'
import { MAV_COLLISION_THREAT_LEVEL } from '@tgcs/core/mavlink/generated/enums.ts'
import type { Plane } from '@tgcs/core/outputs/adsb/index.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'

type Events = OutputsEvents & RemoteIdEvents & TrackerEvents & TrafficEvents & DowdingEvents
type Emit = <K extends keyof Events>(event: K, data: Events[K]) => void
const gps = { lat: -35.3629, lng: 149.1651, alt: 584.2, satellites: 10, hdop: 0.8 }
const last: Partial<Record<OutputState['id'], string>> = {
  nmea: '$GPGGA,033011.40,3521.7760,S,14909.9060,E,1,10,0.8,584.2,M,19.4,M,,*5E\n$GPRMC,033011.40,A,3521.7760,S,14909.9060,E,3.1,87.0,181226,12.4,E*4C',
  cot: '<?xml version="1.0" encoding="UTF-8"?>\n<event version="2.0" uid="NOsysid1" type="a-f-A-M-F-Q" how="m-g">\n  <point lat="-35.3629000" lon="149.1651000" hae="603.6" ce="9999999" le="9999999" />\n</event>',
  microdrones: '!S,1,0,33,0*2F',
}
export function outputsHandlers(emit: Emit): Handlers<typeof outputsMethods & typeof signingMethods & typeof trackerMethods & typeof remoteIdMethods & typeof trafficMethods & typeof dowdingMethods> {
  let mirror: MirrorState = { links: [], log: [] }, n = 0
  const states = new Map<OutputState['id'], OutputState>()
  const set = (s: OutputState) => {
    states.set(s.id, s)
    emit('output', s)
  }
  let web: WebState = { running: false, status: 'Off', tone: 'off', address: '', clients: 0 }
  let keys: { name: string; key: string }[] = [{ name: 'field', key: 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA=' }], used: string | null | undefined
  let tracker: TrackerState = { running: false, finding: false, status: 'Not connected', tone: 'off', vehicle: null }
  const tell = (t: TrackerState) => emit('tracker', tracker = t)
  // Dowding: a made-up service with two drones by fake.ts's field; only "pilot@example.com" and "secret" log in
  const offPart = { running: false, status: 'Not connected', tone: 'off' as const }
  let dowding: DowdingState = { running: false, status: 'Stopped', tone: 'off', ticks: [], target: null, tracker: offPart, cot: offPart }
  const dset = (d: Partial<DowdingState>) => emit('dowding', dowding = { ...dowding, ...d })
  const login = (u?: string, p?: string) => {
    if (u !== 'pilot@example.com' || p !== 'secret') throw new Error('Username or password invalid')
    return 'fake-token'
  }
  let rid: RemoteIdState = { found: true, comms: { text: 'Connected to system 1', tone: 'good' }, arm: { text: 'Ready', tone: 'good' }, gps: { connected: false, text: 'Disconnected', tone: 'off' }, status: { text: 'GCS GPS Invalid', tone: 'caution' }, emergency: false }
  const tellRid = (r: Partial<RemoteIdState>) => emit('remoteid', rid = { ...rid, ...r })
  return {
    'mirror.add': ({ to, write }) => {
      const serial = to.kind === 'serial', waits = to.kind === 'tcplisten' || to.kind === 'udp'
      mirror = {
        links: [...mirror.links, {
          id: String(++n), type: serial ? 'Serial' : to.kind.startsWith('tcp') ? 'TCP' : 'UDP', direction: serial ? '' : waits ? 'Inbound' : 'Outbound',
          address: to.kind === 'serial' ? `${to.path}, ${to.baud}` : 'host' in to ? `${to.host}:${to.port}` : to.kind === 'native' ? to.label : `Port ${to.port}`, status: waits ? 'Waiting for the other end' : 'Connected', tone: waits ? 'caution' : 'good', write, bytesOut: waits ? 0 : 48_200, bytesIn: 0,
        }],
        log: [...mirror.log, `12:00:0${n}  Link ${n} added`],
      }
      emit('mirror', mirror)
    },
    'mirror.remove': ({ id }) => emit('mirror', mirror = { links: mirror.links.filter((l) => l.id !== id), log: [...mirror.log, `12:00:09  Link ${id} stopped`] }),
    'mirror.state': () => mirror,
    'mirror.clearLog': () => emit('mirror', mirror = { ...mirror, log: [] }),
    'output.start': (o) => set({ id: o.id, running: true, status: 'Sending', tone: 'good', ...(last[o.id] && { last: last[o.id] }), ...('from' in o && { gps }) }),
    'output.set': () => undefined,
    'output.stop': ({ id }) => set({ id, running: false, status: 'Not connected', tone: 'off' }),
    'output.states': () => [...states.values()],
    'output.adapters': () => [{ name: 'en0', address: '192.168.1.20' }],
    'web.configure': ({ on, port }) => {
      emit('web', web = on ? { running: true, status: `Running on port ${port}`, tone: 'good', address: `http://127.0.0.1:${port}`, clients: 0 } : { running: false, status: 'Off', tone: 'off', address: '', clients: 0 })
      return web
    },
    'web.state': () => web,
    'web.image': () => undefined,
    'web.plan': () => undefined,
    'web.georef': () => undefined,
    'signing.load': () => ({ keys }),
    'signing.add': ({ name }) => ({ keys: keys = [...keys, { name: name.trim(), key: '3q2+796tvu/erb7v3q2+796tvu/erb7v3q2+796tvu8=' }] }),
    'signing.remove': ({ name }) => ({ keys: keys = keys.filter((k) => k.name !== name) }),
    'signing.setAside': () => ({ keys: keys = [], movedTo: 'signing-keys.json.old' }),
    'signing.import': () => ({ keys, added: 0 }),
    'signing.use': ({ name }) => void (used = name),
    'signing.vehicle': () => ({ signing: !!used, key: used ?? null, received: used ? 128 : 0 }),
    'tracker.start': () => tell({ running: true, finding: false, status: 'The antenna follows the vehicle', tone: 'good', vehicle: { azimuth: 87, elevation: 12.4, distance: 640 }, output: { pan: 1742, tilt: 1638 } }),
    'tracker.trim': () => undefined,
    'tracker.find': async (_, { progress }) => {
      for (const pan of [-90, -60, -30]) {
        progress({ pan, snr: 20 + pan / 10 })
        await new Promise((r) => setTimeout(r, 150))
      }
      return { pan: -30 }
    },
    'tracker.stop': () => tell({ running: false, finding: false, status: 'Not connected', tone: 'off', vehicle: null }),
    'tracker.state': () => tracker,
    'dowding.verify': ({ username, password }) => ({ token: login(username, password) }),
    'dowding.start': ({ username, password, token }) => {
      if (!token) login(username, password)
      const ts = Date.now()
      dset({ running: true, status: 'Receiving contacts', tone: 'good', ticks: [
        { id: 'v1', serial: 'SER1', vendor: 'DJI', model: 'Mavic 3', ts, lat: -27.7612, lon: 153.3285, hae: 92 },
        { id: 'v2', ts: ts - 30_000, lat: -27.7668, lon: 153.3332, hae: 60 },
      ] })
    },
    'dowding.stop': () => dset({ running: false, status: 'Stopped', tone: 'off' }),
    'dowding.state': () => dowding,
    'dowding.track': ({ target }) => dset({ target }),
    'dowding.pointAt': () => undefined,
    'dowding.trackerConnect': () => dset({ tracker: { running: true, status: 'Tracker 2 connected', tone: 'good' } }),
    'dowding.trackerStop': () => dset({ tracker: offPart }),
    'dowding.trackerHome': () => 'MAV_MISSION_ACCEPTED',
    'dowding.cotStart': () => dset({ cot: { running: true, status: 'Listening on UDP port 10011', tone: 'good' } }),
    'dowding.cotStop': () => dset({ cot: offPart }),
    'remoteid.identity': () => undefined,
    'remoteid.gps': ({ from }) => tellRid(from ? { gps: { connected: true, text: 'Connected to COM3', tone: 'good', fix: gps }, status: { text: 'Remote ID OK', tone: 'good' } } : { gps: { connected: false, text: 'Disconnected', tone: 'off' }, status: { text: 'GCS GPS Invalid', tone: 'caution' } }),
    'remoteid.emergency': ({ on }) => tellRid({ emergency: on, status: on ? { text: 'Pilot Emergency Status Declared', tone: 'bad' } : { text: 'Remote ID OK', tone: 'good' } }),
    'remoteid.state': () => rid,
    'remoteid.lines': () => last.nmea!.split('\n').map((text, i) => ({ time: 0, text, used: i === 0 })),
    ...traffic(emit),
  }
}
const traffic = (emit: Emit): Handlers<typeof trafficMethods> => {
  let around = { lat: -27.7624, lng: 153.331 }, timer: ReturnType<typeof setInterval> | undefined
  const start = Date.now()
  const state = (): TrafficState => {
    const time = Date.now(), s = (time - start) / 1000
    const plane = (p: Pick<Plane, 'id' | 'callsign' | 'heading' | 'speed' | 'alt' | 'category' | 'type' | 'threat'>, north: number, east: number): Plane => ({
      verticalSpeed: 0, squawk: 1200, onGround: false, source: 'api', trackKnown: true, time, positionTime: time, ...p,
      lat: around.lat + (north + Math.cos(p.heading / 57.3) * p.speed * s) / 111_320, lng: around.lng + (east + Math.sin(p.heading / 57.3) * p.speed * s) / 90_800,
    })
    return {
      on: timer !== undefined, failed: false, status: timer ? '2 aircraft' : 'Off',
      planes: timer ? [
        plane({ id: '7C6B2F', callsign: 'QFA451', heading: 64, speed: 12, alt: 2400, category: 'A3', type: 'B738', threat: MAV_COLLISION_THREAT_LEVEL.NONE }, 300, -600),
        plane({ id: '7C1A05', callsign: 'VHXYZ', heading: 200, speed: 8, alt: 690, category: 'A1', type: 'C172', threat: MAV_COLLISION_THREAT_LEVEL.HIGH }, 250, 250),
      ] : [],
    }
  }
  return {
    'traffic.configure': ({ on }) => {
      clearInterval(timer)
      timer = on ? setInterval(() => emit('traffic', state()), 1000) : undefined
      emit('traffic', state())
    },
    'traffic.center': (at) => { around = at },
    'traffic.state': state,
    'tfr.notices': () => ({ notices: [], status: 'No restrictions near here' }),
    'nofly.zones': () => [],
    'airports.near': ({ lat, lng }) => [{ name: 'Canberra (YSCB)', radius: 5000, lat: -35.3069, lng: 149.195 }].filter((a) => Math.hypot(a.lat - lat, a.lng - lng) < 1),
  }
}
