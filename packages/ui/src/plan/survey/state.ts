/** The survey that is open over PLAN: one window for TP's Survey (Grid), SimpleGrid and Face Map. */
import { create } from 'zustand'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { loadFace, loadSimple, loadSurvey, type SimpleSettings } from '@tgcs/core/grid/settings.ts'
import { readFaceMap, type FaceMapSettings } from '@tgcs/core/grid/face-map.ts'
import { CAMERAS, readCameras, withCameras, writeCameras } from '@tgcs/core/mission/cameras.ts'
import { readSurvey } from '@tgcs/core/mission/survey-file.ts'
import type { SurveySettings } from '@tgcs/core/mission/survey-mission.ts'
import type { Camera } from '@tgcs/core/mission/survey.ts'
import { confirm, showError, showMessage } from '../../components/index.ts'
import { desktop, readSetting, readUnits, writeSetting } from '../../stores/index.ts'
import type { Plan, PolygonRef } from '../context.ts'

export type Kind = 'survey' | 'simple' | 'face'
export interface OpenSurvey {
  kind: Kind
  area: LatLng[]
  /** The polygon it is drawn over, to give it the corners moved here */
  ref: PolygonRef | undefined
  survey: SurveySettings
  simple: SimpleSettings
  face: FaceMapSettings
  /** The lens the numbers are for: the camera's, or one typed in */
  lens: Camera
  faceLens: Camera
  /** The heading to hold was set by hand: it doesn't turn with the lines */
  ownHeading: boolean
}
export const useSurvey = create<{ open: OpenSurvey | undefined }>(() => ({ open: undefined }))
export const closeSurvey = () => useSurvey.setState({ open: undefined })
export const changeSurvey = (change: Partial<OpenSurvey>) => useSurvey.setState(({ open }) => ({ open: open && { ...open, ...change } }))

/** Before a camera is chosen. TP GridUI.resx: a Canon S100's */
export const DEFAULT_LENS: Camera = { name: '', focalLength: 5, sensorWidth: 6.16, sensorHeight: 4.62, imageWidth: 4608, imageHeight: 3456 }
/** TP keeps the cameras added in cameras.xml; here the same text is a setting. */
const OWN = 'survey_cameras'
const ownCameras = (): Camera[] => {
  const xml = readSetting(OWN, '')
  try {
    return xml ? readCameras(xml) : []
  } catch (e) {
    console.error('The cameras added were not read', e)
    return []
  }
}
export const allCameras = (): Camera[] => withCameras(ownCameras())
export const lensOf = (name: string): Camera => allCameras().find((c) => c.name === name) ?? { ...DEFAULT_LENS, name }
export function keepCamera(camera: Camera): void {
  const own = ownCameras().filter((c) => c.name !== camera.name)
  writeSetting(OWN, writeCameras([...own, camera]))
}
export const isBuiltIn = (name: string): boolean => CAMERAS.some((c) => c.name === name)

const FILTERS = {
  survey: [{ name: 'Survey', extensions: ['grid'] }],
  face: [{ name: 'Face Map', extensions: ['facemap'] }],
}
/** What the file holds, or undefined where none was chosen. */
export async function openFile(kind: 'survey' | 'face'): Promise<Partial<OpenSurvey> | undefined> {
  try {
    const file = await desktop.call('file.open', { title: 'Load File', filters: FILTERS[kind] })
    if (!file) return undefined
    if (kind === 'survey') {
      const { area, settings } = readSurvey(file.text, readUnits())
      // the heading it holds goes round with the lines until it is set by hand: TP CHK_copter_headinghold_CheckedChanged
      return { area, survey: settings, lens: lensOf(settings.camera), ownHeading: false }
    }
    const { toe, settings } = readFaceMap(file.text, readUnits())
    return { area: toe, face: settings, faceLens: lensOf(settings.camera) }
  } catch (e) {
    showError('The file was not loaded', e)
    return undefined
  }
}
export async function saveFile(kind: 'survey' | 'face', text: string): Promise<void> {
  try {
    await desktop.call('file.save', { title: 'Save File', name: kind === 'survey' ? 'survey.grid' : 'face.facemap', filters: FILTERS[kind], text })
  } catch (e) {
    showError('The file was not saved', e)
  }
}

/** Opens the window over the polygon selected, or the only one there is, or a file. */
export async function startSurvey(p: Plan, kind: Kind): Promise<void> {
  if (kind === 'face' && p.settings.altMode === 10) {
    showMessage('Face Map', 'Terrain following altitude mode cannot be used with the face mapping tool.')
    return
  }
  const only = p.editor.polygons.length === 1 ? p.editor.polygons[0] : undefined
  let area: readonly LatLng[] | undefined = p.polygon?.corners ?? only?.corners
  let ref: PolygonRef | undefined = p.polygon?.ref ?? (only && { kind: 'polygon', key: only.key })
  let loaded: Partial<OpenSurvey> | undefined
  if (!area && p.editor.polygons.length > 1) {
    showMessage('Survey', 'There are several polygons: select the one to survey.')
    return
  }
  if (!area) {
    if (kind === 'simple') {
      showMessage('Simple Grid', 'Please define a polygon.')
      return
    }
    if (!(await confirm({ title: 'Load File', text: 'No polygon defined. Load a file?', action: 'Load a File' }))) return
    loaded = await openFile(kind)
    if (!loaded?.area) return
    area = loaded.area
    ref = undefined
  }
  if (kind !== 'face' && area.length < 3 && !loaded) {
    showMessage('Survey', 'Please define a polygon.')
    return
  }
  const read = (key: string) => readSetting(key, '')
  const units = readUnits()
  const corners = area.map(({ lat, lng }) => ({ lat, lng }))
  const survey = loadSurvey(read, units, corners, p.vehicleClass === 'Plane')
  const face = loadFace(read, units)
  useSurvey.setState({
    open: {
      kind, area: corners, ref, survey: { ...survey, heading: survey.angle }, simple: loadSimple(read, units, corners), face, lens: lensOf(survey.camera), faceLens: lensOf(face.camera), ownHeading: false, ...loaded,
    },
  })
}
