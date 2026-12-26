/** ADS-B: a web service, a receiver on the network or on this computer, and the vehicle's own. TP ExtLibs/Utilities/adsb.cs, MainV2.cs ADSBRunner. */
import { connect } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { apiFor, AdsbStream, adsbMessage, isApi, migrateServer, nextDelay, nextRadius, readApi, START_RADIUS, Traffic, USER_AGENT, type PlaneSource } from '@tgcs/core/outputs/adsb/index.ts'
import type { trafficMethods, TrafficState } from '@tgcs/core/api/traffic.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { netError } from '@tgcs/transports/base.ts'

/** Where programs such as dump1090 and RTL1090 offer theirs */
const LOCAL_PORTS = [30003, 30002, 31004, 31001, 47806]
const LOCAL_PAUSE = 2500, CONNECT = 5000, SILENT = 10_000
interface Config { on: boolean; server: string; port: number }
export interface TrafficOptions { localPorts?: readonly number[]; every?: number }

export const trafficWith = (o: TrafficOptions = {}): FeatureFactory<Pick<typeof trafficMethods, 'traffic.configure' | 'traffic.center' | 'traffic.state'>> => (ctx) => {
  const traffic = new Traffic()
  let config: Config = { on: false, server: '', port: 30003 }
  let run = new AbortController()
  let center: { lat: number; lng: number } | undefined
  let api = { status: '', failed: false }
  const receivers = new Set<string>()
  let told = ''
  let turn = 0

  const where = () => {
    const at = ctx.selected()?.[1].state
    return at && (at.lat !== 0 || at.lng !== 0) ? { lat: at.lat, lng: at.lng } : center
  }
  const state = (): TrafficState => ({
    on: config.on, planes: traffic.list(), failed: api.failed,
    status: [api.status, ...receivers].filter(Boolean).join('; '),
  })

  async function service(server: string, signal: AbortSignal): Promise<void> {
    const host = new URL(server).host
    let wait = 0, radius = START_RADIUS
    while (!signal.aborted) {
      const at = where()
      if (!at) {
        api = { status: 'Waiting for the map or a vehicle to say where to look', failed: false }
        await delay(500, undefined, { signal })
        continue
      }
      const { url, delay: base } = apiFor(server, at.lat, at.lng, radius)
      wait ||= base
      try {
        const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
        wait = nextDelay(base, wait, r.status, r.headers.get('retry-after'))
        if (!r.ok) throw new Error(r.status === 429 ? `${host} was asked too often, and is asked less for a while` : `${host} answered ${r.status}`)
        const planes = readApi(await r.json(), Date.now())
        if (signal.aborted) return
        for (const p of planes) traffic.apply(p, 'api', Date.now())
        radius = nextRadius(radius, planes.length)
        api = { status: `Live data from ${host}`, failed: false }
      } catch (e) {
        if (signal.aborted) return
        if (wait === base) wait = nextDelay(base, wait, 0)
        const { name, message, cause } = e as Error
        api = { status: name === 'TimeoutError' ? `${host} didn’t answer` : message === 'fetch failed' ? netError(cause, host).message : name === 'SyntaxError' ? `${host} didn’t answer with aircraft` : message, failed: true }
      }
      await delay(wait, undefined, { signal })
    }
  }

  /** Reads one until it ends or is silent; resolves with whether it was there. */
  const receive = (host: string, port: number, source: PlaneSource, timeout: number, signal: AbortSignal, opened: () => void) => new Promise<Error | undefined>((resolve) => {
    const stream = new AdsbStream()
    const socket = connect({ host, port })
    let error: Error | undefined, up = false
    const stop = () => { socket.destroy() }
    signal.addEventListener('abort', stop, { once: true })
    socket.setTimeout(timeout, () => {
      error = new Error(up ? `${host} port ${port} has gone quiet` : `${host} port ${port} didn’t answer`)
      stop()
    })
    socket.on('connect', () => {
      up = true
      socket.setTimeout(SILENT)
      opened()
    })
    socket.on('data', (d) => { for (const p of stream.push(d, Date.now())) traffic.apply(p, source, Date.now()) })
    socket.on('error', (e) => { error ??= netError(e, `${host} port ${port}`) })
    socket.on('close', () => {
      signal.removeEventListener('abort', stop)
      resolve(error)
    })
  })
  async function receiver(host: string, port: number, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      if (!api.failed) api = { status: `Connecting to ${host} port ${port}`, failed: false }
      const error = await receive(host, port, 'receiver', CONNECT, signal, () => { api = { status: `Connected to the receiver at ${host} port ${port}`, failed: false } })
      api = { status: error?.message ?? `${host} port ${port} closed the connection`, failed: true }
      await delay(LOCAL_PAUSE, undefined, { signal })
    }
  }
  async function local(port: number, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const name = `A receiver on this computer, port ${port}`
      await receive('127.0.0.1', port, 'receiver', 500, signal, () => receivers.add(name))
      receivers.delete(name)
      await delay(LOCAL_PAUSE, undefined, { signal })
    }
  }

  function second(): void {
    const now = Date.now()
    traffic.expire(now)
    if (config.on) {
      const here = ctx.selected()
      if (here && !here[0].playback && !here[0].readOnly) {
        const [link, v] = here
        const near = v.state.lat || v.state.lng ? traffic.toVehicle(v.state, now) : []
        const plane = near[turn++ % (near.length || 1)]
        if (plane) link.send('ADSB_VEHICLE', adsbMessage(plane, now), v)
      }
    }
    const s = state()
    const key = `${s.on} ${s.status} ${s.planes.length}`
    if (s.planes.length || key !== told) ctx.emit('traffic', s)
    told = key
  }
  const timer = setInterval(second, o.every ?? 1000)

  ctx.onLink((link) => link.onFrame(({ frame }) => {
    if (frame.is('ADSB_VEHICLE')) traffic.vehicle(frame.data, Date.now())
    else if (frame.is('COLLISION')) traffic.collision(frame.data.id, frame.data.threat_level as 0 | 1 | 2, Date.now())
  }))

  const start = () => {
    run.abort()
    run = new AbortController()
    receivers.clear()
    api = { status: '', failed: false }
    if (!config.on) return
    const { signal } = run
    const quiet = (p: Promise<void>) => { p.catch((e: unknown) => { if (!signal.aborted) console.error('ADS-B', e) }) }
    const server = (migrateServer(config.server) ?? '').trim()
    if (isApi(server)) quiet(service(server, signal))
    else if (server) quiet(receiver(server, config.port, signal))
    for (const port of o.localPorts ?? LOCAL_PORTS) if (isApi(server) || !/^(localhost|127\.0\.0\.1)$/i.test(server) || port !== config.port) quiet(local(port, signal))
  }
  return {
    handlers: {
      'traffic.configure': (c) => {
        if (c.on === config.on && c.server === config.server && c.port === config.port) return
        config = c
        start()
      },
      'traffic.center': (p) => { center = p },
      'traffic.state': () => state(),
    },
    stop: () => {
      clearInterval(timer)
      run.abort()
    },
  }
}
/** For the web server's /adsb */
let shown: () => unknown = () => []
export const aircraft = (): unknown => shown()
export const traffic: ReturnType<typeof trafficWith> = (ctx) => {
  const f = trafficWith()(ctx)
  shown = () => ctx && (f.handlers['traffic.state'] as () => TrafficState)().planes
  return f
}
