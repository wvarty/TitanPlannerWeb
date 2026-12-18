import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { covers, inEffect, isOver, parseAreas, parseNotice, tfrStatus } from '../../src/outputs/tfr.ts'
import { NoFlyZones, readHongKong, readKmz } from '../../src/outputs/nofly.ts'
import { airportsNear, readOurAirports } from '../../src/outputs/airports.ts'

const Utc = (month: number, day: number, hour: number, minute = 0, year = 2026) => Date.UTC(year, month - 1, day, hour, minute)
const feature = (key: string, geometry: string) => `{"type":"Feature","geometry":${geometry},"properties":{"NOTAM_KEY":"${key}","LAST_MODIFICATION_DATETIME":"202612160213"}}`
const features = (...f: string[]) => `{"type":"FeatureCollection","features":[${f.join(',')}]}`
const Triangle = '{"type":"Polygon","coordinates":[[[-80.5,28.5],[-80.0,28.5],[-80.0,29.0],[-80.5,28.5]]]}'
const points = '<Avx><geoLat>39.35990574N</geoLat><geoLong>077.03638889W</geoLong></Avx><Avx><geoLat>14.50000000S</geoLat><geoLong>144.75000000E</geoLong></Avx><Avx><geoLat>39.00000000N</geoLat><geoLong>077.50000000W</geoLong></Avx>'
const group = (schedule: string, p = points) => `<TFRAreaGroup><abdMergedArea>${p}</abdMergedArea>${schedule}</TFRAreaGroup>`
const schedule = (from?: string, to?: string, dailyFrom?: string, dailyTo?: string) =>
  `<ScheduleGroup><isTimeSeparate>${dailyFrom ? 'TRUE' : 'FALSE'}</isTimeSeparate>${from ? `<dateEffective>${from}</dateEffective>` : ''}${to ? `<dateExpire>${to}</dateExpire>` : ''}${dailyFrom ? `<startTime>${dailyFrom}</startTime><endTime>${dailyTo}</endTime>` : ''}</ScheduleGroup>`
const area = (s: string) => {
  const [a, ...more] = parseNotice(`<XNOTAM-Update>${group(s)}</XNOTAM-Update>`)
  expect(more).toEqual([])
  return a!
}

describe('USTFRTests', () => {
  it('TheMapServersAreasAreGroupedByNotice', () => {
    const n = parseAreas(features(feature('6/3494-1-FDC-F', Triangle), feature('6/2481-1-FDC-F', Triangle), feature('6/2481-1-FDC-F', Triangle)))
    expect(n.map((a) => a.id)).toEqual(['6/3494', '6/2481'])
    expect(n.map((a) => a.areas.length)).toEqual([1, 2])
    expect(n[0]!.modified).toBe('202612160213')
    expect(n[0]!.areas[0]!.points[0]).toEqual({ lat: 28.5, lng: -80.5 })
  })
  it('AMultiPolygonIsAnAreaForEachAndANoticeWithoutOneIsLeftOut', () => {
    const n = parseAreas(features(feature('6/1-1-FDC-F', '{"type":"MultiPolygon","coordinates":[[[[1,2],[3,4],[5,6]]],[[[1,2],[3,4],[5,6]]]]}'), feature('6/2-1-FDC-F', 'null')))
    expect(n.map((a) => a.areas.length)).toEqual([2])
  })
  it('AnAnswerWithNoTfrsIsAnError', () => {
    expect(() => parseAreas(features())).toThrow('no TFRs')
    expect(() => parseAreas('{"error":"down"}')).toThrow('no TFRs')
  })
  it('OnlyTheMapServersOutlineCountsAsInEffect', () => {
    const a = parseAreas(features(feature('6/1-1-FDC-F', Triangle)))[0]!.areas[0]!
    expect([inEffect(a, Utc(12, 16, 0)), isOver(a, Utc(12, 16, 0))]).toEqual([true, false])
  })
  it('ANoticesPointsTakeTheirHemispheres', () => { expect(area('').points.slice(0, 2)).toEqual([{ lat: 39.35990574, lng: -77.03638889 }, { lat: -14.5, lng: 144.75 }]) })
  it('AnAreaIsInEffectFromItsStartUntilItsEndInUtc', () => {
    const a = area(schedule('2026-12-20T08:22:00', '2026-12-20T11:49:00'))
    expect([inEffect(a, Utc(12, 20, 8, 21)), inEffect(a, Utc(12, 20, 8, 22)), isOver(a, Utc(12, 20, 11, 48)), inEffect(a, Utc(12, 20, 11, 49)), isOver(a, Utc(12, 20, 11, 49))]).toEqual([false, true, false, false, true])
  })
  it('AMissingStartOrEndIsNoLimit', () => {
    const started = area(schedule('2025-05-06T23:30:00'))
    expect([inEffect(started, Utc(1, 1, 0, 0, 2030)), isOver(started, Utc(1, 1, 0, 0, 2030))]).toEqual([true, false])
    expect(inEffect(area(schedule(undefined, '2027-01-01T05:59:00')), Utc(1, 1, 0, 0, 2020))).toBe(true)
    expect(inEffect(area(''), Utc(12, 16, 0))).toBe(true)
  })
  it('DailyHoursAreInEffectEachDayBetweenItsDates', () => {
    const a = area(schedule('2026-11-30T12:00:00', '2026-12-18T22:00:00', '2026-11-29T12:00:00', '2026-12-17T22:00:00'))
    expect([inEffect(a, Utc(12, 5, 12)), inEffect(a, Utc(12, 5, 22)), isOver(a, Utc(12, 5, 22)), inEffect(a, Utc(11, 29, 13)), isOver(a, Utc(12, 18, 22))]).toEqual([true, false, false, false, true])
  })
  it('DailyHoursCanPassMidnight', () => {
    const a = area(schedule('2026-12-14T14:00:00', '2026-12-19T02:00:00', '2026-12-14T14:00:00', '2026-12-19T02:00:00'))
    expect([inEffect(a, Utc(12, 15, 23)), inEffect(a, Utc(12, 16, 1)), inEffect(a, Utc(12, 16, 2))]).toEqual([true, true, false])
  })
  it('ANoticeWithAnAreaInWordsOnlyGivesNone', () => { expect(parseNotice(`<XNOTAM-Update>${group('')}${group('', '<txtRmk/>')}</XNOTAM-Update>`)).toEqual([]) })
  it('TheUsAndItsTerritoriesAreCovered', () => {
    expect([[38.9, -77], [64.3, -149.2], [21.3, -157.9], [18.4, -66.1], [13.5, 144.8], [51.5, -0.1], [-35.4, 149.2]].map(([a, b]) => covers(a!, b!))).toEqual([true, true, true, true, true, false, false])
  })
  it('TheStatusSaysHowOldTheyAreAndWhenTheFaaCantBeReached', () => {
    const t = new Date(Utc(12, 16, 6)).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
    expect(tfrStatus(Utc(12, 16, 6), false)).toContain(t)
    expect(tfrStatus(Utc(12, 16, 6), true)).toMatch(/can’t be reached.*/)
    expect(tfrStatus(Utc(12, 16, 6), true)).toContain(t)
    expect(tfrStatus(undefined, true)).toContain('no TFRs')
  })
})

describe('no-fly zones and airports', () => {
  const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><Snippet/><Polygon><outerBoundaryIs><LinearRing><coordinates>18,-34,0 19,-34,0 19,-33,0 18,-34,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
    <Placemark><MultiGeometry><LineString><coordinates>28,-26,0 28.1,-26,0</coordinates></LineString></MultiGeometry></Placemark></Document></kml>`
  it('come from a KMZ, those near the place', () => {
    const zones = new NoFlyZones()
    zones.add(readKmz(zipSync({ 'doc.kml': strToU8(kml) })))
    expect(zones.near({ lat: -33.9, lng: 18.4 })).toMatchObject([{ area: true, points: [{ lat: -34, lng: 18 }, {}, {}, {}] }])
    expect(zones.near({ lat: -26.2, lng: 28 })).toMatchObject([{ area: false }])
    expect(zones.near({ lat: 51, lng: 0 })).toEqual([])
  })
  it('come from Hong Kong’s GeoJSON', () => {
    expect(readHongKong('{"features":[{"type":"Feature","properties":{"name":"VHHH","description":"d"},"geometry":{"type":"Polygon","coordinates":[[[113.9,22.3],[114,22.3],[114,22.4],[113.9,22.3]]]}},{"geometry":null}]}'))
      .toEqual([{ name: 'VHHH', description: 'd', area: true, points: [{ lat: 22.3, lng: 113.9 }, { lat: 22.3, lng: 114 }, { lat: 22.4, lng: 114 }, { lat: 22.3, lng: 113.9 }] }])
  })
  it('leave out the small airports', () => {
    const all = readOurAirports('"id","ident","type","name","latitude_deg","longitude_deg"\n1,"YSCB","medium_airport","Canberra, the ""capital""",-35.3069,149.1950\n2,"00AK","small_airport","Lowell",59.9,-151.6\n3,"EGLL","large_airport","Heathrow",51.4706,-0.461941\n4,"EGLLX","large_airport","X",51,0\n')
    expect(all.map((a) => a.name)).toEqual(['Canberra, the "capital"', 'Heathrow'])
    expect(airportsNear(all, { lat: -35.4, lng: 149 })).toEqual([{ name: 'Canberra, the "capital"', lat: -35.3069, lng: 149.195, radius: 5559 }])
    expect(airportsNear(all, { lat: 51.5, lng: 0 })[0]!.radius).toBe(9000)
  })
})
