import { describe, expect, it } from 'vitest'
import { eulerOf, RAD } from '../../src/camera/rotation.ts'
import { MAV_CMD } from '../../src/mavlink/index.ts'
import { bearingOf, distanceOf, gpsOffset, newpos, type LatLngAlt } from '../../src/mission/geodesy.ts'
import type { MissionItem } from '../../src/mission/item.ts'
import { SwarmEnd, type Craft, type CraftState, type Velocity } from '../../src/swarm/craft.ts'
import { freeOffset, fromEuler312, offsetOf, Pid, PlaneStation, sharedPlace, stationOf } from '../../src/swarm/formation.ts'
import { missionPath, offPath, placesInV, placesOn, Trail } from '../../src/swarm/path.ts'
import { runFollowPath, runFormation, runWaypointLeader, type SwarmStatus } from '../../src/swarm/run.ts'
import { dronesOf, placesOf, readSequence, withDrones, writeSequence } from '../../src/swarm/sequence.ts'
import { WaypointLeader, waypointDefaults } from '../../src/swarm/waypoint-leader.ts'

const home = { lat: -35.363, lng: 149.165, alt: 584 }
const state = (s: Partial<CraftState> = {}): CraftState => ({ lat: home.lat, lng: home.lng, alt: 0, home, yaw: 0, radius: 0, groundspeed: 0, vx: 0, vy: 0, vz: 0, armed: false, mode: 'STABILIZE', ...s })

/** A copter that does what it is told at up to 5 m/s; time is the test's. */
class Sim implements Craft {
  readonly name: string
  readonly plane = false
  now: CraftState
  quiet = 0
  params: Record<string, number> = { RTL_ALT: 1500, WPNAV_ACCEL: 250 }
  items: MissionItem[] = []
  log: string[] = []
  target: LatLngAlt | undefined
  refuse = ''
  /** seconds until its heartbeat shows a mode or that it is armed */
  late = 0
  #due: { left: number; change: Partial<CraftState> }[] = []
  #show(change: Partial<CraftState>) {
    if (this.late) this.#due.push({ left: this.late, change })
    else Object.assign(this.now, change)
  }
  readonly key: string
  constructor(key: string, s: Partial<CraftState> = {}) {
    this.key = key
    this.name = `Vehicle ${key}`
    this.now = state(s)
  }
  silent = () => this.quiet
  positions = () => undefined
  goTo(p: LatLngAlt, _: Velocity) { if (this.now.mode === 'GUIDED' && this.now.armed) this.target = p }
  waypoint(p: LatLngAlt) {
    if (!this.refuse) this.now.mode = 'GUIDED'
    this.target = p
    this.log.push('waypoint')
    return Promise.resolve(this.refuse || undefined)
  }
  attitude = () => undefined
  face = () => undefined
  setMode(name: string) {
    this.log.push(name)
    this.#show({ mode: name })
    if (name === 'RTL') this.target = { ...this.now.home, alt: 0 }
    return Promise.resolve(undefined)
  }
  arm() {
    this.log.push('arm')
    if (this.refuse) return Promise.resolve(this.refuse)
    this.#show({ armed: true })
    return Promise.resolve(undefined)
  }
  takeoff(alt: number) {
    this.log.push(`takeoff ${alt}`)
    this.target = { lat: this.now.lat, lng: this.now.lng, alt }
    return Promise.resolve(undefined)
  }
  param = (name: string) => this.params[name]
  setParam(name: string, value: number) {
    this.params[name] = value
    return Promise.resolve(undefined)
  }
  mission = () => this.items
  fly(seconds: number) {
    for (const d of this.#due) if ((d.left -= seconds) <= 0) Object.assign(this.now, d.change)
    this.#due = this.#due.filter((d) => d.left > 0)
    const t = this.target
    if (!t || !this.now.armed) return
    const d = distanceOf(this.now, t), step = Math.min(d, 5 * seconds)
    if (d > 0) Object.assign(this.now, newpos({ lat: this.now.lat, lng: this.now.lng }, bearingOf(this.now, t), step))
    this.now.alt += Math.max(-3 * seconds, Math.min(3 * seconds, t.alt - this.now.alt))
    if (this.now.mode === 'RTL' && d < 0.5 && this.now.alt < 0.1) this.now.armed = false
  }
}
/** Runs a loop in simulated time: `each` is called for every tick with the time in seconds. */
function world(crafts: Sim[], each: (t: number, stop: AbortController) => void) {
  const stop = new AbortController()
  const said: SwarmStatus[] = []
  let t = 0
  return { said, port: {
    signal: stop.signal, say: (s: SwarmStatus) => said.push(s),
    async sleep(ms: number) {
      t += ms / 1000
      for (const c of crafts) c.fly(ms / 1000)
      each(t, stop)
      await Promise.resolve()
      stop.signal.throwIfAborted()
    },
  } }
}
const near = (a: LatLngAlt, b: LatLngAlt) => Math.hypot(distanceOf(a, b), a.alt - b.alt)

describe('formation', () => {
  it('puts a station to the right, ahead and above of the leader, whatever way it goes', () => {
    const me = state()
    for (const yaw of [0, 90, 215]) {
      const leader = state({ yaw, alt: 50 })
      const at = stationOf(leader, { x: 30, y: 40, z: 5 }, me)
      expect(distanceOf(leader, at)).toBeCloseTo(50, 0)
      expect((bearingOf(leader, at) - yaw + 360) % 360).toBeCloseTo(36.87, 0)
      expect(at.alt).toBe(55)
      const back = offsetOf(leader, state(at))
      expect(back.x).toBeCloseTo(30, 0)
      expect(back.y).toBeCloseTo(40, 0)
      expect(back.z).toBeCloseTo(5, 5)
    }
  })
  it("corrects for the follower's home being on other ground", () => {
    expect(stationOf(state({ alt: 50 }), { x: 10, y: 0, z: 0 }, state({ home: { ...home, alt: 600 } })).alt).toBe(34)
    expect(stationOf(state({ alt: 50 }), { x: 10, y: 0, z: 0 }, state({ home: { lat: 0, lng: 0, alt: 0 } })).alt).toBe(50)
  })
  it('gives a new follower a place of its own, and finds two in one place', () => {
    const a = freeOffset([]), b = freeOffset([a])
    expect([a, b]).toEqual([{ x: 10, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }])
    expect(sharedPlace([{ key: 'l', offset: { x: 0, y: 0, z: 0 } }, { key: 'a', offset: a }, { key: 'b', offset: b }])).toBeUndefined()
    expect(sharedPlace([{ key: 'l', offset: { x: 0, y: 0, z: 0 } }, { key: 'a', offset: { x: 1, y: 0, z: 0 } }])).toEqual(['l', 'a'])
  })
  it("is ArduPilot's PID: filtered input, bounded integral", () => {
    const pid = new Pid({ p: 2, i: 1, d: 0, imax: 0.3, hz: 20, dt: 0.1 })
    expect(pid.next(1)).toBeCloseTo(2.1)
    for (let i = 0; i < 9; i++) pid.next(1)
    expect(pid.next(1)).toBeCloseTo(2.3)
    expect(pid.next(1, true)).toBeCloseTo(2)
  })
  it('turns roll, pitch and yaw into the quaternion of a 312 rotation', () => {
    const { roll, yaw } = eulerOf(fromEuler312(20 * RAD, 0, 30 * RAD))
    expect([roll / RAD, yaw / RAD]).toEqual([expect.closeTo(20), expect.closeTo(30)])
    expect(eulerOf(fromEuler312(0, 10 * RAD, 0)).pitch / RAD).toBeCloseTo(10)
  })
  describe('a plane', () => {
    const leader = state({ alt: 100, groundspeed: 20, radius: 1e6 })
    const offset = { x: 0, y: -40, z: 0 }
    const from = (east: number, north: number, s: Partial<CraftState> = {}) => state({ ...gpsOffset({ lat: leader.lat, lng: leader.lng }, east, north), alt: 100, groundspeed: 20, ...s })
    const fly = (me: CraftState) => new PlaneStation().next(me, stationOf(leader, offset, me), leader, offset)
    it('banks and climbs to its station, with more thrust the further it is behind', () => {
      const left = fly(from(-60, -100, { alt: 90 }))
      expect(left.roll).toBeGreaterThan(5)
      expect(left.pitch).toBeGreaterThan(5)
      expect(fly(from(60, -100)).roll).toBeLessThan(-5)
      expect(fly(from(0, -130)).thrust).toBeGreaterThan(fly(from(0, -70)).thrust)
    })
    it('takes the least thrust once it has passed its station', () => expect(fly(from(0, 30)).thrust).toBe(0.1))
    it('never banks past 80 degrees, as TP could', () => {
      const a = new PlaneStation().next(from(-60, -100, { groundspeed: 90 }), stationOf(leader, offset, leader), state({ ...leader, radius: 10 }), offset)
      expect(Math.abs(a.roll)).toBeLessThanOrEqual(80)
    })
  })
  it('flies copters to their stations, follows a change of them, and ends when nothing is heard of the leader', async () => {
    const leader = new Sim('1', { alt: 20, armed: true })
    const a = new Sim('2', { armed: true, mode: 'GUIDED', ...newpos(home, 200, 30), alt: 20 })
    const quiet = new Sim('3')
    quiet.quiet = 9000
    const offsets = new Map([['2', { x: 10, y: 0, z: 0 }], ['3', { x: 20, y: 0, z: 0 }]])
    const { said, port } = world([leader, a], (t) => {
      Object.assign(leader.now, newpos({ lat: leader.now.lat, lng: leader.now.lng }, 90, 0.2), { yaw: 90 })
      if (Math.abs(t - 20) < 0.01) {
        expect(near(a.now, stationOf(leader.now, { x: 10, y: 0, z: 0 }, a.now))).toBeLessThan(1)
        offsets.set('2', { x: 0, y: -15, z: 4 })
      }
      if (t > 40) leader.quiet = 5001
    })
    await expect(runFormation(leader, [a, quiet], offsets, port)).rejects.toThrow(/Nothing was heard of the leader, Vehicle 1/)
    expect(near(a.now, stationOf(leader.now, { x: 0, y: -15, z: 4 }, a.now))).toBeLessThan(1)
    expect(said.at(-1)!.crafts[1]).toEqual({ key: '3', distance: null })
  })
})

describe('following a path', () => {
  it('keeps places one behind the other from where the leader is', () => {
    const trail = new Trail(100)
    for (let m = 0; m <= 300; m += 5) trail.add({ ...newpos({ lat: home.lat, lng: home.lng }, 0, m), alt: 10 })
    const front = trail.points.at(-1)!
    expect(trail.behind(3, 19).map((p) => Math.round(distanceOf(front, p)))).toEqual([20, 40, 60])
    expect(trail.points.length).toBeLessThan(25)
  })
  it('sends each follower a place of its own, and leaves one alone that its pilot took', async () => {
    const leader = new Sim('1', { alt: 20, armed: true })
    const a = new Sim('2', { armed: true, alt: 20 }), b = new Sim('3', { armed: true, alt: 20 })
    let sent = 0
    const { said, port } = world([leader, a, b], (t, stop) => {
      Object.assign(leader.now, newpos({ lat: leader.now.lat, lng: leader.now.lng }, 0, 0.6))
      if (Math.abs(t - 40) < 0.01) {
        expect(distanceOf(leader.now, a.now)).toBeLessThan(13)
        expect(distanceOf(a.now, b.now)).toBeGreaterThan(6)
        b.now.mode = 'LOITER'
        sent = b.log.length
      }
      if (t > 50) stop.abort()
    })
    await expect(runFollowPath(leader, [a, b], () => 10, port)).rejects.toThrow()
    expect(b.log.length).toBe(sent)
    expect(said.at(-1)!.text).toBe('Following Vehicle 1. Vehicle 3 left Guided and is sent nothing more')
  })
})

const item = (p: LatLngAlt, command: number = MAV_CMD.WAYPOINT): MissionItem => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, ...p })
describe('places on a path', () => {
  const at = (m: number, alt = 10) => ({ ...newpos({ lat: home.lat, lng: home.lng }, 90, m), alt })
  const path = missionPath([item(home), item(at(50)), item(at(60), MAV_CMD.DO_JUMP), item(at(100, 20))])
  it('makes one of the mission, the first leg at the first waypoint\'s height', () => {
    expect(path.length).toBeGreaterThan(990)
    expect(path[0]!.alt).toBe(10)
    expect(path.at(-1)!.alt).toBeCloseTo(20, 0)
  })
  it('puts the first ahead and the others behind it, none when the path ends', () => {
    const from = at(30)
    const ahead = (p: LatLngAlt) => Math.round(distanceOf(at(0), p))
    expect(placesOn(path, from, 20, 10, 4).map(ahead)).toEqual([50, 40, 30, 20])
    // home itself is no place
    expect(placesOn(path, from, 20, 10)).toHaveLength(5)
    expect(placesOn(path, at(95), 20, 10)).toEqual([])
    const v = placesInV(path, from, 20, 10)
    expect(v).toHaveLength(9)
    expect(distanceOf(v[1]!, v[2]!)).toBeCloseTo(10, 0)
  })
  it('knows how far somebody is from it', () => {
    const points = [at(0), at(100)]
    expect(offPath(points, newpos(at(50), 0, 12))).toBeCloseTo(12, 1)
    expect(offPath(points, at(-30))).toBeCloseTo(30, 1)
  })
})

describe('Follow Swarm', () => {
  const along = (m: number, alt = 15) => ({ ...newpos({ lat: home.lat, lng: home.lng }, 90, m), alt })
  const setUp = () => {
    const ground = new Sim('1', along(0, 1)), air = new Sim('2', along(-5, 0)), b = new Sim('3', along(-10, 0)), c = new Sim('4', along(-15, 0))
    air.items = [item({ ...home }), item(along(60)), item(along(160))]
    return { ground, air, b, c, all: [ground, air, b, c] }
  }
  it('takes off, flies ahead of the ground master to the path\'s end, and lands one after the other', async () => {
    const { ground, air, b, c, all } = setUp()
    let closest = Infinity
    let lead: number | undefined
    const swarm: WaypointLeader = new WaypointLeader({ ground, air, others: [b, c], options: { ...waypointDefaults, altInterleave: true }, sleep: (ms) => port.sleep(ms) })
    const { said, port } = world(all, () => {
      if (swarm.phase === 'followuser' || swarm.phase === 'flytouser') {
        for (const [i, p] of [air, b, c].entries()) for (const q of [air, b, c].slice(i + 1)) closest = Math.min(closest, near(p.now, q.now))
      }
      if (swarm.phase !== 'followuser') return
      Object.assign(ground.now, newpos({ lat: ground.now.lat, lng: ground.now.lng }, 90, 0.15), { vy: 1.5 })
      const gone = distanceOf(home, ground.now)
      if (lead === undefined && gone > 60) lead = distanceOf(ground.now, air.now)
      // and walks off the path at its end
      if (gone > 150) Object.assign(ground.now, newpos({ lat: ground.now.lat, lng: ground.now.lng }, 0, 1))
    })
    await expect(runWaypointLeader(swarm, ground, air, all, port)).rejects.toThrow('All have landed.')
    expect([...new Set(said.map((s) => s.phase))]).toEqual(['idle', 'takeoff', 'flytouser', 'followuser', 'RTH', 'LandAlt', 'Land'].slice(1))
    expect(lead).toBeGreaterThan(15)
    expect(lead).toBeLessThan(25)
    expect(closest).toBeGreaterThan(2)
    expect(ground.log).toEqual([])
    expect(swarm.written).toContain('Vehicle 2: RTL_ALT 0, was 1500')
    expect(said.filter((s) => s.path)).toHaveLength(1)
  })
  it('stops with the answer when one refuses to arm, and asks it once', async () => {
    const { ground, air, b, c, all } = setUp()
    b.refuse = 'Need 3D Fix'
    const swarm: WaypointLeader = new WaypointLeader({ ground, air, others: [b, c], options: waypointDefaults, sleep: (ms) => port.sleep(ms) })
    const { port } = world(all, () => undefined)
    await expect(runWaypointLeader(swarm, ground, air, all, port)).rejects.toThrow('Vehicle 3: Arm: Need 3D Fix')
    expect(b.log.filter((l) => l === 'arm')).toHaveLength(1)
    expect(c.log).toEqual([])
  })
  describe('while taking off', () => {
    const orders = (c: Sim) => c.log.map((l) => l.split(' ')[0])
    /** Runs until it ends, or they are all up. */
    const run = async (late: number, each: (b: Sim, t: number) => void = () => undefined) => {
      const { ground, air, b, c, all } = setUp()
      for (const x of [air, b, c]) x.late = late
      let ended = 0
      const swarm: WaypointLeader = new WaypointLeader({ ground, air, others: [b, c], options: waypointDefaults, sleep: (ms) => port.sleep(ms) })
      const { port } = world(all, (t, stop) => {
        ended = t
        if (swarm.phase === 'flytouser') stop.abort(new Error('All are up'))
        each(b, t)
      })
      const why = await runWaypointLeader(swarm, ground, air, all, port).catch((e: unknown) => (e as Error).message)
      return { why, ended, air, b, c }
    }
    it('waits for the heartbeat that shows what was accepted, and sends nothing twice', async () => {
      const { why, air, b, c } = await run(1)
      expect(why).toBe('All are up')
      for (const x of [air, b, c]) expect(orders(x)).toEqual(['GUIDED', 'arm', 'takeoff'])
    })
    it.each([['disarms', { armed: false }, 'Vehicle 3 disarmed while taking off.'], ['leaves Guided', { mode: 'LOITER' }, 'Vehicle 3 left Guided while taking off.']] as const)('ends when one %s, and does not send it up again', async (_, change, text) => {
      const { why, b } = await run(1, (x, t) => { if (t > 2) Object.assign(x.now, change) })
      expect(why).toBe(text)
      expect(orders(b)).toEqual(['GUIDED', 'arm', 'takeoff'])
    })
    it('ends when one is never heard to have armed', async () => {
      const { why, ended, b } = await run(1, (x) => { x.now.armed = false })
      expect(why).toBe('Vehicle 3 was not heard armed and in Guided after its takeoff.')
      expect(ended).toBeGreaterThan(4.5)
      expect(ended).toBeLessThan(8)
      expect(orders(b)).toEqual(['GUIDED', 'arm', 'takeoff'])
    })
  })
  it('needs a mission in the air master', async () => {
    const { ground, air, all } = setUp()
    air.items = []
    const swarm: WaypointLeader = new WaypointLeader({ ground, air, others: [], options: waypointDefaults, sleep: (ms) => port.sleep(ms) })
    const { port } = world(all, () => undefined)
    await expect(runWaypointLeader(swarm, ground, air, all, port)).rejects.toThrow(SwarmEnd)
  })
})

describe('a sequence', () => {
  const text = '{"Layouts":[{"Offset":{"1":{"x":1.0,"y":0.0,"z":5.0},"3":{"x":4.0,"y":2.0,"z":6.0}},"Id":"Line","DelayStart":0,"DelayEnd":2}],"Steps":["Line","Line"]}'
  it("reads and writes TP's file", () => {
    const s = readSequence(text)
    expect(s.layouts[0]).toEqual({ id: 'Line', delayStart: 0, delayEnd: 2, offsets: { 1: { x: 1, y: 0, z: 5 }, 3: { x: 4, y: 2, z: 6 } } })
    expect(readSequence(writeSequence(s))).toEqual(s)
    expect(JSON.parse(writeSequence(s))).toEqual(JSON.parse(text))
    expect(() => readSequence('{}')).toThrow("This isn't a swarm sequence.")
  })
  it('adds and takes away drones in every layout, at its end', () => {
    const s = readSequence(text)
    expect(dronesOf(withDrones(s, 3))).toEqual([1, 3, 4])
    expect(dronesOf(withDrones(s, 1))).toEqual([1])
  })
  it('places them from where it began, x to the east', () => {
    const [, b] = placesOf(readSequence(text).layouts[0]!, home)
    expect(b!.sysid).toBe(3)
    expect(distanceOf(home, b!.to)).toBeCloseTo(Math.hypot(4, 2), 1)
    expect(b!.to.lng).toBeGreaterThan(home.lng)
    expect(b!.to.alt).toBe(6)
  })
})
