/**
 * ESRI shapefiles: the .shp with its .dbf's columns and its .prj's projection. After the ESRI Shapefile Technical
 * Description (1998) and dBASE III's table format. TP FlightPlanner.cs LoadSHPFile and FlightPlanner.Polygons.cs ReadShapes,
 * which have DotSpatial do it.
 */
import { FormatError, tryParseDouble } from './dotnet.ts'
import { DEG, transverseMercator, type LatLng } from './geodesy.ts'
import { openCorners } from './polygons.ts'

interface Vertex {
  x: number
  y: number
  z?: number
}
/** One for each record: its vertexes, none for an empty one. */
export function readShapes(bytes: Uint8Array): Vertex[][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.byteLength < 100 || view.getInt32(0) !== 9994) throw new FormatError('Not a shapefile')
  const shapes: Vertex[][] = []
  for (let at = 100; at + 12 <= view.byteLength;) {
    const start = at + 8
    const end = start + view.getInt32(at + 4) * 2
    if (end > view.byteLength || end <= start) break
    at = end
    const type = view.getInt32(start, true)
    const double = (offset: number) => view.getFloat64(offset, true)
    if (type === 0) shapes.push([])
    else if (type === 1 || type === 11 || type === 21)
      shapes.push([{ x: double(start + 4), y: double(start + 12), ...(type === 11 ? { z: double(start + 20) } : {}) }])
    else {
      const multipoint = type === 8 || type === 18 || type === 28
      if (!multipoint && ![3, 5, 13, 15, 23, 25].includes(type)) throw new FormatError(`Shape type ${type} is not supported`)
      const parts = multipoint ? 0 : view.getInt32(start + 36, true)
      const count = view.getInt32(start + (multipoint ? 36 : 40), true)
      const points = start + (multipoint ? 40 : 44 + parts * 4)
      if (count < 0 || points + count * 16 > end) throw new FormatError('The shapefile is damaged')
      const heights = points + count * 16 + 16
      const hasZ = type > 10 && type < 20 && heights + count * 8 <= end
      shapes.push(Array.from({ length: count }, (_, i) => ({
        x: double(points + i * 16), y: double(points + i * 16 + 8), ...(hasZ ? { z: double(heights + i * 8) } : {}),
      })))
    }
  }
  return shapes
}

/** The .dbf's rows, each by column name in upper case. */
export function readTable(bytes: Uint8Array): Record<string, string>[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.byteLength < 33) throw new FormatError('Not a dBASE table')
  const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length)).replace(/\0.*$/s, '').trim()
  const columns: { name: string; at: number; length: number }[] = []
  let offset = 1
  for (let at = 32; at + 32 <= view.byteLength && bytes[at] !== 0x0d; at += 32) {
    const length = bytes[at + 16]!
    columns.push({ name: text(at, 11).toUpperCase(), at: offset, length })
    offset += length
  }
  const start = view.getUint16(8, true)
  const size = view.getUint16(10, true)
  return Array.from({ length: view.getUint32(4, true) }, (_, i) => start + i * size).filter((at) => at + size <= view.byteLength && bytes[at] !== 0x2a)
    .map((at) => Object.fromEntries(columns.map((c) => [c.name, text(at + c.at, c.length)])))
}

// ---- .prj ----

interface Wkt {
  name: string
  args: (string | number | Wkt)[]
}
function parseWkt(text: string): Wkt {
  const tokens = text.match(/"[^"]*"|[A-Za-z_]\w*|[-+\d.eE]+|[[\](),]/g) ?? []
  let i = 0
  const value = (): string | number | Wkt => {
    const t = tokens[i++]
    if (t === undefined) throw new FormatError('The projection could not be read')
    if (t.startsWith('"')) return t.slice(1, -1)
    if (tokens[i] !== '[' && tokens[i] !== '(') return tryParseDouble(t) ?? t
    i++
    const args: Wkt['args'] = [value()]
    while (tokens[i] === ',') {
      i++
      args.push(value())
    }
    i++
    return { name: t.toUpperCase(), args }
  }
  const root = value()
  if (typeof root !== 'object') throw new FormatError('The projection could not be read')
  return root
}
const part = (w: Wkt | undefined, name: string): Wkt | undefined => w?.args.find((a): a is Wkt => typeof a === 'object' && a.name === name)

/** From the file's x and y to a position. @throws FormatError for a projection or datum it doesn't know, not to put it in the wrong place */
export function readProjection(prj: string): (x: number, y: number) => LatLng {
  const root = parseWkt(prj)
  const geographic = root.name === 'GEOGCS' ? root : part(root, 'GEOGCS')
  const spheroid = part(part(geographic, 'DATUM'), 'SPHEROID')
  const [, a, rf] = spheroid?.args ?? []
  if (typeof a !== 'number' || typeof rf !== 'number') throw new FormatError('The projection could not be read')
  // the datums on WGS 84's ellipsoid are within a couple of meters of it; others can be hundreds off
  if (Math.abs(a - 6378137) > 0.5 || (Math.abs(rf - 298.257) > 0.01 && rf !== 0)) throw new FormatError(`The datum ${String(part(geographic, 'DATUM')?.args[0])} is not supported: save the file in WGS 84`)
  if (root.name === 'GEOGCS') return (x, y) => ({ lat: y, lng: x })
  if (root.name !== 'PROJCS') throw new FormatError(`The projection ${root.name} is not supported`)

  const kind = String(part(root, 'PROJECTION')?.args[0]).toLowerCase()
  const parameters = new Map(root.args.filter((p): p is Wkt => typeof p === 'object' && p.name === 'PARAMETER').map((p) => [String(p.args[0]).toLowerCase(), Number(p.args[1])]))
  const get = (name: string, otherwise = 0) => parameters.get(name) ?? otherwise
  // the last UNIT is the projection's own: so many meters
  const unit = root.args.findLast((p): p is Wkt => typeof p === 'object' && p.name === 'UNIT')
  const scale = Number(unit?.args[1] ?? 1)
  const fe = get('false_easting') * scale
  const fn = get('false_northing') * scale
  const lng0 = get('central_meridian', get('longitude_of_center'))
  const lat0 = get('latitude_of_origin', get('latitude_of_center'))

  if (kind === 'transverse_mercator' || kind === 'gauss_kruger') {
    const p = transverseMercator({ semiMajor: a, inverseFlattening: rf, centralMeridian: lng0, latitudeOfOrigin: lat0, scale: get('scale_factor', 1), falseEasting: fe, falseNorthing: fn })
    return (x, y) => {
      const [lng, lat] = p.inverse(x * scale, y * scale)
      return { lat, lng }
    }
  }
  const spherical = kind === 'mercator_auxiliary_sphere' || /pseudo-mercator|web_mercator/i.test(String(root.args[0]))
  const f = rf === 0 || spherical ? 0 : 1 / rf
  const e = Math.sqrt(2 * f - f * f)
  // Snyder, Map Projections: A Working Manual, 15-9 and 7-9
  const t = (phi: number) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2)
  const m = (phi: number) => Math.cos(phi) / Math.sqrt(1 - (e * Math.sin(phi)) ** 2)
  const latitude = (ts: number) => {
    let phi = Math.PI / 2 - 2 * Math.atan(ts)
    for (let i = 0; i < 15; i++) phi = Math.PI / 2 - 2 * Math.atan(ts * ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2))
    return phi / DEG
  }
  if (spherical || kind === 'mercator' || kind === 'mercator_1sp' || kind === 'mercator_2sp') {
    const k = parameters.has('standard_parallel_1') ? m(get('standard_parallel_1') * DEG) : get('scale_factor', 1)
    return (x, y) => ({ lat: latitude(Math.exp(-(y * scale - fn) / (a * k))), lng: lng0 + (x * scale - fe) / (a * k) / DEG })
  }
  if (kind.startsWith('lambert_conformal_conic')) {
    const p1 = get('standard_parallel_1', lat0) * DEG
    const p2 = get('standard_parallel_2', get('standard_parallel_1', lat0)) * DEG
    const n = Math.abs(p1 - p2) < 1e-10 ? Math.sin(p1) : (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)))
    const F = (a * get('scale_factor', 1) * m(p1)) / (n * t(p1) ** n)
    const r0 = F * t(lat0 * DEG) ** n
    return (x, y) => {
      const dx = (x * scale - fe) * Math.sign(n)
      const dy = (r0 - (y * scale - fn)) * Math.sign(n)
      return { lat: latitude((Math.sign(n) * Math.hypot(dx, dy) / F) ** (1 / n)), lng: lng0 + Math.atan2(dx, dy) / n / DEG }
    }
  }
  throw new FormatError(`The projection ${kind} is not supported: save the file in WGS 84`)
}

export interface ShapeFiles {
  shp: Uint8Array
  dbf?: Uint8Array
  /** The .prj's text; the file is in degrees without one. */
  prj?: string
}
const projectionOf = (f: ShapeFiles) => (f.prj?.trim() ? readProjection(f.prj.trim().split(/\r\n|\r|\n/)[0]!) : (x: number, y: number): LatLng => ({ lat: y, lng: x }))

/**
 * A mission's waypoints: a row of the table each, its altitude from the column ELEVATION or alt, else the shape's, in
 * the order of the column wp where there is one. `alt` is undefined where the file has none.
 */
export function readShapeMission(files: ShapeFiles): (LatLng & { alt?: number })[] {
  const to = projectionOf(files)
  const shapes = readShapes(files.shp)
  const vertexes = shapes.flat()
  const table = files.dbf ? readTable(files.dbf) : shapes.map(() => ({}))
  const points = table.slice(0, vertexes.length).map((row: Record<string, string>, i) => {
    const v = vertexes[i]!
    const alt = [tryParseDouble(row['ELEVATION']), tryParseDouble(row['ALT']), v.z].find((z) => z !== undefined && z !== -1)
    return { point: { ...to(v.x, v.y), ...(alt === undefined ? {} : { alt }) }, wp: tryParseDouble(row['WP']) ?? 0 }
  })
  return points.sort((a, b) => a.wp - b.wp).map((p) => p.point)
}
/** The shapes with three corners or more. */
export function readShapePolygons(files: ShapeFiles): LatLng[][] {
  const to = projectionOf(files)
  return readShapes(files.shp).map((s) => openCorners(s.map((v) => to(v.x, v.y)))).filter((s) => s.length >= 3)
}
