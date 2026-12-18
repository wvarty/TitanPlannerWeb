/** Tells of each flight that ended, with what there is to say of it. TP Utilities/FlightTracking.cs. */
import type { FlightEnded } from '../api/fly-extras.ts'
import type { Link, Vehicle } from '../link/index.ts'
import { alert, classify, firmwareName, firmwareVersion } from '../state/flight-info.ts'
import type { FlightProperties, FlightRecord } from '../state/flight-record.ts'
import type { FeatureFactory } from './feature.ts'

const MIN_TIME = 60, MIN_DISTANCE = 100
/** a vehicle heard on two links ends its flight on each: within this, it is the same flight */
const SAME_FLIGHT = 10_000
const MAX_PATH = 1000
const METERS = 111_320

/** TP WorthShowing */
export const worthShowing = (p: FlightProperties): boolean => Number(p['armed_time_s'] ?? 0) >= MIN_TIME && Number(p['distance_m'] ?? 0) >= MIN_DISTANCE

/** The way flown, with fewer points the longer it gets. */
export class Path {
  points: { lat: number; lng: number }[] = []
  #apart = 3
  add(lat: number, lng: number): void {
    if (lat === 0 && lng === 0) return
    const last = this.points.at(-1)
    if (last && Math.hypot(lat - last.lat, (lng - last.lng) * Math.cos((lat * Math.PI) / 180)) * METERS < this.#apart) return
    this.points.push({ lat, lng })
    if (this.points.length < MAX_PATH) return
    this.#apart *= 2
    this.points = this.points.filter((_, i) => i % 2 === 0)
  }
}
interface Going { record: FlightRecord; path: Path; modes: { mode: string; seconds: number }[]; at: number }

export const flights: FeatureFactory<Record<never, never>> = (ctx) => {
  const going = new Map<Vehicle, Going>()
  const ended = new Map<string, { v: Vehicle; time: number }>()
  /** every second, and at the end */
  const sample = (v: Vehicle, g: Going) => {
    const cs = v.state, now = v.now()
    g.path.add(cs.lat, cs.lng)
    const last = g.modes.at(-1)
    if (last) last.seconds += Math.max(0, now - g.at) / 1000
    g.at = now
    if (last?.mode !== cs.mode && cs.mode) g.modes.push({ mode: cs.mode, seconds: 0 })
  }
  const timer = setInterval(() => going.forEach((g, v) => sample(v, g)), 1000)

  const end = (link: Link, v: Vehicle, record: FlightRecord, reason: string) => {
    const g = going.get(v)
    going.delete(v)
    if (link.playback) return
    const key = `${v.sysid}/${v.compid}`, last = ended.get(key), wall = Date.now()
    if (last && last.v !== v && wall - last.time < SAME_FLIGHT) return
    ended.set(key, { v, time: wall })
    if (g) sample(v, g)

    const now = v.now()
    const summary = record.summary(reason)
    const alerts: FlightEnded['alerts'] = []
    for (const m of v.messages) {
      const name = m.time >= record.start ? alert(m.text) : null
      if (name && !alerts.some((a) => a.name === name)) alerts.push({ name, time: m.time })
    }
    const vehicles = new Set(ctx.links().filter((l) => l.isOpen && !l.playback).flatMap((l) => [...l.vehicles.values()]).filter((o) => classify(o.aptype) !== 'None').map((o) => `${o.sysid}/${o.compid}`))
    const number = firmwareVersion(v.state.version, v.versionString)
    ctx.emit('flightEnded', {
      vehicle: v.key, sysid: v.sysid, kind: record.vehicle, version: `${firmwareName(v.apname, record.vehicle)}${number ? ` V${number}` : ''}`, several: vehicles.size > 1,
      start: record.start, end: now, reason, worthShowing: reason === 'disarmed' && worthShowing(summary), summary,
      modes: g?.modes.filter((m) => m.seconds >= 0.5) ?? [], alerts, path: g?.path.points ?? [],
    })
  }
  ctx.onLink((link) => {
    const followed = new Set<Vehicle>()
    const offs = [link.onVehicle((v) => {
      if (followed.has(v)) return
      followed.add(v)
      const start = (record: FlightRecord) => {
        const g: Going = { record, path: new Path(), modes: [], at: v.now() }
        going.set(v, g)
        sample(v, g)
      }
      offs.push(v.state.onFlightStarted(start), v.state.onFlightEnded(({ flight, reason }) => end(link, v, flight, reason)))
      const flight = v.state.getFlight()
      if (flight) start(flight)
    })]
    return () => {
      offs.forEach((f) => f())
      for (const v of followed) going.delete(v)
    }
  })
  return { handlers: {}, stop: () => clearInterval(timer) }
}
