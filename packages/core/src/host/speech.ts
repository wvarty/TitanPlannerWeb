/** Decides what is said out loud. Ports the speech of TP MainV2.cs (SerialReader, ADSBRunner) and Utilities/Speech.cs. */
import { speechDefaults, speechMethods } from '../api/speech.ts'
import type { Link, Vehicle } from '../link/index.ts'
import { MAV_AUTOPILOT, MAV_TYPE } from '../mavlink/generated/enums.ts'
import { aboveHome } from '../state/current-state.ts'
import { bearing, distance, type LatLngAlt } from '../state/geo.ts'
import { speechConversion } from '../state/speech.ts'
import { displayUnits } from '../util/units.ts'
import type { FeatureFactory } from './feature.ts'

/** Words the voices read as letters, or letters they read as words. TP Speech.cs SpeakAsync. */
export function spoken(text: string): string {
  return text
    .replace(/\bPreArm\b/gi, 'Pre Arm').replace(/\bdist\b/gi, 'distance').replace(/\bNAV\b/gi, 'Navigation')
    .replace(/\b([0-9]+)m\b/gi, '$1 meters').replace(/\b([0-9]+)ft\b/gi, '$1 feet').replace(/\b([0-9]+)\s?baud\b/gi, '$1 baudrate')
    .replace(/\bq((?!u)[a-z]+)/gi, 'q $1')
}

/** What to say of the closest aircraft, if any is near: where it is, and the way to avoid it once it is close. TP MainV2.cs ADSBRunner. */
export function trafficCallout(us: LatLngAlt & { yaw: number }, others: Iterable<LatLngAlt>): string | undefined {
  let closest: { t: LatLngAlt; d: number } | undefined
  for (const t of others) {
    const d = distance(us, t)
    if (d < 10_000 && (!closest || d < closest.d)) closest = { t, d }
  }
  if (!closest || Math.abs(closest.t.alt - us.alt) >= 1000) return undefined
  const high = closest.t.alt > us.alt
  const clock = Math.round(((bearing(us, closest.t) - us.yaw + 720) % 360) / 30) % 12 || 12
  const where = `${clock} O'Clock ${high ? 'high' : 'low'}`
  const action = high ? 'descend' : 'climb'
  if (closest.d < 1000) return `${action} NOW! ${action} NOW! Traffic ${where}`
  return closest.d < 5000 ? `Traffic Close! ${where}; ${action};` : `Traffic; ${where};`
}

/** What each vehicle was, so that a change is told from the first sight of it. */
interface Was { armed: boolean; high: string; highest: number; said: { text: string; at: number } }

const TICK = 200
const ALTITUDE_AGAIN = 1000
const TRAFFIC_KEPT = 30_000

export const speech: FeatureFactory<typeof speechMethods> = (ctx) => {
  const config = { ...speechDefaults }
  const was = new WeakMap<Vehicle, Was>()
  const traffic = new Map<string, LatLngAlt & { at: number }>()
  // when each was last said, by the wall clock
  let custom = Date.now(), battery = 0, slow = Date.now(), low = 0, noData = 0, aircraft = 0

  const of = (v: Vehicle): Was => {
    let w = was.get(v)
    if (!w) was.set(v, (w = { armed: v.state.armed, high: v.state.messageHigh, highest: 0, said: { text: '', at: 0 } }))
    return w
  }
  const selected = (): Vehicle | undefined => ctx.selected()?.[1]
  const allowed = (v: Vehicle | undefined) => config.speechenable && (!config.speech_armed_only || !!v?.state.armed || !!selected()?.state.armed)
  /** `key`: one that would only say the same again later. */
  const say = (v: Vehicle | undefined, text: string, key?: string) => {
    if (text.trim()) ctx.emit('say', { text: spoken(text), key, vehicle: v?.key })
  }
  const words = (v: Vehicle, text: string) => speechConversion(v.state, text)

  const apply = (link: Link, v: Vehicle) => {
    const o = v.state.options
    const it = v === selected()
    o.units = displayUnits(config)
    o.speechenable = config.speechenable
    o.speech_armed_only = config.speech_armed_only
    // each link has a vehicle selected; its modes and waypoints are said for the one the interface shows
    o.speechmodeenabled = config.speechmodeenabled && it
    o.speechmode = config.speechmode
    o.speechwaypointenabled = config.speechwaypointenabled && it
    o.speechwaypoint = config.speechwaypoint
    o.speak ??= (text) => {
      if (!link.isOpen || !allowed(v)) return
      of(v).said = { text, at: Date.now() }
      say(v, text)
    }
  }
  const everyVehicle = (f: (link: Link, v: Vehicle) => void) => {
    for (const link of ctx.links()) for (const v of link.vehicles.values()) f(link, v)
  }
  ctx.onLink((link) => {
    const offs = [
      link.onVehicle((v) => apply(link, v)),
      link.onFrame(({ frame }) => {
        if (!frame.is('ADSB_VEHICLE')) return
        const { ICAO_address, lat, lon, altitude } = frame.data
        traffic.set(ICAO_address.toString(16).toUpperCase(), { lat: lat / 1e7, lng: lon / 1e7, alt: altitude / 1000, at: Date.now() })
      }),
    ]
    return () => {
      offs.forEach((f) => f())
      ctx.emit('hush', {})
    }
  })

  function tick(): void {
    const at = ctx.selected()
    everyVehicle((link, v) => {
      apply(link, v)
      // what happens to the others is not news when they are selected later
      if (v !== at?.[1]) Object.assign(of(v), { armed: v.state.armed, high: v.state.messageHigh, highest: v.state.armed ? Math.max(of(v).highest, aboveHome(v.state)) : 0 })
    })
    if (!at?.[0].isOpen) return
    const [link, v] = at
    const cs = v.state
    const w = of(v)
    const now = Date.now()
    const on = allowed(v)

    if (w.armed !== cs.armed) {
      w.armed = cs.armed
      w.highest = aboveHome(cs)
      // the disarming is said too with "only when armed": it was armed until now
      if (config.speechenable && config.speecharmenabled && v.apname !== MAV_AUTOPILOT.INVALID && v.aptype !== MAV_TYPE.GIMBAL) say(v, words(v, cs.armed ? config.speecharm : config.speechdisarm))
    }

    if (on && now - custom > 30_000) {
      custom = now
      if (config.speechcustomenabled) say(v, words(v, config.speechcustom), 'custom')
    }
    const flat = cs.battery_voltage <= config.speechbatteryvolt || (cs.battery_remaining < config.speechbatterypercent && cs.battery_remaining !== 0)
    if (on && config.speechbatteryenabled && cs.battery_voltage >= 5 && flat && now - battery > 30_000) {
      battery = now
      say(v, words(v, config.speechbattery), 'battery')
    }

    if (!on || !config.speechlowspeedenabled || !cs.armed) slow = now
    else if (now - slow > 10_000) {
      slow = now
      if (cs.airspeed < config.speechlowairspeedtrigger) say(v, words(v, config.speechlowairspeed), 'speed')
      else if (cs.groundspeed < config.speechlowgroundspeedtrigger) say(v, words(v, config.speechlowgroundspeed), 'speed')
    }

    // low again after having been higher, so not on the way up; above home, also while Alt AMSL shows another height
    const height = aboveHome(cs)
    w.highest = Math.max(w.highest, height)
    if (on && config.speechaltenabled && cs.armed && height !== 0 && height <= config.speechaltheight && w.highest > config.speechaltheight && now - low > ALTITUDE_AGAIN) {
      low = now
      say(v, words(v, config.speechalt), 'altitude')
    }

    const silent = now - v.lastValidPacket
    if (!link.playback && v.lastValidPacket > 0 && silent > 3000 && now - link.connectedAt > 30_000 && now - noData > 5000 && cs.armed) {
      noData = now
      const text = `WARNING No Data for ${Math.floor(silent / 1000)} Seconds`
      cs.messageHigh = w.high = text
      if (on) say(v, text, 'nodata')
    }

    // the HUD's warning, such as a failsafe, unless it is a status text that has been said as it came
    const high = cs.messageHigh
    if (high !== w.high) {
      w.high = high
      let heard = false
      for (const o of link.vehicles.values()) {
        const s = was.get(o)?.said
        if (s && now - s.at < 10_000 && (s.text === high || high === `${o.compid} : ${s.text}`)) heard = true
      }
      if (on && !heard && high && !/^(\d+ : )?(PX4v2 |PreArm:)/.test(high)) say(v, high)
    }

    for (const [id, t] of traffic) if (now - t.at > TRAFFIC_KEPT) traffic.delete(id)
    if (on && config.speechadsbenabled && now - aircraft > 5000 && traffic.size && (cs.lat || cs.lng)) {
      const text = trafficCallout({ lat: cs.lat, lng: cs.lng, alt: cs.altasl, yaw: cs.yaw }, traffic.values())
      if (text !== undefined) {
        aircraft = now
        say(v, text, 'traffic')
      }
    }
  }
  const timer = setInterval(tick, TICK)
  return {
    handlers: {
      'speech.configure': (c) => {
        for (const [k, x] of Object.entries(c)) if (x !== undefined) Object.assign(config, { [k]: x })
        if (c.speechenable === false) ctx.emit('hush', {})
        everyVehicle(apply)
      },
      'speech.preview': ({ text }) => {
        const v = selected()
        return spoken(v ? words(v, text) : text)
      },
      'speech.traffic': (t) => {
        for (const { id, ...a } of t.aircraft) traffic.set(id, { ...a, at: Date.now() })
      },
    },
    stop: () => clearInterval(timer),
  }
}
