/** A swarm's layouts, and the order it takes them in. The file is TP's JSON. TP Swarm/Sequence/Layout.cs. */
import { gpsOffset, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import type { Offset } from './formation.ts'

/** `offsets` by system ID: meters east and north of where the swarm began, and the height above home. */
export interface Layout { id: string; delayStart: number; delayEnd: number; offsets: Record<number, Offset> }
export interface Sequence { layouts: Layout[]; steps: string[] }

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
export function readSequence(text: string): Sequence {
  let json: unknown
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error("This isn't a swarm sequence.")
  }
  const o = record(json)
  if (!Array.isArray(o['Layouts'])) throw new Error("This isn't a swarm sequence.")
  const layouts = o['Layouts'].map((l): Layout => {
    const e = record(l)
    return {
      id: typeof e['Id'] === 'string' ? e['Id'] : '', delayStart: num(e['DelayStart']), delayEnd: num(e['DelayEnd']),
      offsets: Object.fromEntries(Object.entries(record(e['Offset'])).filter(([id]) => /^\d+$/.test(id)).map(([id, p]) => [Number(id), { x: num(record(p)['x']), y: num(record(p)['y']), z: num(record(p)['z']) }])),
    }
  })
  return { layouts, steps: list(o['Steps']).filter((s) => typeof s === 'string') }
}
export const writeSequence = (s: Sequence): string => JSON.stringify({
  Layouts: s.layouts.map((l) => ({ Offset: l.offsets, Id: l.id, DelayStart: l.delayStart, DelayEnd: l.delayEnd })), Steps: s.steps,
}, null, 2)
export const dronesOf = (s: Sequence): number[] => [...new Set(s.layouts.flatMap((l) => Object.keys(l.offsets).map(Number)))].sort((a, b) => a - b)
/** As many drones in every layout, taken from the end of the list or added there. TP removed the one whose ID was the count, if there was one. */
export function withDrones(s: Sequence, count: number): Sequence {
  const ids = dronesOf(s)
  const kept = ids.slice(0, count)
  for (let next = (ids.at(-1) ?? 0) + 1; kept.length < count; next++) kept.push(next)
  return { ...s, layouts: s.layouts.map((l) => ({ ...l, offsets: Object.fromEntries(kept.map((id) => [id, l.offsets[id] ?? { x: id * 5, y: 0, z: 0 }])) })) }
}
export const placesOf = (layout: Layout, start: LatLng): { sysid: number; to: LatLngAlt }[] =>
  Object.entries(layout.offsets).map(([id, o]) => ({ sysid: Number(id), to: { ...gpsOffset({ lat: start.lat, lng: start.lng }, o.x, o.y), alt: o.z } }))
