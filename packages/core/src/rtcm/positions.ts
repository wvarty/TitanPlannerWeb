/** The base positions that were saved: TP's baseposlist.xml, and its setting base_pos with the one in use. */
import { XMLParser } from 'fast-xml-parser'
import type { BasePosition } from '../api/rtk.ts'

/** "-27.5,153.1,12.3,name": the numbers always with a point. */
export function parseBasePos(text: string): BasePosition | undefined {
  const [lat, lng, alt, ...name] = text.split(',')
  const p = { lat: Number(lat), lng: Number(lng), alt: Number(alt), name: name.join(',') }
  return alt !== undefined && [p.lat, p.lng, p.alt].every(Number.isFinite) && (p.lat !== 0 || p.lng !== 0) ? p : undefined
}
export const formatBasePos = (p: BasePosition): string => `${p.lat},${p.lng},${p.alt},${p.name}`

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
/** .NET's XmlSerializer of a List<PointLatLngAlt>, so that Titan Planner reads it too */
export const formatPositions = (list: readonly BasePosition[]): string =>
  `<?xml version="1.0" encoding="utf-8"?>\n<ArrayOfPointLatLngAlt xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\n${
    list.map((p) => `  <PointLatLngAlt>\n    <Lat>${p.lat}</Lat>\n    <Lng>${p.lng}</Lng>\n    <Alt>${p.alt}</Alt>\n    <Tag>${esc(p.name)}</Tag>\n    <Tag2 />\n  </PointLatLngAlt>\n`).join('')}</ArrayOfPointLatLngAlt>\n`
export function parsePositions(xml: string): BasePosition[] {
  const root = (new XMLParser({ parseTagValue: false, trimValues: false, isArray: (name) => name === 'PointLatLngAlt' }).parse(xml) as { ArrayOfPointLatLngAlt?: { PointLatLngAlt?: Record<string, unknown>[] } | string }).ArrayOfPointLatLngAlt
  if (root === undefined) throw new Error('It is not a list of base positions.')
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  return (typeof root === 'string' ? [] : (root.PointLatLngAlt ?? [])).map((p) => {
    const n = (v: unknown) => (Number.isFinite(Number(text(v))) ? Number(text(v)) : 0)
    return { lat: n(p['Lat']), lng: n(p['Lng']), alt: n(p['Alt']), name: text(p['Tag']) }
  })
}
