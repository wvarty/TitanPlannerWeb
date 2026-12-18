/** KML and KMZ files: what is drawn over the map of them, and the mission in one. TP FlightPlanner.cs processKML and processKMLMission. */
import { unzipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { FormatError, tryParseDouble } from './dotnet.ts'
import type { LatLng, LatLngAlt } from './geodesy.ts'

/** preserveOrder's: one key with the children, and ':@' with the attributes */
type Node = Record<string, unknown>
const nameOf = (n: Node): string => Object.keys(n).find((k) => k !== ':@') ?? ''
const children = (n: Node): Node[] => (Array.isArray(n[nameOf(n)]) ? (n[nameOf(n)] as Node[]) : [])
const child = (n: Node | undefined, name: string): Node | undefined => n && children(n).find((c) => nameOf(c) === name)
const textOf = (n: Node | undefined): string => (n ? children(n).map((c) => (typeof c['#text'] === 'string' ? c['#text'] : nameOf(c) === '#cdata' ? textOf(c) : '')).join('').trim() : '')
const path = (n: Node | undefined, ...names: string[]): Node | undefined => names.reduce<Node | undefined>(child, n)
const idOf = (n: Node): string | undefined => (n[':@'] as Record<string, string> | undefined)?.['@_id']

function parse(text: string): Node[] {
  // SharpKml can't take these, and neither is anything in them used
  const clean = text.replace(/^\uFEFF/, '').replaceAll('<Snippet/>', '')
  let nodes: Node[]
  try {
    nodes = new XMLParser({ preserveOrder: true, ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, cdataPropName: '#cdata' }).parse(clean) as Node[]
  } catch (e) {
    throw new FormatError(`Bad KML file: ${(e as Error).message}`)
  }
  if (!nodes.some((n) => nameOf(n) !== '?xml' && nameOf(n) !== '#text')) throw new FormatError('Bad KML file')
  return nodes
}

/** "lng,lat,alt lng,lat,alt": an altitude that isn't there is 0 */
const coordinates = (n: Node | undefined): LatLngAlt[] =>
  textOf(child(n, 'coordinates')).replace(/\s*,\s*/g, ',').split(/\s+/).filter(Boolean).flatMap((c) => {
    const [lng, lat, alt] = c.split(',').map(tryParseDouble)
    return lat === undefined || lng === undefined ? [] : [{ lat, lng, alt: alt ?? 0 }]
  })

// ---- a mission ----

export interface KmlMission {
  /** The lines' points, for waypoints: altitude in whole numbers as TP takes it, 0 for Default Alt. */
  points: LatLngAlt[]
  /** The marks, which become points of interest */
  pois: (LatLng & { name: string })[]
}
export function readKmlMission(text: string): KmlMission {
  const mission: KmlMission = { points: [], pois: [] }
  const walk = (n: Node) => {
    const name = nameOf(n)
    if (name === 'LineString') for (const p of coordinates(n)) mission.points.push({ ...p, alt: Math.trunc(p.alt) })
    const [at] = name === 'Placemark' ? coordinates(child(n, 'Point')) : []
    if (at) mission.pois.push({ lat: at.lat, lng: at.lng, name: textOf(child(n, 'name')) })
    for (const c of children(n)) walk(c)
  }
  for (const n of parse(text)) walk(n)
  return mission
}

// ---- what is drawn ----

export interface KmlLine {
  points: LatLng[]
  /** "#rrggbbaa" */
  color: string
  width: number
}
export interface KmlOverlay {
  polygons: KmlLine[]
  routes: KmlLine[]
  labels: (LatLng & { text: string })[]
  /** `image`: its path in the KMZ or beside the KML. Corners: lower left, lower right, upper right, upper left. */
  images: { image: string; corners: [LatLng, LatLng, LatLng, LatLng] }[]
}
const FEATURES: ReadonlySet<string> = new Set(['kml', 'Document', 'Folder', 'Placemark', 'GroundOverlay'])

export function readKmlOverlay(text: string): KmlOverlay {
  const overlay: KmlOverlay = { polygons: [], routes: [], labels: [], images: [] }
  const geometry = (n: Node, style: { color: string; width: number }, name: string) => {
    for (const g of children(n)) {
      switch (nameOf(g)) {
        case 'Polygon':
          overlay.polygons.push({ ...style, points: plain(coordinates(path(g, 'outerBoundaryIs', 'LinearRing'))) })
          break
        case 'LineString':
          overlay.routes.push({ ...style, points: plain(coordinates(g)) })
          break
        case 'Point':
          for (const p of plain(coordinates(g))) overlay.labels.push({ ...p, text: name })
          break
        case 'MultiGeometry':
          geometry(g, style, name)
      }
    }
  }
  const walk = (n: Node, document: Node | undefined) => {
    const name = nameOf(n)
    if (name === 'Placemark') geometry(n, lineStyle(textOf(child(n, 'styleUrl')), document), textOf(child(n, 'name')))
    else if (name === 'GroundOverlay') {
      const image = textOf(path(n, 'Icon', 'href'))
      const quad = plain(coordinates(child(n, 'LatLonQuad')))
      const corners = quad.length === 4 ? (quad as [LatLng, LatLng, LatLng, LatLng]) : quad.length === 0 ? boxCorners(child(n, 'LatLonBox')) : undefined
      if (image && corners) overlay.images.push({ image, corners })
    } else for (const c of children(n)) if (FEATURES.has(nameOf(c))) walk(c, name === 'Document' ? n : document)
  }
  for (const n of parse(text)) walk(n, undefined)
  return overlay
}
const plain = (points: LatLngAlt[]): LatLng[] => points.map(({ lat, lng }) => ({ lat, lng }))

/** TP GetKMLLineColor, which goes by a StyleMap's first style only; one that names a Style itself is drawn in that too. */
function lineStyle(url: string, document: Node | undefined): { color: string; width: number } {
  const find = (id: string) => document && children(document).find((c) => idOf(c) === id.replace(/^#+/, ''))
  let style = url ? find(url) : undefined
  if (style && nameOf(style) === 'StyleMap') style = find(textOf(path(style, 'Pair', 'styleUrl')))
  const line = child(style, 'LineStyle')
  if (!line) return { color: '#ffffffff', width: 2 }
  // aabbggrr
  const abgr = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(textOf(child(line, 'color')))
  return {
    color: abgr ? `#${abgr[4]}${abgr[3]}${abgr[2]}${abgr[1]}`.toLowerCase() : '#ffffffff',
    width: Math.trunc(tryParseDouble(textOf(child(line, 'width'))) ?? 2),
  }
}

/** TP ConvertLatLonBoxToLatLonQuad: `rotation` is counterclockwise about the middle. */
function boxCorners(box: Node | undefined): [LatLng, LatLng, LatLng, LatLng] | undefined {
  const [north, south, east, west] = ['north', 'south', 'east', 'west'].map((n) => tryParseDouble(textOf(child(box, n))))
  if (north === undefined || south === undefined || east === undefined || west === undefined) return undefined
  const angle = (-(tryParseDouble(textOf(child(box, 'rotation'))) ?? 0) * Math.PI) / 180
  const lat0 = (north + south) / 2
  const lng0 = (east + west) / 2
  const squeeze = Math.cos((lat0 * Math.PI) / 180)
  const turned = (lat: number, lng: number): LatLng => {
    if (Math.abs(angle) <= (0.001 * Math.PI) / 180) return { lat, lng }
    const y = lat - lat0
    const x = (lng - lng0) * squeeze
    return { lat: lat0 + y * Math.cos(angle) - x * Math.sin(angle), lng: lng0 + (y * Math.sin(angle) + x * Math.cos(angle)) / squeeze }
  }
  return [turned(south, west), turned(south, east), turned(north, east), turned(north, west)]
}

/**
 * A KMZ's KML, the first in its root, and the files beside it by path; a KML as it is. @throws FormatError
 */
export function openKml(bytes: Uint8Array): { kml: string; files: Record<string, Uint8Array> } {
  const text = (b: Uint8Array) => new TextDecoder().decode(b)
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { kml: text(bytes), files: {} }
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch (e) {
    throw new FormatError(`Bad KMZ file: ${(e as Error).message}`)
  }
  const name = Object.keys(files).filter((f) => /^[^/\\]+\.kml$/i.test(f)).sort()[0]
  if (!name) throw new FormatError('There is no KML in the file.')
  return { kml: text(files[name]!), files }
}
