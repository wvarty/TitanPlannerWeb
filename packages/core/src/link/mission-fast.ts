/**
 * Write Fast: the items go out ten at a time without waiting for each to be asked for. TP FlightPlanner.cs saveWPsFast.
 * It ends with the vehicle's own acknowledgement, which TP doesn't wait for.
 */
import { GCS_COMPONENT } from '../mavlink/frame.ts'
import { LOCATION_COMMANDS, MAV_MISSION_RESULT } from '../mavlink/generated/enums.ts'
import type { MissionItem, MissionType } from '../mission/item.ts'
import { CancelledError, LinkError, type Link } from './link.ts'
import { check, resultName, setCount } from './missions.ts'
import type { Vehicle } from './vehicle.ts'

const AHEAD = 10
/** TP: "do next 10 starting at reqno" */
const STALLED_MS = 1100
const SETTLE_MS = 500
const TRIES = 10

export function writeMissionFast(link: Link, v: Vehicle, items: readonly MissionItem[], signal?: AbortSignal, onSent?: (count: number) => void): Promise<void> {
  const type: MissionType = 0
  return link.exclusive(`${v.key}:mission`, async () => {
    check(link, v, type)
    if (link.readOnly) throw new LinkError('This link is read only')
    if (signal?.aborted) throw new CancelledError()
    let asked = 0, sent = 0, stalls = 0
    let result: number | undefined
    let wake = () => {}
    const forUs = (f: { isTargetedTo(s: number, c: number): boolean }) => f.isTargetedTo(link.config.gcsSysid, GCS_COMPONENT)
    const offs = [
      ...(['MISSION_REQUEST', 'MISSION_REQUEST_INT'] as const).map((name) => link.subscribe(name, v, (d, f) => {
        if (!forUs(f) || d.mission_type !== type) return
        if (d.seq > asked) stalls = 0
        asked = d.seq
        wake()
      })),
      link.subscribe('MISSION_ACK', v, (d, f) => {
        // the reason comes first: what follows a refused item is out of sequence
        const refused = result !== undefined && result !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED && result !== MAV_MISSION_RESULT.MAV_MISSION_INVALID_SEQUENCE
        if (!forUs(f) || d.mission_type !== type || refused) return
        result = d.type
        wake()
      }),
    ]
    const abort = () => wake()
    signal?.addEventListener('abort', abort)
    /** Until something came, or that long. */
    const next = (ms: number) => new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), ms)
      wake = () => {
        clearTimeout(timer)
        done(true)
      }
    })
    try {
      const refused = await setCount(link, v, type, items.length, signal)
      if (refused !== undefined && refused !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED) throw new LinkError(`The vehicle refused the mission: ${resultName(refused)}`)
      if (items.length === 0) return
      result = undefined
      for (;;) {
        if (signal?.aborted) {
          // TP: none of it, not a part of it
          await setCount(link, v, type, 0).catch(() => undefined)
          v.items(type).clear()
          throw new CancelledError()
        }
        if (!link.isOpen) throw new LinkError('The link was closed')
        if (result === MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED && sent === items.length) break
        if (result === MAV_MISSION_RESULT.MAV_MISSION_INVALID_SEQUENCE) {
          // one was lost, and each after it is answered with this: let them come, then go on from the one it wants
          while (await next(SETTLE_MS)) if (result !== MAV_MISSION_RESULT.MAV_MISSION_INVALID_SEQUENCE || signal?.aborted) break
          if (result === MAV_MISSION_RESULT.MAV_MISSION_INVALID_SEQUENCE) result = undefined
          sent = asked
          continue
        }
        if (result === MAV_MISSION_RESULT.MAV_MISSION_NO_SPACE) throw new LinkError("Upload failed, please reduce the number of wp's")
        if (result !== undefined && result !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED)
          throw new LinkError(`Upload failed, mission was rejected by the vehicle: item had a bad option, wp ${asked} ${resultName(result)}`)
        while (sent < Math.min(items.length, asked + AHEAD)) {
          send(link, v, items[sent]!, sent)
          sent++
          onSent?.(sent)
        }
        if (await next(STALLED_MS)) continue
        if (++stalls > TRIES) throw new LinkError(`Upload failed: the vehicle stopped asking for waypoints at wp ${asked}`)
        sent = asked
      }
    } finally {
      for (const off of offs) off()
      signal?.removeEventListener('abort', abort)
    }
    const kept = v.items(type)
    kept.clear()
    items.forEach((x, i) => kept.set(i, x))
  })
}

// each in its own frame: TP sends them all in the one chosen for new waypoints
function send(link: Link, v: Vehicle, item: MissionItem, seq: number): void {
  const k = LOCATION_COMMANDS.has(item.command) ? 1e7 : 1
  link.send('MISSION_ITEM_INT', {
    target_system: v.sysid, target_component: v.compid, seq, frame: item.frame, command: item.command, current: 0, autocontinue: 1,
    param1: item.p1, param2: item.p2, param3: item.p3, param4: item.p4, x: Math.trunc(item.lat * k), y: Math.trunc(item.lng * k), z: item.alt, mission_type: 0,
  }, v)
}
