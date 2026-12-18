/** A survey kept in a file, .grid: TP's GridData as XmlSerializer writes it. TP Grid/GridData.cs, GridUI.cs savegriddata. */
import { XMLParser } from 'fast-xml-parser'
import { SI_UNITS, type DisplayUnits } from '../util/units.ts'
import { formatDouble, formatRoundTrip, FormatError, parseDouble } from './dotnet.ts'
import type { LatLng } from './geodesy.ts'
import { START_FROM, type StartFrom } from './survey.ts'
import { SURVEY_DEFAULTS, type SurveySettings } from './survey-mission.ts'

export const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The file has its altitude and speed in the units shown, and doesn't say which. */
export function writeSurvey(area: readonly LatLng[], s: SurveySettings, units: DisplayUnits = SI_UNITS): string {
  // shown to a few decimals: without what the units' factor leaves behind
  const shown = (v: number) => Number(v.toFixed(6))
  const element = (name: string, v: string | number | boolean, pad = '  ') => {
    const text = typeof v === 'number' ? formatDouble(v) : escapeXml(String(v))
    return text === '' ? `${pad}<${name} />` : `${pad}<${name}>${text}</${name}>`
  }
  const values: [string, string | number | boolean][] = [
    ['camera', s.camera], ['alt', shown(s.altitude * units.dist.multiplier)], ['angle', s.angle], ['camdir', s.forward], ['speed', shown(s.speed * units.speed.multiplier)],
    ['usespeed', s.setSpeed], ['autotakeoff', s.takeoffAndLand], ['autotakeoff_RTL', s.returnToLaunch], ['splitmission', s.flights],
    ['internals', s.showPhotos], ['footprints', s.showFootprints], ['advanced', false], ['dist', s.lineDistance], ['overshoot1', s.overshoot[0]], ['overshoot2', s.overshoot[1]],
    ['leadin', s.leadIn[0]], ['leadin2', s.leadIn[1]], ['startfrom', s.startFrom], ['overlap', s.overlap], ['sidelap', s.sidelap], ['spacing', s.photoDistance],
    ['crossgrid', s.crossGrid], ['spiral', s.pattern === 'spiral'], ['copter_delay', s.delay], ['copter_headinghold_chk', s.holdHeading], ['copter_headinghold', s.heading],
    ['copter_spline', s.spline], ['alternateLanes', false], ['minlaneseparation', s.minLaneSeparation], ['clockwiseLaps', s.clockwiseLaps], ['laps', s.laps],
    ['matchPerimeter', s.closeFirstLap], ['trigdist', s.trigger === 'distance'], ['digicam', s.trigger === 'digicam'], ['repeatservo', s.trigger === 'repeat servo'],
    ['breaktrigdist', s.onlyLines], ['repeatservo_no', s.repeatServo.servo], ['repeatservo_pwm', s.repeatServo.pwm], ['repeatservo_cycle', s.repeatServo.seconds],
    ['setservo_no', s.setServo.servo], ['setservo_low', s.setServo.low], ['setservo_high', s.setServo.high],
  ]
  // what TP leaves out of its file, and passes over in one
  if (s.pattern === 'corridor') values.push(['corridor', true], ['corridorwidth', s.width])
  if (s.fromOvershoot) values.push(['optimizefordistance', true])
  return [
    '<?xml version="1.0" encoding="utf-8"?>', '<GridData xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
    ...(area.length === 0 ? ['  <poly />'] : [
      '  <poly>',
      ...area.flatMap((p) => ['    <PointLatLngAlt>', `      <Lat>${formatRoundTrip(p.lat)}</Lat>`, `      <Lng>${formatRoundTrip(p.lng)}</Lng>`, '      <Alt>0</Alt>', '      <Tag />', '      <Tag2 />', '      <color />', '    </PointLatLngAlt>']),
      '  </poly>',
    ]),
    ...values.map(([name, v]) => element(name, v)), '</GridData>',
  ].join('\r\n')
}

type Element = Record<string, unknown>
/** What the file leaves out stays as it is by default. */
export function readSurvey(xml: string, units: DisplayUnits = SI_UNITS): { area: LatLng[]; settings: SurveySettings } {
  const root = (new XMLParser({ parseTagValue: false, isArray: (name) => name === 'PointLatLngAlt' }).parse(xml.replace(/^\uFEFF/, '')) as Element)['GridData']
  if (typeof root !== 'object' || root === null) throw new FormatError('This is not a survey file')
  const data = root as Element
  const text = (key: string): string | undefined => (typeof data[key] === 'string' ? data[key] : undefined)
  const n = (key: string, otherwise: number, factor = 1) => {
    const t = text(key)
    return t ? parseDouble(t) / factor : otherwise
  }
  const yes = (key: string, otherwise: boolean) => {
    const t = text(key)
    return t ? t === 'true' || t === '1' : otherwise
  }
  const d = SURVEY_DEFAULTS
  const poly = data['poly']
  const corners = typeof poly === 'object' && poly !== null ? ((poly as Element)['PointLatLngAlt'] as Record<string, string>[] | undefined) ?? [] : []
  const from = text('startfrom')
  return {
    area: corners.map((p) => ({ lat: parseDouble(p['Lat'] ?? '0'), lng: parseDouble(p['Lng'] ?? '0') })),
    settings: {
      pattern: yes('corridor', false) ? 'corridor' : yes('spiral', false) ? 'spiral' : 'grid', width: n('corridorwidth', d.width), fromOvershoot: yes('optimizefordistance', false),
      camera: text('camera') ?? '', altitude: n('alt', d.altitude, units.dist.multiplier), angle: n('angle', d.angle), forward: yes('camdir', d.forward),
      speed: n('speed', d.speed, units.speed.multiplier), setSpeed: yes('usespeed', d.setSpeed), takeoffAndLand: yes('autotakeoff', d.takeoffAndLand),
      returnToLaunch: yes('autotakeoff_RTL', d.returnToLaunch), flights: n('splitmission', d.flights), showPhotos: yes('internals', d.showPhotos),
      showFootprints: yes('footprints', d.showFootprints), lineDistance: n('dist', d.lineDistance), overshoot: [n('overshoot1', 0), n('overshoot2', 0)],
      leadIn: [n('leadin', 0), n('leadin2', 0)], startFrom: START_FROM.includes(from as StartFrom) ? (from as StartFrom) : d.startFrom,
      overlap: n('overlap', d.overlap), sidelap: n('sidelap', d.sidelap), photoDistance: n('spacing', d.photoDistance), crossGrid: yes('crossgrid', d.crossGrid),
      delay: n('copter_delay', d.delay), holdHeading: yes('copter_headinghold_chk', d.holdHeading), heading: n('copter_headinghold', d.heading), spline: yes('copter_spline', d.spline),
      minLaneSeparation: n('minlaneseparation', d.minLaneSeparation), clockwiseLaps: n('clockwiseLaps', d.clockwiseLaps), laps: n('laps', d.laps), closeFirstLap: yes('matchPerimeter', d.closeFirstLap),
      trigger: yes('trigdist', false) ? 'distance' : yes('digicam', false) ? 'digicam' : yes('repeatservo', false) ? 'repeat servo' : 'set servo', onlyLines: yes('breaktrigdist', d.onlyLines),
      repeatServo: { servo: n('repeatservo_no', d.repeatServo.servo), pwm: n('repeatservo_pwm', d.repeatServo.pwm), seconds: n('repeatservo_cycle', d.repeatServo.seconds) },
      setServo: { servo: n('setservo_no', d.setServo.servo), low: n('setservo_low', d.setServo.low), high: n('setservo_high', d.setServo.high) },
    },
  }
}
