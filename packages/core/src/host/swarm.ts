/** Runs a swarm's loop here, whatever the interface does. TP Swarm/. */
import type { CommandResult } from '../api/link.ts'
import type { swarmMethods } from '../api/swarm.ts'
import { arm, doCommand, guidedTo, LinkError, positionTarget, setMode, writeParam, type Link, type Vehicle } from '../link/index.ts'
import { MAV_CMD, MAV_DATA_STREAM, MAV_FRAME } from '../mavlink/generated/enums.ts'
import { SwarmEnd, STOPPED, type Craft, type CraftState } from '../swarm/craft.ts'
import { sharedPlace, type Offset } from '../swarm/formation.ts'
import { runFollowPath, runFormation, runWaypointLeader, type RunPort } from '../swarm/run.ts'
import { WaypointLeader } from '../swarm/waypoint-leader.ts'
import type { FeatureFactory } from './feature.ts'
import { aboveHome } from '../state/current-state.ts'

const why = (r: CommandResult): string | undefined => (r.outcome === 'accepted' || r.outcome === 'sent' ? undefined : r.outcome === 'timeout' ? 'it did not answer' : r.text)
const guarded = (work: Promise<string | undefined>): Promise<string | undefined> => work.catch((e: unknown) => (e instanceof Error ? e.message : String(e)))
/** bits of SET_ATTITUDE_TARGET that are ignored: the three rates */
const ATTITUDE_AND_THRUST = 0b00000111

/** Nothing more is asked of it once `signal` is aborted, and what is being asked is not asked again. */
export function craftOf(link: Link, v: Vehicle, signal?: AbortSignal): Craft {
  const ask = async (work: () => Promise<string | undefined>): Promise<string | undefined> => {
    signal?.throwIfAborted()
    const r = await guarded(work())
    signal?.throwIfAborted()
    return r
  }
  return {
    key: v.key, name: `${v.state.firmware === 'ArduPlane' ? 'Plane' : 'Vehicle'} ${v.sysid}`, plane: v.firmware === 'ArduPlane',
    get now(): CraftState {
      const s = v.state
      return { lat: s.lat, lng: s.lng, alt: aboveHome(s), home: s.HomeLocation, yaw: s.yaw, radius: s.radius, groundspeed: s.groundspeed, vx: s.vx, vy: s.vy, vz: s.vz, armed: s.armed, mode: s.mode }
    },
    silent: () => (link.isOpen ? link.clock() - v.lastValidPacket : Infinity),
    positions: (hz) => link.send('REQUEST_DATA_STREAM', { target_system: v.sysid, target_component: v.compid, req_message_rate: hz, start_stop: 1, req_stream_id: MAV_DATA_STREAM.POSITION }, v),
    goTo: (p, velocity) => positionTarget(link, v, { position: true, velocity: true, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT_INT, ...p, vx: velocity.x, vy: velocity.y, vz: velocity.z }),
    waypoint: (p) => ask(() => guidedTo(link, v, { ...p, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT }, signal).then(() => undefined)),
    attitude(q, thrust) {
      link.send('SET_ATTITUDE_TARGET', { time_boot_ms: 0, target_system: v.sysid, target_component: v.compid, type_mask: ATTITUDE_AND_THRUST, q: [...q], body_roll_rate: 0, body_pitch_rate: 0, body_yaw_rate: 0, thrust }, v)
    },
    face: (yaw) => link.command(v, MAV_CMD.CONDITION_YAW, [yaw, 100]),
    setMode: (name) => ask(() => setMode(link, v, name).then(why)),
    arm: () => ask(() => arm(link, v, true, false, signal).then(why)),
    takeoff: (alt) => ask(() => doCommand(link, v, MAV_CMD.TAKEOFF, [0, 0, 0, 0, 0, 0, alt], { signal }).then(why)),
    param: (name) => v.params.get(name)?.value,
    setParam: (name, value) => ask(() => writeParam(link, v, name, value).then(() => undefined)),
    mission: () => [...v.mission].sort(([a], [b]) => a - b).map(([, item]) => item),
  }
}

export const swarm: FeatureFactory<typeof swarmMethods> = (ctx) => {
  let running: { offsets: Map<string, Offset>; gap: number; group?: WaypointLeader } | undefined
  const craft = (key: string, signal?: AbortSignal): Craft => {
    const [link, v] = ctx.at(key)
    if (!link.isOpen || link.playback) throw new LinkError('Not connected')
    if (link.readOnly) throw new LinkError('This link is read only')
    return craftOf(link, v, signal)
  }
  const checkPlaces = (offsets: ReadonlyMap<string, Offset>) => {
    const same = sharedPlace([{ key: 'the leader', offset: { x: 0, y: 0, z: 0 } }, ...[...offsets].map(([key, offset]) => ({ key: craft(key).name, offset }))])
    if (same) throw new LinkError(`${same[0]} and ${same[1]} have the same place. Drag one of them away first.`)
  }
  return {
    handlers: {
      async 'swarm.run'(p, { signal, progress }) {
        if (running) throw new LinkError('A swarm is flying already. Stop it first.')
        const port: RunPort = {
          signal, say: progress,
          sleep: (ms) => new Promise((resolve, reject) => {
            const off = () => {
              clearTimeout(timer)
              reject(signal.reason as Error)
            }
            const timer = setTimeout(() => {
              signal.removeEventListener('abort', off)
              resolve()
            }, ms)
            signal.addEventListener('abort', off, { once: true })
          }),
        }
        const keys = p.kind === 'formation' ? [p.leader, ...p.followers.map((f) => f.vehicle)] : p.kind === 'path' ? [p.leader, ...p.followers] : [p.ground, p.air, ...p.others]
        if (new Set(keys).size !== keys.length) throw new LinkError(p.kind === 'waypoint' ? 'The ground master and the air master have to be two vehicles.' : 'A vehicle is there twice.')
        const [first, ...rest] = keys.map((k) => craft(k, signal))
        const offsets = new Map(p.kind === 'formation' ? p.followers.map((f) => [f.vehicle, f.offset]) : [])
        if (p.kind === 'formation') checkPlaces(offsets)
        if (p.kind === 'waypoint' && rest.some((c) => c.plane)) throw new LinkError('Only copters can fly this.')
        const run = (running = { offsets, gap: p.kind === 'path' ? p.gap : 0, ...(p.kind === 'waypoint' ? { group: new WaypointLeader({ ground: first!, air: rest[0]!, others: rest.slice(1), options: p.options, sleep: port.sleep }) } : {}) })
        try {
          if (p.kind === 'formation') return await runFormation(first!, rest, offsets, port)
          if (p.kind === 'path') return await runFollowPath(first!, rest, () => run.gap, port)
          return await runWaypointLeader(run.group!, first!, rest[0]!, [first!, ...rest], port)
        } catch (e) {
          if (e instanceof SwarmEnd) return { ended: e.message, written: run.group?.written ?? [] }
          throw e
        } finally {
          running = undefined
        }
      },
      'swarm.change': ({ offsets, gap, options, phase }) => {
        if (!running) throw new LinkError('No swarm is flying.')
        if (offsets) {
          const next = new Map([...running.offsets, ...offsets.filter((o) => running!.offsets.has(o.vehicle)).map((o) => [o.vehicle, o.offset] as const)])
          checkPlaces(next)
          for (const [key, offset] of next) running.offsets.set(key, offset)
        }
        if (gap !== undefined) running.gap = gap
        if (options && running.group) running.group.options = options
        if (phase && running.group) running.group.phase = phase
      },
      'swarm.goTo': ({ to }) => {
        for (const { vehicle, ...p } of to) craft(vehicle).goTo(p, STOPPED)
      },
    },
  }
}
