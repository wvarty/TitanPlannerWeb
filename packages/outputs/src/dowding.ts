/**
 * Dowding: the service's contacts, and the antenna tracker that follows one. TP Plugins/Dowding/DowdingPlugin.cs and
 * DowdingUI.cs, ExtLibs/WebAPIs/Dowding/Dowding.cs. ONVIF cameras are not ported: docs/parity/plugins.md.
 */
import { WebSocket } from 'ws'
import type { dowdingMethods, DowdingPart, DowdingState } from '@tgcs/core/api/dowding.ts'
import type { Endpoint } from '@tgcs/core/api/outputs.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { defaultLinkConfig, Link, LinkError, resultName, setItem, type Vehicle } from '@tgcs/core/link/index.ts'
import { MAV_CMD, MAV_FRAME, MAV_MISSION_RESULT } from '@tgcs/core/mavlink/index.ts'
import { USER_AGENT } from '@tgcs/core/outputs/adsb/api.ts'
import { apiUrl, CotSplitter, cotTick, firstContacts, keyOf, positionFor, subscribe, tickOf, wsUrl, type Tick } from '@tgcs/core/outputs/dowding.ts'
import { nameOf, openEndpoint } from './endpoint.ts'

const TIMEOUT = 20_000
type Place = { lat: number; lng: number; alt: number }

export const dowdingWith = (o: { reconnectMs?: number; tickMs?: number; /** for tests: http and ws */ plain?: boolean } = {}): FeatureFactory<typeof dowdingMethods> => (ctx) => {
  const ticks = new Map<string, Tick>()
  let ws: WebSocket | undefined, wanted = false, again: NodeJS.Timeout | undefined, problem = ''
  let target: DowdingState['target'] = null, lastSent = ''
  let tracker: { link: Link; v: Vehicle; home: Place; start: number } | undefined, trackerProblem = ''
  let cot: { close(): Promise<void>; name: string } | undefined, cotProblem = ''
  let dirty = true, beat = 0

  const part = (running: boolean, status: string, bad: string): DowdingPart => ({ running, status: bad || status, tone: bad ? 'bad' : running ? 'good' : 'off' })
  const state = (): DowdingState => ({
    ...part(ws?.readyState === WebSocket.OPEN, ws?.readyState === WebSocket.OPEN ? 'Receiving contacts' : wanted ? 'Connecting' : 'Stopped', problem),
    ticks: [...ticks.values()].sort((a, b) => b.ts - a.ts),
    target,
    tracker: part(tracker !== undefined, tracker ? `Tracker ${tracker.v.sysid} connected` : 'Not connected', trackerProblem),
    cot: part(cot !== undefined, cot ? `Listening on ${cot.name}` : 'Not connected', cotProblem),
  })
  const tell = () => { ctx.emit('dowding', state()) }

  /** TP UpdateOutput: the tracker turns there; the same place twice is sent once */
  const output = (p: Place) => {
    const key = `${p.lat},${p.lng},${p.alt}`
    if (!tracker || key === lastSent) return
    lastSent = key
    tracker.link.send('GLOBAL_POSITION_INT', positionFor(p, tracker.home, Date.now() - tracker.start), tracker.v)
  }
  const vehiclePlace = (key: string): Place | undefined => {
    try {
      const s = ctx.at(key)[1].state
      return s.lat === 0 && s.lng === 0 ? undefined : { lat: s.lat, lng: s.lng, alt: s.altasl }
    } catch {
      return undefined
    }
  }
  // TP Loop at 1 Hz, and its 2 s timer for a vehicle
  const timer = setInterval(() => {
    beat++
    if (target && 'tick' in target) {
      const t = ticks.get(target.tick)
      if (t) output({ lat: t.lat, lng: t.lon, alt: t.hae })
    } else if (target && beat % 2 === 0) {
      const p = vehiclePlace(target.vehicle)
      if (p) {
        lastSent = ''
        output(p)
      }
    }
    if (dirty) {
      dirty = false
      tell()
    }
  }, o.tickMs ?? 1000)
  const heard = (t: Tick | undefined) => {
    if (!t) return
    ticks.set(keyOf(t), t)
    dirty = true
  }

  const call = async (server: string, path: string, init: RequestInit & { token?: string } = {}): Promise<unknown> => {
    const r = await fetch((o.plain ? `http://${server}/api/1.0` : apiUrl(server)) + path, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (!r.ok) throw new LinkError(`${r.status} ${r.statusText}`)
    return r.json()
  }
  /** TP Dowding.Auth: POST /authentication/login with LoginDto */
  const login = async (server: string, email: string, password: string): Promise<string> => {
    const r = await call(server, '/authentication/login', { method: 'POST', body: JSON.stringify({ email, password }) }).catch(() => undefined)
    const token = (r as { token?: unknown } | undefined)?.token
    if (typeof token !== 'string' || !token) throw new LinkError('Username or password invalid')
    return token
  }
  const close = () => {
    clearTimeout(again)
    const w = ws
    ws = undefined
    w?.removeAllListeners()
    w?.on('error', () => undefined)
    w?.terminate()
  }
  const open = (server: string, token: string) => {
    close()
    const w = new WebSocket(o.plain ? `ws://${server}/ws` : wsUrl(server), { headers: { 'User-Agent': USER_AGENT }, handshakeTimeout: TIMEOUT })
    ws = w
    w.on('open', () => {
      problem = ''
      w.send(subscribe(token))
      dirty = true
    })
    w.on('message', (data) => {
      try {
        heard(tickOf((JSON.parse(String(data)) as { data?: unknown }).data))
      } catch {
        // not a tick
      }
    })
    w.on('error', (e) => { problem = `Dowding: ${e.message}` })
    // TP: on close, wait 60 s and connect again
    w.on('close', () => {
      if (ws !== w || !wanted) return
      dirty = true
      again = setTimeout(() => { if (wanted && ws === w) open(server, token) }, o.reconnectMs ?? 60_000)
    })
  }

  const stopTracker = async () => {
    const t = tracker
    tracker = undefined
    lastSent = ''
    tell()
    await t?.link.close()
  }
  return {
    handlers: {
      'dowding.verify': async (p) => ({ token: await login(p.server, p.username, p.password) }),
      'dowding.start': async (p) => {
        wanted = true
        problem = ''
        try {
          const token = p.username && p.password ? await login(p.server, p.username, p.password) : p.token
          if (!token) throw new LinkError('Dowding invalid settings')
          // TP Dowding.Start: the last 120 s, the newest of each, at most 100
          const since = Math.floor(Date.now() / 1000) - 120
          const list = await call(p.server, `/contact?thin=true&min_ts=${since}`, { token })
          for (const t of firstContacts(Array.isArray(list) ? list : [])) heard(t)
          open(p.server, token)
        } catch (e) {
          wanted = false
          problem = e instanceof LinkError && e.message !== 'Username or password invalid' && e.message !== 'Dowding invalid settings' ? `Failed to start Dowding: ${e.message}` : e instanceof Error ? e.message : String(e)
          tell()
          throw new LinkError(problem)
        }
        tell()
      },
      'dowding.stop': () => {
        wanted = false
        problem = ''
        close()
        tell()
      },
      'dowding.state': () => state(),
      'dowding.track': (p) => {
        target = p.target
        lastSent = ''
        const t = target && 'tick' in target ? ticks.get(target.tick) : undefined
        if (t) output({ lat: t.lat, lng: t.lon, alt: t.hae })
        tell()
      },
      'dowding.pointAt': (p) => {
        lastSent = ''
        output(p)
      },
      'dowding.trackerConnect': async (p) => {
        if (tracker) throw new LinkError('The antenna tracker is connected already')
        trackerProblem = ''
        const link = new Link({ id: 'dowding-tracker', label: nameOf(p.to), kind: 'tracker', transport: openEndpoint(p.to as Endpoint), config: defaultLinkConfig() })
        try {
          // TP getHeartBeat
          const v = await link.connect(AbortSignal.timeout(TIMEOUT))
          tracker = { link, v, home: p.home, start: Date.now() }
          lastSent = ''
        } catch {
          await link.close()
          trackerProblem = 'Failed to detect antenna tracker'
          tell()
          throw new LinkError(trackerProblem)
        }
        tell()
      },
      'dowding.trackerStop': () => stopTracker(),
      'dowding.trackerHome': async (p, c) => {
        if (!tracker) throw new LinkError('Connect the antenna tracker first')
        const { link, v } = tracker
        tracker.home = p
        // ArduPilot AntennaTracker GCS_MAVLink: MISSION_WRITE_PARTIAL_LIST from 0 asks for item 0, which becomes its home
        link.send('MISSION_WRITE_PARTIAL_LIST', { target_system: v.sysid, target_component: v.compid, start_index: 0, end_index: 1, mission_type: 0 }, v)
        const ans = await setItem(link, v, { command: MAV_CMD.WAYPOINT, frame: MAV_FRAME.GLOBAL, p1: 0, p2: 0, p3: 0, p4: 0, lat: p.lat, lng: p.lng, alt: p.alt }, 0, 0, { int: v.missionInt, total: 1, signal: c.signal })
        if (ans !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED) throw new LinkError(`Failed to send home location: ${resultName(ans)}`)
        return resultName(ans)
      },
      'dowding.cotStart': async (p) => {
        if (cot) throw new LinkError('Cursor on Target is listening already')
        cotProblem = ''
        const t = openEndpoint(p.from as Endpoint), split = new CotSplitter(), text = new TextDecoder('latin1')
        const off = t.onData((d) => { for (const xml of split.push(text.decode(d, { stream: true }))) heard(cotTick(xml)) })
        const failed = (e: unknown) => {
          off()
          cotProblem = `Error Connecting: ${e instanceof Error ? e.message : String(e)}`
          tell()
          return new LinkError(cotProblem)
        }
        // a TCP host is open once a client comes; it listens meanwhile
        const opening = t.open()
        if (p.from.kind === 'tcplisten') opening.catch((e: unknown) => { if (cot?.close === stopCot) { cot = undefined; failed(e) } })
        else await opening.catch((e: unknown) => { throw failed(e) })
        const stopCot = async () => { off(); await t.close() }
        cot = { name: nameOf(p.from as Endpoint), close: stopCot }
        tell()
      },
      'dowding.cotStop': async () => {
        const c = cot
        cot = undefined
        tell()
        await c?.close()
      },
    },
    async stop() {
      wanted = false
      clearInterval(timer)
      close()
      await stopTracker()
      await cot?.close()
    },
  }
}
export const dowding = dowdingWith()
