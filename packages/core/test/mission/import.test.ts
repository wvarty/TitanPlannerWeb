import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { openKml, readKmlMission, readKmlOverlay } from '../../src/mission/kml.ts'
import { readProjection, readShapeMission, readShapePolygons } from '../../src/mission/shp.ts'

const name = 'Z\u00FCrich \u2013 \u00DCn\u00EFc\u00F6d\u00E9 \u{1F681}'
const kml = `<?xml version="1.0" encoding="utf-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Snippet/>
<StyleMap id="m"><Pair><key>normal</key><styleUrl>#s</styleUrl></Pair></StyleMap>
<Style id="s"><LineStyle><color>80112233</color><width>3.7</width></LineStyle></Style>
<Folder><Placemark><name>${name}</name><Point><coordinates>8.5,47.4,400</coordinates></Point></Placemark>
<Placemark><styleUrl>#m</styleUrl><LineString><coordinates>
  8.1,47.1,100.9 8.2,47.2
  8.3,47.3,-5.5</coordinates></LineString></Placemark></Folder>
<Placemark><MultiGeometry><Polygon><outerBoundaryIs><LinearRing><coordinates>1,2 3,4 5,6 1,2</coordinates></LinearRing></outerBoundaryIs>
<innerBoundaryIs><LinearRing><coordinates>9,9 9,9</coordinates></LinearRing></innerBoundaryIs></Polygon></MultiGeometry></Placemark>
<GroundOverlay><Icon><href>files/a.png</href></Icon><gx:LatLonQuad><coordinates>0,0 1,0 1,1 0,1</coordinates></gx:LatLonQuad></GroundOverlay>
<GroundOverlay><Icon><href>b.png</href></Icon><LatLonBox><north>1</north><south>-1</south><east>11</east><west>9</west><rotation>90</rotation></LatLonBox></GroundOverlay>
</Document></kml>`

describe('KML', () => {
  it('has waypoints of its lines and points of interest of its marks', () => {
    expect(readKmlMission(kml)).toEqual({
      points: [{ lat: 47.1, lng: 8.1, alt: 100 }, { lat: 47.2, lng: 8.2, alt: 0 }, { lat: 47.3, lng: 8.3, alt: -5 }],
      pois: [{ lat: 47.4, lng: 8.5, name }],
    })
    expect(() => readKmlMission('')).toThrow()
  })
  it('is drawn over the map', () => {
    const o = readKmlOverlay(kml)
    expect(o.polygons).toEqual([{ points: [{ lat: 2, lng: 1 }, { lat: 4, lng: 3 }, { lat: 6, lng: 5 }, { lat: 2, lng: 1 }], color: '#ffffffff', width: 2 }])
    expect(o.routes).toMatchObject([{ color: '#33221180', width: 3 }])
    expect(o.labels).toEqual([{ lat: 47.4, lng: 8.5, text: name }])
    expect(o.images[0]).toEqual({ image: 'files/a.png', corners: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }, { lat: 1, lng: 0 }] })
    // a quarter turn counterclockwise: the lower left corner goes to the lower right
    const [corner] = o.images[1]!.corners
    expect([corner.lat, corner.lng].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-1, 11])
  })
  it('comes out of a KMZ with the files beside it', () => {
    const zip = zipSync({ 'doc.kml': strToU8(kml), 'files/a.png': new Uint8Array([1, 2]), 'files/x.kml': strToU8('no') })
    const open = openKml(zip)
    expect(open.kml).toBe(kml)
    expect(open.files['files/a.png']).toEqual(new Uint8Array([1, 2]))
    expect(openKml(strToU8(kml)).kml).toBe(kml)
    expect(() => openKml(zipSync({ 'a.txt': strToU8('') }))).toThrow()
  })
})

function shapefile(type: number, records: [number, number, number][][]): Uint8Array {
  const contents = records.map((points) => {
    const point = type % 10 === 1
    const z = type > 10
    const size = point ? 4 + 16 + (z ? 16 : 0) : 44 + 4 + points.length * 16 + (z ? 16 + points.length * 8 : 0)
    const b = new DataView(new ArrayBuffer(size))
    b.setInt32(0, type, true)
    let at = 4
    if (!point) {
      b.setInt32(36, 1, true)
      b.setInt32(40, points.length, true)
      at = 48
    }
    for (const [i, [x, y]] of points.entries()) {
      b.setFloat64(at + i * 16, x, true)
      b.setFloat64(at + i * 16 + 8, y, true)
    }
    at += points.length * 16 + (point ? 0 : 16)
    if (z) for (const [i, p] of points.entries()) b.setFloat64(at + i * 8, p[2], true)
    return new Uint8Array(b.buffer)
  })
  const out = new Uint8Array(100 + contents.reduce((n, c) => n + 8 + c.length, 0))
  const view = new DataView(out.buffer)
  view.setInt32(0, 9994)
  view.setInt32(32, type, true)
  let at = 100
  for (const [i, c] of contents.entries()) {
    view.setInt32(at, i + 1)
    view.setInt32(at + 4, c.length / 2)
    out.set(c, at + 8)
    at += 8 + c.length
  }
  return out
}
function table(columns: string[], rows: string[][]): Uint8Array {
  const header = 32 + columns.length * 32 + 1
  const size = 1 + columns.length * 10
  const out = new Uint8Array(header + rows.length * size).fill(32, header)
  const view = new DataView(out.buffer)
  view.setUint32(4, rows.length, true)
  view.setUint16(8, header, true)
  view.setUint16(10, size, true)
  for (const [i, c] of columns.entries()) {
    out.set(strToU8(c), 32 + i * 32)
    out[32 + i * 32 + 11] = 78
    out[32 + i * 32 + 16] = 10
  }
  out[header - 1] = 0x0d
  for (const [r, row] of rows.entries()) for (const [i, v] of row.entries()) out.set(strToU8(v.padStart(10)), header + r * size + 1 + i * 10)
  return out
}
const gcs = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
const pcs = (n: string, projection: string, parameters: Record<string, number>, unit = 1) =>
  `PROJCS["${n}",${gcs},PROJECTION["${projection}"],${Object.entries(parameters).map(([k, v]) => `PARAMETER["${k}",${v}],`).join('')}UNIT["Meter",${unit}]]`

describe('shapefiles', () => {
  it('give waypoints in the order of wp, at the height of a column or the shape', () => {
    const shp = shapefile(11, [[[1, 10, 5]], [[2, 20, 6]], [[3, 30, 7]]])
    const dbf = table(['wp', 'ALT'], [['3', '50'], ['1', ''], ['2', '-1']])
    expect(readShapeMission({ shp, dbf })).toEqual([{ lat: 20, lng: 2, alt: 6 }, { lat: 30, lng: 3, alt: 7 }, { lat: 10, lng: 1, alt: 50 }])
    expect(readShapeMission({ shp: shapefile(1, [[[1, 10, 0]]]), prj: gcs })).toEqual([{ lat: 10, lng: 1 }])
    expect(() => readShapeMission({ shp: new Uint8Array(200) })).toThrow('Not a shapefile')
  })
  it('give polygons', () => {
    const ring: [number, number, number][] = [[0, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 0]]
    for (const type of [5, 15]) expect(readShapePolygons({ shp: shapefile(type, [ring, [[0, 0, 0], [1, 1, 0]]]) })).toEqual([[{ lat: 0, lng: 0 }, { lat: 1, lng: 0 }, { lat: 1, lng: 1 }]])
  })
  it('in a projection are put where they are', () => {
    const near = (p: { lat: number; lng: number }, lat: number, lng: number) => {
      expect(p.lat).toBeCloseTo(lat, 5)
      expect(p.lng).toBeCloseTo(lng, 5)
    }
    const utm = readProjection(pcs('WGS_1984_UTM_Zone_17N', 'Transverse_Mercator', { False_Easting: 500000, False_Northing: 0, Central_Meridian: -81, Scale_Factor: 0.9996, Latitude_Of_Origin: 0 }))
    near(utm(630084, 4833438.6), 43.642567, -79.387139)
    const web = readProjection(pcs('WGS_1984_Web_Mercator_Auxiliary_Sphere', 'Mercator_Auxiliary_Sphere', { False_Easting: 0, False_Northing: 0, Central_Meridian: 0, Standard_Parallel_1: 0 }))
    near(web(-8238310.24, 4970071.58), 40.7128, -74.006)
    const lambert93 = readProjection(pcs('RGF93_Lambert_93', 'Lambert_Conformal_Conic', { False_Easting: 700000, False_Northing: 6600000, Central_Meridian: 3, Standard_Parallel_1: 44, Standard_Parallel_2: 49, Latitude_Of_Origin: 46.5 }))
    near(lambert93(652469.02, 6862035.26), 48.8566, 2.3522)
  })
  it('in one it does not know are refused', () => {
    expect(() => readProjection(gcs.replace('6378137.0,298.257223563', '6378206.4,294.9786982'))).toThrow('datum')
    expect(() => readProjection(pcs('x', 'Krovak', {}))).toThrow('krovak')
    expect(() => readProjection('hello')).toThrow()
  })
})
