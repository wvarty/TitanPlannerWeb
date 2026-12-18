/** The loops that keep a swarm together, until they are stopped or lose who they follow. TP Swarm/*.cs's threads. */
import { distanceOf, type LatLngAlt } from '../mission/geodesy.ts'
import { heightFor, LOST, placed, SwarmEnd, type Craft } from './craft.ts'
import { holdStation, type Offset, type PlaneStation } from './formation.ts'
import { Trail } from './path.ts'
import type { Phase, WaypointLeader } from './waypoint-leader.ts'

export interface SwarmStatus {
  text: string
  phase?: Phase
  /** how far each is from where it should be; null while nothing is heard of it */
  crafts: { key: string; distance: number | null }[]
  /** heights along the path, and each one's place in it: the drawing of "Follow Swarm" */
  path?: { step: number; alt: number[] }
}
export interface RunPort {
  signal: AbortSignal
  sleep(ms: number): Promise<void>
  say(s: SwarmStatus): void
}
const heard = (c: Craft) => c.silent() < LOST
function follow(leader: Craft, what = 'the leader'): void {
  if (!heard(leader)) throw new SwarmEnd(`Nothing was heard of ${what}, ${leader.name}, for 5 seconds. The others are sent nothing more: planes loiter and copters hold where they are.`)
}
const tell = (port: RunPort, n: number, every: number, s: () => SwarmStatus) => {
  if (n % every === 0) port.say(s())
}

/** Ten times a second. `offsets` is read each time, so a change of it is flown at once. */
export async function runFormation(leader: Craft, followers: readonly Craft[], offsets: ReadonlyMap<string, Offset>, port: RunPort): Promise<never> {
  leader.positions(10)
  if (!placed(leader.now)) throw new SwarmEnd(`${leader.name} has no position yet.`)
  const stations = new Map<string, PlaneStation>()
  for (let n = 0; ; n++) {
    port.signal.throwIfAborted()
    follow(leader)
    const crafts = followers.map((c) => ({ key: c.key, distance: heard(c) && placed(c.now) ? holdStation(c, leader, offsets.get(c.key)!, stations) : null }))
    tell(port, n, 5, () => ({ text: `Following ${leader.name}`, crafts }))
    await port.sleep(100)
  }
}
/** Five times a second: each goes where the leader was, one behind the other. */
export async function runFollowPath(leader: Craft, followers: readonly Craft[], gap: () => number, port: RunPort): Promise<never> {
  leader.positions(10)
  if (!placed(leader.now)) throw new SwarmEnd(`${leader.name} has no position yet.`)
  const trail = new Trail((followers.length + 2) * 100)
  const last = new Map<string, unknown>()
  const said = new Map<string, string>()
  const asking = new Set<string>()
  const guided = new Set<string>()
  const send = async (c: Craft, p: LatLngAlt) => {
    asking.add(c.key)
    last.set(c.key, p)
    const refused = await c.waypoint({ ...p, alt: heightFor(p.alt, leader.now, c.now) })
    asking.delete(c.key)
    if (refused) said.set(c.key, `${c.name}: ${refused}`)
    else said.delete(c.key)
  }
  for (let n = 0; ; n++) {
    port.signal.throwIfAborted()
    follow(leader)
    trail.add(leader.now)
    const places = trail.behind(followers.length, gap())
    const crafts = followers.map((c, i) => {
      const p = places[i]
      if (!heard(c)) return { key: c.key, distance: null }
      const inGuided = c.now.mode.toLowerCase() === 'guided'
      // its pilot took it: TP would put it back in Guided
      if (guided.has(c.key) && !inGuided) said.set(c.key, `${c.name} left Guided and is sent nothing more`)
      else if (p && last.get(c.key) !== p && !asking.has(c.key)) send(c, p).catch(() => undefined) // it was stopped meanwhile
      if (inGuided) guided.add(c.key)
      return { key: c.key, distance: p ? distanceOf(c.now, p) : 0 }
    })
    tell(port, n, 3, () => ({ text: [`Following ${leader.name}`, ...said.values()].join('. '), crafts }))
    await port.sleep(200)
  }
}
const PHASE_TEXT: Readonly<Record<Phase, string>> = {
  idle: 'Getting ready', takeoff: 'Taking off', flytouser: 'Flying to the ground master', followuser: 'Ahead of the ground master', RTH: 'Flying the path to its end', LandAlt: 'Spreading out in height', Land: 'Returning to land',
}
export async function runWaypointLeader(swarm: WaypointLeader, ground: Craft, air: Craft, all: readonly Craft[], port: RunPort): Promise<never> {
  let shown: unknown
  let phase: Phase | undefined
  for (let n = 0; ; n++) {
    port.signal.throwIfAborted()
    follow(ground, 'the ground master')
    follow(air, 'the air master')
    if (!placed(ground.now) || !placed(air.now)) throw new SwarmEnd('Both masters need a position first.')
    await swarm.step()
    const status = (): SwarmStatus => {
      const s: SwarmStatus = {
        text: PHASE_TEXT[swarm.phase], phase: swarm.phase,
        crafts: all.map((c) => ({ key: c.key, distance: !heard(c) ? null : swarm.targets.has(c.key) ? distanceOf(c.now, swarm.targets.get(c.key)!) : 0 })),
      }
      // once for each path: a point a meter
      if (swarm.path !== shown) s.path = { step: 1, alt: swarm.path.filter((_, i) => i % 10 === 0).map((p) => p.alt) }
      shown = swarm.path
      return s
    }
    if (n % 5 === 0 || swarm.phase !== phase) port.say(status())
    phase = swarm.phase
    await port.sleep(100)
  }
}
