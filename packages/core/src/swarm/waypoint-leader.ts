/**
 * A swarm that flies a mission ahead of somebody on the ground, as fast as they go. One vehicle, the ground master, is with
 * them; another, the air master, has the mission, and the rest fly behind it. TP Swarm/WaypointLeader/DroneGroup.cs.
 */
import { wrap180 } from '../camera/rotation.ts'
import { distanceOf, newpos, type LatLngAlt } from '../mission/geodesy.ts'
import { heightFor, placed, STOPPED, SwarmEnd, type Craft, type CraftState } from './craft.ts'
import { missionPath, offPath, placesInV, placesOn } from './path.ts'

export const PHASES = ['idle', 'takeoff', 'flytouser', 'followuser', 'RTH', 'LandAlt', 'Land'] as const
export type Phase = (typeof PHASES)[number]
export interface WaypointOptions {
  /** meters between two on the path */
  separation: number
  /** meters the air master is ahead of the ground master */
  lead: number
  /** the swarm returns when the ground master is this far off the path */
  offPath: number
  takeoffSeparation: number
  v: boolean
  altInterleave: boolean
  /** m/s/s while it follows */
  accel: number
}
export const waypointDefaults: WaypointOptions = { separation: 5, lead: 20, offPath: 10, takeoffSeparation: 2, v: false, altInterleave: false, accel: 1 }

const SLOW_ACCEL = 1
/** Steps, a tenth of a second or more each: heartbeats come once a second, and one or two may be lost. */
const HEARD_WITHIN = 50
export class WaypointLeader {
  phase: Phase = 'idle'
  options: WaypointOptions
  /** what it wrote to the vehicles, and what was there before */
  readonly written: string[] = []
  path: LatLngAlt[] = []
  readonly targets = new Map<string, LatLngAlt>()
  readonly #ground: Craft
  readonly #air: Craft
  /** the air master first */
  readonly #flying: readonly Craft[]
  /** those told to take off: for how many steps it hasn't been heard armed and in Guided; undefined once it was */
  readonly #tookOff = new Map<string, number | undefined>()
  readonly #sleep: (ms: number) => Promise<void>
  #missionKey = ''

  constructor(o: { ground: Craft; air: Craft; others: readonly Craft[]; options: WaypointOptions; sleep: (ms: number) => Promise<void> }) {
    this.#ground = o.ground
    this.#air = o.air
    this.#flying = [o.air, ...o.others]
    this.options = o.options
    this.#sleep = o.sleep
  }
  /** Ten times a second. Throws a SwarmEnd with what to tell the user. */
  async step(): Promise<void> {
    if (this.#keepApart()) return
    const items = this.#air.mission()
    const key = JSON.stringify(items)
    if (key !== this.#missionKey) {
      this.#missionKey = key
      this.path = missionPath(items)
    }
    if (!this.path.length) throw new SwarmEnd(`${this.#air.name} has no mission: write the path to the air master first.`)
    switch (this.phase) {
      case 'idle': return this.#prepare()
      case 'takeoff': return this.#takeoff()
      case 'flytouser': return this.#flyToUser()
      case 'followuser': return this.#followUser()
      case 'RTH': return this.#return()
      case 'LandAlt': return this.#spread()
      case 'Land': return this.#land()
    }
  }
  #send(c: Craft, p: LatLngAlt, velocity = STOPPED): void {
    this.targets.set(c.key, p)
    // the path's heights are above the air master's home
    c.goTo({ ...p, alt: heightFor(p.alt, this.#air.now, c.now) }, velocity)
  }
  /** its height on the path's scale */
  #alt = (c: Craft) => heightFor(c.now.alt, c.now, this.#air.now)

  /** True when two came too close, and were told to make way; nothing else is sent then. */
  #keepApart(): boolean {
    const { separation, takeoffSeparation } = this.options
    const armed = this.#flying.filter((c) => c.now.armed)
    const ahead = (s: CraftState) => newpos(s, (Math.atan2(s.vy, s.vx) * 180) / Math.PI, Math.hypot(s.vx, s.vy, s.vz))
    const stop = (c: Craft, up = 0) => this.#send(c, { lat: c.now.lat, lng: c.now.lng, alt: this.#alt(c) + up })
    for (const [i, a] of armed.entries())
      for (const b of armed.slice(i + 1)) {
        const level = Math.abs(this.#alt(a) - this.#alt(b)) < 1
        if (!level) continue
        if (distanceOf(a.now, b.now) < separation / 2) {
          stop(this.#alt(a) > this.#alt(b) ? a : b, takeoffSeparation)
          return true
        }
        if (distanceOf(ahead(a.now), ahead(b.now)) >= separation / 2) continue
        const turn = Math.abs(wrap180(((Math.atan2(a.now.vy, a.now.vx) - Math.atan2(b.now.vy, b.now.vx)) * 180) / Math.PI))
        if (turn < 45 && a.now.groundspeed > 0.5) {
          stop(a)
          return true
        }
        if (turn > 135) {
          stop(a, takeoffSeparation)
          stop(b)
          return true
        }
      }
    return false
  }
  async #set(c: Craft, names: readonly [name: string, value: number][]): Promise<void> {
    for (const [name, value] of names) {
      const was = c.param(name)
      if (was === undefined) continue
      if (Math.abs(was - value) < 1e-4) return
      const refused = await c.setParam(name, value)
      if (refused) throw new SwarmEnd(`${c.name} did not take ${name}: ${refused}`)
      this.written.push(`${c.name}: ${name} ${value}, was ${was}`)
      return
    }
  }
  /** cm/s/s before ArduPilot 4.7, m/s/s since */
  #accel = (c: Craft, value: number) => this.#set(c, [['WPNAV_ACCEL', value * 100], ['WP_ACC', value]])

  async #prepare(): Promise<void> {
    for (const c of [this.#ground, ...this.#flying]) c.positions(5)
    for (const c of this.#flying) {
      // they return at the height they have, which keeps them apart
      await this.#set(c, [['RTL_ALT', 0], ['RTL_ALT_M', 0]])
      await this.#accel(c, SLOW_ACCEL)
    }
    this.phase = 'takeoff'
  }
  async #takeoff(): Promise<void> {
    const { separation, takeoffSeparation } = this.options
    const home = placed(this.#air.now.home) ? this.#air.now.home : this.#air.now
    const places = placesOn(this.path, home, (this.#flying.length + 1) * separation, separation, this.#flying.length)
    if (places.length < this.#flying.length) throw new SwarmEnd('The path is too short for this many vehicles at this separation.')
    // three at a time, each at a height of its own
    for (const [i, c] of this.#flying.entries()) {
      const target = { ...places[i]!, alt: places[i]!.alt + takeoffSeparation * (i % 3) }
      this.targets.set(c.key, target)
      const guided = c.now.mode.toLowerCase() === 'guided'
      if (this.#tookOff.has(c.key)) {
        const unheard = this.#tookOff.get(c.key)
        if (unheard === undefined) {
          // one that is disarmed again has landed or crashed, and another mode is somebody's choice: it isn't sent up again
          if (!guided) throw new SwarmEnd(`${c.name} left Guided while taking off.`)
          if (!c.now.armed) throw new SwarmEnd(`${c.name} disarmed while taking off.`)
        } else if (guided && c.now.armed) this.#tookOff.set(c.key, undefined)
        else {
          // it took the commands; the heartbeat that shows it is still to come
          if (unheard >= HEARD_WITHIN) throw new SwarmEnd(`${c.name} was not heard armed and in Guided after its takeoff.`)
          this.#tookOff.set(c.key, unheard + 1)
          continue
        }
      } else {
        if (!guided) this.#check(c, 'Guided', await c.setMode('GUIDED'))
        if (!c.now.armed) this.#check(c, 'Arm', await c.arm())
      }
      if (this.#alt(c) < target.alt - 0.5) {
        if (!this.#tookOff.has(c.key)) {
          this.#check(c, 'Takeoff', await c.takeoff(heightFor(target.alt, this.#air.now, c.now)))
          this.#tookOff.set(c.key, 0)
        }
        continue
      }
      this.#send(c, target)
      if (distanceOf(target, c.now) > separation && i % 3 === 2) return
    }
    if (this.#flying.every((c) => this.#alt(c) >= this.targets.get(c.key)!.alt - 0.5 && distanceOf(this.targets.get(c.key)!, c.now) <= separation)) this.phase = 'flytouser'
  }
  #check(c: Craft, what: string, refused: string | undefined): void {
    if (refused) throw new SwarmEnd(`${c.name}: ${what}: ${refused}`)
  }
  #fly(places: readonly LatLngAlt[], velocity = STOPPED): void {
    const { altInterleave, takeoffSeparation } = this.options
    for (const [i, p] of places.slice(0, this.#flying.length).entries()) this.#send(this.#flying[i]!, altInterleave ? { ...p, alt: p.alt + takeoffSeparation * (i % 2) } : p, velocity)
  }
  async #flyToUser(): Promise<void> {
    const { separation, lead, accel } = this.options
    const places = placesOn(this.path, this.#air.now, separation, separation)
    if (!places.length) {
      if (distanceOf(this.path.at(-1)!, this.#air.now) < separation) this.phase = 'RTH'
      return
    }
    this.#fly(places)
    const [first] = placesOn(this.path, this.#ground.now, lead, separation)
    if (!first || distanceOf(this.#air.now, first) >= separation) return
    for (const c of this.#flying) await this.#accel(c, accel)
    this.phase = 'followuser'
  }
  #followUser(): Promise<void> {
    const { separation, lead, v, offPath: far } = this.options
    const at = this.#ground.now
    const waypoints = this.#air.mission().filter((w) => placed(w))
    // TP looked only while there was somewhere to fly to, so not at the path's end
    if (offPath(waypoints, at) > far) this.phase = 'RTH'
    const places = (v ? placesInV : placesOn)(this.path, at, lead, separation)
    this.#fly(places, { x: at.vx / 3, y: at.vy / 3, z: at.vz / 3 })
    return Promise.resolve()
  }
  async #return(): Promise<void> {
    const { separation } = this.options
    const places = placesOn(this.path, this.#air.now, separation, separation)
    if (!places.length) {
      if (distanceOf(this.#air.now, this.path.at(-1)!) < separation) this.phase = 'LandAlt'
      return
    }
    for (const c of this.#flying) await this.#accel(c, SLOW_ACCEL)
    this.#fly(places)
  }
  async #spread(): Promise<void> {
    for (const c of this.#flying) await this.#accel(c, SLOW_ACCEL)
    const targets = this.#flying.map((c, i) => {
      const p = this.targets.get(c.key) ?? { lat: c.now.lat, lng: c.now.lng, alt: this.#alt(c) }
      return { ...p, alt: p.alt + this.options.takeoffSeparation * i }
    })
    for (const [i, c] of this.#flying.entries()) {
      while (c.now.armed && this.#alt(c) < targets[i]!.alt - 0.5) {
        for (const [k, o] of this.#flying.entries()) if (k >= i && o.now.armed) this.#send(o, targets[k]!)
        await this.#sleep(200)
      }
      if (c.now.armed) this.#check(c, 'RTL', await c.setMode('RTL'))
    }
    this.phase = 'Land'
  }
  async #land(): Promise<void> {
    const up = this.#flying.filter((c) => c.now.armed)
    if (!up.length) throw new SwarmEnd('All have landed.')
    for (const c of up) if (c.now.mode.toLowerCase() !== 'rtl') this.#check(c, 'RTL', await c.setMode('RTL'))
    await this.#sleep(1000)
  }
}
