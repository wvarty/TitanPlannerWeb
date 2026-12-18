import { expect, test } from 'vitest'
import { FACE_MAP_DEFAULTS } from '../../src/grid/face-map.ts'
import { loadFace, loadSimple, loadSurvey, saveFace, saveSimple, saveSurvey } from '../../src/grid/settings.ts'
import { SURVEY_DEFAULTS, type SurveySettings } from '../../src/mission/survey-mission.ts'
import { displayUnits } from '../../src/util/units.ts'

const si = displayUnits()
const feet = displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'mph' })
// longest from south to north
const area = [{ lat: 0, lng: 0 }, { lat: 0.004, lng: 0 }, { lat: 0.004, lng: 0.002 }, { lat: 0, lng: 0.002 }]
const from = (o: Record<string, string>) => (key: string) => o[key] ?? ''

test('a first survey has TP’s defaults, along the longest side', () => {
  expect(loadSurvey(from({}), si, area, false)).toEqual({ ...SURVEY_DEFAULTS, angle: loadSurvey(from({}), si, area, false).angle })
  expect(loadSurvey(from({}), si, area, false).angle % 180).toBe(0)
  expect(loadSurvey(from({}), si, area, true).speed).toBe(12)
})
test('a survey’s settings come back, altitude and speed by way of the display’s units', () => {
  const s: SurveySettings = {
    ...SURVEY_DEFAULTS, camera: 'Sony A6000, 16mm', altitude: 80, speed: 9, pattern: 'spiral', overshoot: [10, -5], leadIn: [3, 4], startFrom: 'TopLeft', trigger: 'set servo', onlyLines: false,
    holdHeading: true, spline: true, delay: 1.5, minLaneSeparation: 2, laps: 7, clockwiseLaps: -1, showFootprints: true, setServo: { servo: 9, low: 1000, high: 2000 }, returnToLaunch: false,
  }
  for (const units of [si, feet]) {
    const kept = saveSurvey(s, units)
    const back = loadSurvey(from(kept), units, area, false)
    expect(back.altitude).toBeCloseTo(80, 4)
    expect(back.speed).toBeCloseTo(9, 4)
    expect({ ...back, altitude: 0, speed: 0, angle: 0 }).toEqual({ ...s, altitude: 0, speed: 0, angle: 0 })
  }
  expect(saveSurvey(s, feet)['grid_alt']).toBe('262.467192')
  expect(saveSurvey(s, si)).toMatchObject({ grid_trigdist: 'False', grid_usespeed: 'False', grid_autotakeoff: 'True', grid_overshoot2: '-5' })
})
test('TP’s own settings are read, and what doesn’t fit is left', () => {
  const s = loadSurvey(from({ grid_camera: 'GoPro', grid_alt: '0', grid_overlap: 'x', grid_sidelap: '70', grid_trigdist: 'False', grid_digicam: 'True', grid_startfrom: 'Point' }), si, area, false)
  expect(s).toMatchObject({ camera: 'GoPro', altitude: 100, overlap: 50, sidelap: 70, trigger: 'digicam', startFrom: 'Home' })
})
test('Simple Grid’s come back, and a large area starts with lines a tenth of its side apart', () => {
  const first = loadSimple(from({}), si, area)
  expect(first.lineDistance).toBeCloseTo(Math.sqrt(444.8 * 222.4) / 10, 0)
  const s = { ...first, altitude: 60, overshoot: [5, 6] as const, photos: false, speed: 7.5 }
  const back = loadSimple(from(saveSimple(s, feet)), feet, area)
  expect(back).toMatchObject({ photos: false, overshoot: [5, 6] })
  expect(back.altitude).toBeCloseTo(60, 4)
  expect(back.speed).toBeCloseTo(7.5, 4)
})
test('Face Map’s come back', () => {
  const s = { ...FACE_MAP_DEFAULTS, camera: 'GoPro', benches: 3, distance: 12, trigger: 'repeat servo' as const, otherSide: true }
  const back = loadFace(from(saveFace(s, feet)), feet)
  expect(back.distance).toBeCloseTo(12, 4)
  expect({ ...back, distance: 0, benchHeight: 0, speed: 0 }).toEqual({ ...s, distance: 0, benchHeight: 0, speed: 0 })
  expect(loadFace(from({}), si)).toEqual(FACE_MAP_DEFAULTS)
})
