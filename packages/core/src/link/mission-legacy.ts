/**
 * The fence and the rally points of a vehicle from before ArduPilot 4.0, a message for each point. TP has menus of their
 * own for these (GeoFenceuploadToolStripMenuItem_Click, saveRallyPointsToolStripMenuItem_Click and their downloads);
 * MAVLinkInterface.cs getFencePoint, setFencePoint, getRallyPoint and setRallyPoint.
 */
import { GCS_COMPONENT } from '../mavlink/frame.ts'
import { MAV_CMD, MAV_PROTOCOL_CAPABILITY } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/payload.ts'
import { fencePolygons } from '../mission/editor.ts'
import { distanceOf } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import { areaContains } from '../mission/fence-check.ts'
import { CancelledError, LinkError, type Link, type OnProgress } from './link.ts'
import { writeParam } from './params.ts'
import type { Vehicle } from './vehicle.ts'

/** Whether this plan goes point by point: TP HasOldFence, once the vehicle has had time to say what it can do. */
export const isLegacy = (v: Vehicle, type: number): boolean => type !== 0 && v.params.size > 0
  && !v.hasCapability(type === 1 ? MAV_PROTOCOL_CAPABILITY.MISSION_FENCE : MAV_PROTOCOL_CAPABILITY.MISSION_RALLY)
  && v.params.get(type === 1 ? 'FENCE_TOTAL' : 'RALLY_TOTAL') !== undefined

const to = (v: Vehicle) => ({ target_system: v.sysid, target_component: v.compid })
const point = (command: number, lat: number, lng: number, alt = 0, p1 = 0): MissionItem => ({ command, frame: 3, p1, p2: 0, p3: 0, p4: 0, lat, lng, alt })
const total = (v: Vehicle, name: string) => v.params.get(name)?.value ?? 0

function fetchPoint<N extends 'FENCE_POINT' | 'RALLY_POINT'>(link: Link, v: Vehicle, name: N, idx: number, signal?: AbortSignal): Promise<MavMessages[N]> {
  return link.request<MavMessages[N]>({
    what: `${name === 'FENCE_POINT' ? 'fence' : 'rally'} point ${idx}`, timeout: 700, retries: 3, signal,
    send: () => link.send(name === 'FENCE_POINT' ? 'FENCE_FETCH_POINT' : 'RALLY_FETCH_POINT', { ...to(v), idx }, v),
    expect: (done) => [link.subscribe(name, v, (d, f) => {
      if (f.isTargetedTo(link.config.gcsSysid, GCS_COMPONENT) && d.idx === idx) done(d)
    })],
  })
}

export function readLegacy(link: Link, v: Vehicle, type: 1 | 2, signal?: AbortSignal, onProgress?: OnProgress): Promise<MissionItem[]> {
  return link.exclusive(`${v.key}:mission`, async () => {
    const name = type === 1 ? 'FENCE_POINT' : 'RALLY_POINT'
    let count = total(v, type === 1 ? 'FENCE_TOTAL' : 'RALLY_TOTAL')
    if (type === 1 && count <= 1) count = 0
    const points: { lat: number; lng: number; alt: number }[] = []
    for (let i = 0; i < count; i++) {
      const p = await fetchPoint(link, v, name, i, signal)
      count = p.count
      points.push('alt' in p ? { lat: p.lat / 1e7, lng: p.lng / 1e7, alt: p.alt } : { lat: p.lat, lng: p.lng, alt: 0 })
      onProgress?.({ percent: Math.floor(((i + 1) * 100) / count), text: `Getting point ${i + 1}` })
    }
    let items: MissionItem[]
    if (type === 2) items = points.map((p) => point(MAV_CMD.RALLY_POINT, p.lat, p.lng, p.alt))
    else {
      // the return point, the corners, and the first corner again
      const [back, ...corners] = points
      if (corners.length > 1) corners.pop()
      items = back ? [point(MAV_CMD.FENCE_RETURN_POINT, back.lat, back.lng), ...corners.map((c) => point(MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, c.lat, c.lng, 0, corners.length))] : []
    }
    keep(v, type, items)
    return items
  })
}

export function writeLegacy(link: Link, v: Vehicle, type: 1 | 2, items: readonly MissionItem[], signal?: AbortSignal, onProgress?: OnProgress): Promise<void> {
  return link.exclusive(`${v.key}:mission`, async () => {
    if (link.readOnly) throw new LinkError('This link is read only')
    const wait = (i: number, n: number, text: string) => {
      if (signal?.aborted) throw new CancelledError()
      onProgress?.({ percent: Math.floor((i * 100) / n), text })
    }
    if (type === 2) {
      await writeParam(link, v, 'RALLY_TOTAL', items.length, true)
      for (const [i, p] of items.entries()) {
        wait(i, items.length, `Sending rally point ${i + 1}`)
        await verified(`Rally Point ${i + 1}`, async () => {
          link.send('RALLY_POINT', { ...to(v), idx: i, count: items.length, lat: Math.trunc(p.lat * 1e7), lng: Math.trunc(p.lng * 1e7), alt: Math.trunc(p.alt), break_alt: 0, land_dir: 0, flags: 0 }, v)
          const back = await fetchPoint(link, v, 'RALLY_POINT', i, signal)
          return distanceOf({ lat: back.lat / 1e7, lng: back.lng / 1e7 }, p) < 5
        })
      }
      return keep(v, type, items)
    }
    if (items.length === 0) {
      await writeParam(link, v, 'FENCE_TOTAL', 0, true)
      return keep(v, type, items)
    }
    const polygons = fencePolygons(items)
    const back = items.find((i) => i.command === MAV_CMD.FENCE_RETURN_POINT)
    const [polygon] = polygons
    if (!polygon || polygons.length !== 1 || polygon.command !== MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION || items.length !== polygon.corners.length + (back ? 1 : 0))
      throw new LinkError('This vehicle takes one inclusion polygon and a return point, and no other fence')
    if (!back) throw new LinkError('No return location set')
    if (!areaContains({ inclusion: true, corners: [...polygon.corners] }, back)) throw new LinkError('Your return location is outside the polygon')
    const points = [back, ...polygon.corners, polygon.corners[0]!]
    // off while it changes, and put back whatever happens
    const action = v.params.get('FENCE_ACTION')?.value
    if (action !== undefined) await writeParam(link, v, 'FENCE_ACTION', 0)
    try {
      await writeParam(link, v, 'FENCE_TOTAL', points.length, true)
      for (const [i, p] of points.entries()) {
        wait(i, points.length, i === 0 ? 'Sending return location' : 'Sending polygon points')
        await verified('GeoFence Point', async () => {
          link.send('FENCE_POINT', { ...to(v), idx: i, count: points.length, lat: p.lat, lng: p.lng }, v)
          return distanceOf(await fetchPoint(link, v, 'FENCE_POINT', i, signal), p) < 5
        })
      }
    } finally {
      if (action !== undefined) {
        await writeParam(link, v, 'FENCE_ACTION', action).catch((e: unknown) => {
          throw new LinkError(`Failed to restore FENCE_ACTION to ${action}: the fence is off`, { cause: e })
        })
      }
    }
    keep(v, type, items)
  })
}
async function verified(what: string, set: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 3; i++) if (await set()) return
  throw new LinkError(`Could not verify ${what}`)
}
export function keep(v: Vehicle, type: 0 | 1 | 2, items: readonly MissionItem[]): void {
  const kept = v.items(type)
  kept.clear()
  items.forEach((x, i) => kept.set(i, x))
}
