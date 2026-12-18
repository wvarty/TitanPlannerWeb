/** The files a match leaves beside the photos. TP GeoRefImageBase.cs CreateReportFiles, under its names. */
import { DEG, type LatLng } from '../mission/geodesy.ts'
import { formatDouble, formatFloat, formatRoundTrip } from '../mission/dotnet.ts'
import { exifTime } from './match.ts'
import { latLonBox, type Corners } from './footprint.ts'
import { altitudeOf, withoutExtension, type AltitudeChoice, type LogLocation, type MatchedPhoto } from './types.ts'

export interface ReportPhoto extends MatchedPhoto {
  footprint: Corners
}
export interface ReportOptions {
  altitude: AltitudeChoice
  /** seconds the camera's clock was ahead; 0 where the photos were not matched by time */
  offset: number
  /** how the photos' tops are turned from the nose, degrees */
  turned: number
}
export interface ReportFile {
  name: string
  text: string
}

const EOL = '\r\n'
const lines = (all: readonly string[]): string => all.map((l) => l + EOL).join('')
const xml = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** For the files that say they are ASCII */
const ascii = (s: string): string => s.replace(/[^\0-\x7f]/gu, (c) => `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`)
const isoTime = (ms: number): string => new Date(ms).toISOString().slice(0, 19) + 'Z'
const norm360 = (x: number): number => ((x % 360) + 360) % 360

/** An angle of the camera from the vehicle's and how the camera is turned on it: yaw, pitch and roll with the photo's top as the nose. */
export function cameraAttitude(p: { roll: number; pitch: number; yaw: number }, turned: number): { roll: number; pitch: number; yaw: number } {
  if (turned === 0) return { roll: p.roll, pitch: p.pitch, yaw: norm360(p.yaw) }
  const [sr, cr, sp, cp, sy, cy, st, ct] = [p.roll, p.pitch, p.yaw, turned].flatMap((a) => [Math.sin(a * DEG), Math.cos(a * DEG)]) as [number, number, number, number, number, number, number, number]
  // Rz(yaw) Ry(pitch) Rx(roll) Rz(turned): TP Matrix3.from_euler's, and what of it the angles need
  const ax = cp * cy * ct + (sr * sp * cy - cr * sy) * st
  const bx = cp * sy * ct + (sr * sp * sy + cr * cy) * st
  const cx = -sp * ct + sr * cp * st
  const cyy = sp * st + sr * cp * ct
  return { roll: Math.atan2(cyy, cr * cp) / DEG, pitch: -Math.asin(Math.max(-1, Math.min(1, cx))) / DEG, yaw: norm360(Math.atan2(bx, ax) / DEG) }
}

export function reportFiles(photos: readonly ReportPhoto[], path: readonly LogLocation[], o: ReportOptions): ReportFile[] {
  const rows = photos.map((p) => ({
    p, lat: formatDouble(p.lat), lng: formatDouble(p.lng), alt: formatDouble(Number(altitudeOf(p, o.altitude).toFixed(3))),
    yaw: formatFloat(p.yaw), pitch: formatFloat(p.pitch), roll: formatFloat(p.roll),
  }))
  return [
    // TP makes this one and leaves it empty
    { name: 'loglocation.csv', text: lines(path.map((p) => [new Date(p.time).toISOString(), formatDouble(p.lat), formatDouble(p.lng),
      formatDouble(Number(altitudeOf(p, { ...o.altitude, gps: false }).toFixed(3))), formatFloat(p.yaw), formatFloat(p.pitch), formatFloat(p.roll)].join(','))) },
    { name: 'location.csv', text: lines(rows.map((r) => [r.p.name, r.lat, r.lng, r.alt, r.yaw, r.pitch, r.roll].join(','))) },
    { name: 'location.kml', text: kml(photos, path, o) },
    { name: 'location.txt', text: lines(['#name latitude/Y longitude/X height/Z yaw pitch roll SAlt', ...rows.map((r) => [r.p.name, r.lat, r.lng, r.alt, r.yaw, r.pitch, r.roll, formatFloat(r.p.sAlt)].join(' '))]) },
    // OpenDroneMap's geo.txt: name, x, y, z, yaw, pitch, roll, horizontal and vertical accuracy (ODM opendm/geo.py)
    { name: 'location.geo', text: lines(['EPSG:4326', ...rows.map((r) => {
      const a = cameraAttitude(r.p, o.turned)
      return [r.p.name, r.lng, r.lat, r.alt, formatFloat(a.yaw), formatFloat(a.pitch), formatFloat(a.roll), 10, 10].join(' ')
    })]) },
    { name: 'location.tel', text: lines(['version=1', `#seconds offset - ${formatDouble(o.offset)}`, '#longitude and latitude - in degrees', '#name\tutc\tlongitude\tlatitude\theight',
      ...rows.map((r) => [r.p.name, exifTime(r.p.time), r.lng, r.lat, r.alt].join('\t'))]) },
    { name: 'location.jxl', text: jxl(rows) },
    { name: 'location.gpx', text: gpx(rows) },
  ]
}

interface RowOf { p: ReportPhoto; lat: string; lng: string; alt: string; yaw: string }

/** GPX 1.0, which has a course, as TP writes one. */
const gpx = (rows: readonly RowOf[]): string => ascii([
  '<?xml version="1.0" encoding="us-ascii"?>',
  '<gpx version="1.0" creator="Titan Planner" xmlns="http://www.topografix.com/GPX/1/0"><trk><trkseg>',
  ...rows.map((r) => `<trkpt lat="${r.lat}" lon="${r.lng}"><ele>${r.alt}</ele><time>${isoTime(r.p.time)}</time><course>${r.yaw}</course><compass>${r.yaw}</compass></trkpt>`),
  '</trkseg></trk></gpx>', '',
].join(EOL))

function kml(photos: readonly ReportPhoto[], path: readonly LogLocation[], o: ReportOptions): string {
  const number = (x: number) => formatDouble(x)
  // KML's heights are above sea level, whatever the photos get
  const point = (p: LatLng, alt: number) => `${number(p.lng)},${number(p.lat)},${number(alt)}`
  const alt = (p: LogLocation) => altitudeOf(p, { ...o.altitude, amsl: true })
  const pins = photos.map((p) => {
    const image = encodeURIComponent(p.name)
    const about = `<table><tr><td><img src="${image}" width=500 /></td></tr></table>`
    return `<Placemark><name>${xml(withoutExtension(p.name))}</name><visibility>1</visibility><description>${xml(about)}</description><TimeStamp><when>${isoTime(p.time)}</when></TimeStamp>`
      + `<Style><BalloonStyle><text>$[name]&lt;br&gt;$[description]</text></BalloonStyle></Style>`
      + `<Point><altitudeMode>absolute</altitudeMode><coordinates>${point(p, alt(p))}</coordinates></Point></Placemark>`
  })
  const overlays = photos.map((p) => {
    const b = latLonBox(p.footprint, p.yaw + o.turned)
    return `<GroundOverlay><name>${xml(withoutExtension(p.name))}</name><visibility>0</visibility><TimeStamp><when>${isoTime(p.time)}</when></TimeStamp>`
      + `<Icon><href>${encodeURIComponent(p.name)}</href></Icon><altitudeMode>clampToGround</altitudeMode>`
      + `<LatLonBox><north>${number(b.north)}</north><south>${number(b.south)}</south><east>${number(b.east)}</east><west>${number(b.west)}</west><rotation>${number(b.rotation)}</rotation></LatLonBox></GroundOverlay>`
  })
  return [
    '<?xml version="1.0" encoding="utf-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2">', '<Document>', '<Folder><name>Pins</name>',
    ...(path.length > 1 ? [`<Placemark><name>path</name><LineString><altitudeMode>absolute</altitudeMode><coordinates>${path.map((p) => point(p, p.altAmsl)).join(' ')}</coordinates></LineString></Placemark>`] : []),
    ...pins, '</Folder>', '<Folder><name>Overlay</name>', ...overlays, '</Folder>', '</Document>', '</kml>', '',
  ].join(EOL)
}

type Node = [tag: string, inside: string | readonly Node[]]
const element = ([tag, inside]: Node, depth: number): string => {
  const pad = '  '.repeat(depth)
  if (typeof inside === 'string') return `${pad}<${tag}${inside ? `>${xml(inside)}</${tag}>` : ' />'}`
  return [`${pad}<${tag}>`, ...inside.map((n) => element(n, depth + 1)), `${pad}</${tag.split(' ')[0]}>`].join(EOL)
}
/** An element with an ID */
const id = (tag: string, n: string): string => `${tag} ID="${n}"`
const record = (n: number): string => String(n).padStart(7, '0')

// the camera is a made-up one, and the photos its size, as TP has them: what opens the file has the real one chosen in it
const CAMERA: readonly Node[] = [
  ["CameraDesignRecord ID='00000001'", [['Type', 'GoPro   '], ['HeightPixels', '2400'], ['WidthPixels', '3200'], ['PixelSize', '0.0000022'], ['LensModel', 'Rectilinear'], ['NominalFocalLength', '0.002']]],
  ["CameraRecord2 ID='00000002'", [
    ['CameraDesignID', '00000001'], ['CameraPosition', '01'],
    ['Optics', [['IdealAngularMagnification', '1.0'], ['AngleSymmetricDistortion', [['Order3', '-0.35'], ['Order5', '0.15'], ['Order7', '-0.033'], ['Order9', ' 0']]],
      ['AngleDecenteringDistortion', [['Column', '0'], ['Row', '0']]]]],
    ['Geometry', [['PerspectiveCenterPixels', [['PrincipalPointColumn', '-1615.5'], ['PrincipalPointRow', '-1187.5'], ['PrincipalDistance', '-2102']]],
      ['VectorOffset', [['X', '0'], ['Y', '0'], ['Z', '0']]], ['BiVectorAngle', [['XX', '0'], ['YY', '0'], ['ZZ', '-1.5707963268']]]]],
  ]],
]
const ENVIRONMENT: Node = ['Environment', [['CoordinateSystem', [
  ['SystemName', 'Default'], ['ZoneName', 'Default'], ['DatumName', 'WGS 1984'], ['Ellipsoid', [['EarthRadius', '6378137'], ['Flattening', '0.00335281067183']]],
  ['Projection', [['Type', 'NoProjection'], ['Scale', '1'], ['GridOrientation', 'IncreasingNorthEast'], ['SouthAzimuth', 'false'], ['ApplySeaLevelCorrection', 'true']]],
  ['LocalSite', [['Type', 'Grid'], ['ProjectLocationLatitude', ''], ['ProjectLocationLongitude', ''], ['ProjectLocationHeight', '']]],
  ['Datum', [['Type', 'ThreeParameter'], ['GridName', 'WGS 1984'], ['Direction', 'WGS84ToLocal'], ['EarthRadius', '6378137'], ['Flattening', '0.00335281067183'], ['TranslationX', '0'], ['TranslationY', '0'], ['TranslationZ', '0']]],
  ['HorizontalAdjustment', [['Type', 'NoAdjustment']]], ['VerticalAdjustment', [['Type', 'NoAdjustment']]],
  ['CombinedScaleFactor', [['Location', [['Latitude', ''], ['Longitude', ''], ['Height', '']]], ['Scale', '']]],
]]]]

/** Trimble's JobXML, as a Gatewing X100 writes it. */
function jxl(rows: readonly RowOf[]): string {
  let next = 10
  const stations: string[] = []
  const photos = rows.flatMap(({ p, lat, lng, alt }): Node[] => {
    const [station, point, image] = [next++, next++, next++].map(record) as [string, string, string]
    stations.push(station)
    const name = withoutExtension(p.name)
    return [
      [id('PhotoStationRecord', station), [
        ['StationName', name], ['InstrumentHeight', ''],
        ['RawInstrumentHeight', [['MeasurementMethod', 'TrueHeight'], ['MeasuredHeight', '0'], ['HorizontalOffset', '0'], ['VerticalOffset', '0']]],
        ['InstrumentID', '0000000E'], ['AtmosphereID', '0000000F'], ['StationType', 'RawSensorValues'],
        ['DeviceAxisOrientationData', [['DeviceAxisOrientation', [['BiVector', [['XX', '0'], ['YY', '0'], ['ZZ', formatDouble(-p.yaw * DEG)]]]]]]],
      ]],
      [id('PointRecord', point), [
        ['Name', name], ['Code', ''], ['Method', 'Coordinates'], ['SurveyMethod', 'Autonomous'], ['Classification', 'Normal'], ['Deleted', 'false'],
        ['WGS84', [['Latitude', lat], ['Longitude', lng], ['Height', alt]]],
      ]],
      [id('ImageRecord', image), [
        ['StationID', station], ['BackBearingID', ''], ['CameraID', '00000002'], ['PointRecordID', ''], ['FileName', p.name], ['HorizontalAngle', ''], ['VerticalAngle', ''],
        ['Width', '3200'], ['Height', '2400'], ['SourceX', '0'], ['SourceY', '0'], ['SourceWidth', '3200'], ['SourceHeight', '2400'],
      ]],
    ]
  })
  const job: Node = ['JOBFile jobName="MPGeoRef" product="Gatewing" productVersion="1.0" version="5.6"', [
    ENVIRONMENT,
    ['FieldBook', [
      ...CAMERA,
      [id('PhotoInstrumentRecord', '0000000E'), [['Type', 'Aerial'], ['Model', 'X100'], ['Serial', '000-000'], ['FirmwareVersion', 'v0.0'], ['UserDefinedName', 'Prototype']]],
      [id('AtmosphereRecord', '0000000F'), [['Pressure', ''], ['Temperature', ''], ['PPM', ''], ['ApplyEarthCurvatureCorrection', 'false'], ['ApplyRefractionCorrection', 'false'], ['RefractionCoefficient', '0'], ['PressureInputMethod', 'ReadFromInstrument']]],
      ...photos,
      [id('FlightMissionRecord', record(next)), [['Name', 'MP'], ['FlightBlock', [
        ['FlightPlan height="100" percentForwardOverlap="75" percentLateralOverlap="75"', ''],
        ['StationList', stations.map((s): Node => ['StationID', s])],
      ]]]],
    ]],
  ]]
  return ascii(`<?xml version="1.0" encoding="us-ascii" standalone="no"?>${EOL}${element(job, 0)}${EOL}`)
}

/** Every location a match by time had to choose from, beside the log as <log>.xml. TP doworkGPSOFFSET, by XmlSerializer. */
export function locationsXml(locations: readonly LogLocation[]): string {
  const n = formatRoundTrip
  return [
    '<?xml version="1.0"?>', '<ArrayOfVehicleLocation xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
    ...locations.map((l) => element(['VehicleLocation', [
      ['Time', new Date(l.time).toISOString()], ['Lat', n(l.lat)], ['Lon', n(l.lng)], ['AltAMSL', n(l.altAmsl)], ['RelAlt', n(l.relAlt ?? 0)], ['GPSAlt', n(l.gpsAlt ?? 0)], ['SAlt', formatFloat(l.sAlt)],
      ['Roll', formatFloat(l.roll)], ['Pitch', formatFloat(l.pitch)], ['Yaw', formatFloat(l.yaw)],
    ]], 1)),
    '</ArrayOfVehicleLocation>', '',
  ].join(EOL)
}
