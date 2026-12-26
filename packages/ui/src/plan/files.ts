/** Files of every kind the plan takes, by button or dropped on the map. TP FlightPlanner.cs BUT_loadwpfile_Click, SaveFile_Click, LoadKMLFile, LoadSHPFile. */
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { fenceRows } from '@tgcs/core/mission/editor.ts'
import { readFence, readMissionFile, readRally, writeMissionJson, writeWaypoints } from '@tgcs/core/mission/files.ts'
import { openKml, readKmlMission } from '@tgcs/core/mission/kml.ts'
import { newItem } from '@tgcs/core/mission/items.ts'
import type { MissionItem, MissionType } from '@tgcs/core/mission/item.ts'
import { readPolyFile, writePolyFile } from '@tgcs/core/mission/polygons.ts'
import { readShapeMission, readShapePolygons, type ShapeFiles } from '@tgcs/core/mission/shp.ts'
import { confirm, showError, showMessage, toast } from '../components/index.ts'
import { addPoi } from '../map/poi/store.ts'
import { desktop, readSetting, writeSetting } from '../stores/index.ts'
import { editor, plan } from './context.ts'
import { showPlan } from './edit.ts'
import { fit, zoomToPlan } from './view.ts'

export interface PlanFile { name: string; data: Uint8Array }
const FOLDER = 'WPFileDirectory'
const extension = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const textOf = (f: PlanFile): string => new TextDecoder().decode(f.data)
const ALL = ['txt', 'waypoints', 'shp', 'plan', 'kml', 'kmz', 'mission', 'fen', 'ral', 'poly']

/** A file's own sidecars, whatever the case of their endings. */
export function shapeOf(files: readonly PlanFile[], shp: PlanFile): ShapeFiles {
  const stem = shp.name.slice(0, -4).toLowerCase()
  const beside = (end: string) => files.find((f) => f.name.toLowerCase() === stem + end)
  const dbf = beside('.dbf'), prj = beside('.prj')
  return { shp: shp.data, ...(dbf && { dbf: dbf.data }), ...(prj && { prj: textOf(prj) }) }
}
/** What a file has for a plan. `type`: which one it is for, where its ending or its items say so; else the one shown. */
export interface ReadPlan {
  type: MissionType | undefined
  home?: MissionItem
  items: MissionItem[]
  pois: { lat: number; lng: number; name: string }[]
  errors: string[]
}
const typeOf = (items: readonly MissionItem[]): MissionType | undefined => {
  const c = items[0]?.command
  if (c === undefined) return undefined
  return c === MAV_CMD.RALLY_POINT ? 2 : (c >= MAV_CMD.FENCE_RETURN_POINT && c < MAV_CMD.RALLY_POINT) || c === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION ? 1 : 0
}
/** @throws FormatError */
export function readPlanFile(file: PlanFile, all: readonly PlanFile[], { defaultAlt, frame }: { defaultAlt: number; frame: number }): ReadPlan {
  const waypoint = (p: { lat: number; lng: number; alt?: number }) => newItem(MAV_CMD.WAYPOINT, { frame, lat: p.lat, lng: p.lng, alt: p.alt || defaultAlt })
  const none = { pois: [], errors: [] }
  switch (extension(file.name)) {
    case 'kml': case 'kmz': {
      const { points, pois } = readKmlMission(openKml(file.data).kml)
      return { type: 0, items: points.map(waypoint), pois, errors: [] }
    }
    case 'shp': return { ...none, type: 0, items: readShapeMission(shapeOf(all, file)).map(waypoint) }
    case 'fen': {
      const { returnPoint, corners } = readFence(textOf(file))
      return { ...none, type: 1, items: [newItem(MAV_CMD.FENCE_RETURN_POINT, { ...returnPoint }), ...(corners.length >= 3 ? fenceRows(corners, MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, 0) : [])] }
    }
    case 'ral': return { ...none, type: 2, items: readRally(textOf(file)) }
    default: {
      const { home, items, errors } = readMissionFile(textOf(file))
      return { type: typeOf(items), home, items, pois: [], errors }
    }
  }
}

/** Puts files into the plan; `append` after what is there. */
export async function takeFiles(files: readonly PlanFile[], append = false): Promise<void> {
  const main = files.filter((f) => ALL.includes(extension(f.name)))
  if (!main.length) return showMessage('Load File', `${files[0]?.name ?? 'This'} isn't a file a plan can be loaded from.`)
  for (const [n, file] of main.entries()) {
    try {
      if (extension(file.name) === 'poly') {
        takePolygons(readPolyFile(textOf(file)))
        continue
      }
      const { defaultAlt, altMode } = editor.settings
      const found = readPlanFile(file, files, { defaultAlt: defaultAlt || 100, frame: altMode })
      if (found.errors.length) await showMessage('Load File', `${found.errors.length === 1 ? 'A line' : `${found.errors.length} lines`} of ${file.name} could not be read:\n${found.errors.slice(0, 10).join('\n')}`)
      if (!found.items.length && !found.pois.length) {
        await showMessage('Load File', `There is nothing for a plan in ${file.name}.`)
        continue
      }
      if (found.items.length && found.type !== undefined) showPlan(found.type)
      if (found.items.length) editor.load(found.items, append || n > 0)
      for (const p of found.pois) addPoi(p)
      const { home } = found
      if (home && home.lat !== 0 && !append && editor.type === 0 && (editor.home?.lat !== home.lat || editor.home.lng !== home.lng)
        && await confirm({ title: 'Reset Home Coords', text: 'Reset Home to loaded coords', action: 'OK', showAgain: 'RESET_HOME_FROM_LOADED_COORDS' }))
        editor.setHome({ lat: home.lat, lng: home.lng, alt: home.alt })
      if (found.items.length) zoomToPlan()
      else if (plan().map) fit(plan().map!, found.pois)
      toast({ tone: 'success', title: `Loaded ${file.name}` })
    } catch (e) {
      await showError(`${file.name} could not be loaded`, e)
    }
  }
}
async function open(title: string, name: string, extensions: string[]): Promise<PlanFile[] | undefined> {
  const folder = readSetting(FOLDER, '')
  try {
    const found = await desktop.call('file.openFiles', { title, filters: [{ name, extensions }], ...(folder && { folder }), multiple: false })
    if (!found) return undefined
    writeSetting(FOLDER, found.folder)
    return found.files
  } catch (e) {
    await showError(title, e)
    return undefined
  }
}
export async function loadPlan(append = false): Promise<void> {
  const files = await open(append ? 'Load and Append' : 'Load WP File', 'All Supported Types', ALL.filter((e) => e !== 'poly'))
  if (files) await takeFiles(files, append)
}
export async function loadKml(): Promise<void> {
  const files = await open('Load KML File', 'Google Earth KML', ['kml', 'kmz'])
  if (files) await takeFiles(files)
}
export async function loadShape(): Promise<void> {
  const files = await open('Load SHP File', 'Shape file', ['shp'])
  if (files) await takeFiles(files)
}

async function save(title: string, name: string, filters: { name: string; extensions: string[] }[], text: string, byExtension?: Record<string, string>): Promise<void> {
  const folder = readSetting(FOLDER, '')
  try {
    const saved = await desktop.call('file.save', { title, name, filters, text, ...(folder && { folder }), ...(byExtension && { byExtension }) })
    if (!saved) return
    writeSetting(FOLDER, saved.path.replace(/[\\/][^\\/]*$/, ''))
    toast({ tone: 'success', title: `Saved ${saved.path.split(/[\\/]/).pop()}` })
  } catch (e) {
    await showError(title, e)
  }
}
export async function savePlan(): Promise<void> {
  const { home, rows, type } = editor
  const text = writeWaypoints(home, rows)
  // TP's own JSON has no plan type, so a fence or rally points are only saved as waypoints
  if (type !== 0) return save('Save File', type === 1 ? 'fence.waypoints' : 'rally.waypoints', [{ name: type === 1 ? 'Fence' : 'Rally', extensions: ['waypoints', 'txt'] }], text)
  return save('Save File', 'mission.waypoints', [{ name: 'Mission', extensions: ['waypoints', 'txt'] }, { name: 'Mission JSON', extensions: ['mission'] }], text, { mission: writeMissionJson(home, rows) })
}

// ---- polygons ----

function takePolygons(shapes: ReturnType<typeof readPolyFile>): void {
  const keys = editor.addPolygons(shapes)
  if (!keys.length) return void showMessage('Load Polygon', 'There is no polygon in the file.')
  plan().selectPolygon({ kind: 'polygon', key: keys[0]! })
  const { map } = plan()
  if (map) fit(map, shapes.flat())
}
export async function loadPolygon(): Promise<void> {
  const files = await open('Load Polygon', 'Polygon', ['poly'])
  if (!files?.[0]) return
  try {
    takePolygons(readPolyFile(textOf(files[0])))
  } catch (e) {
    await showError(`${files[0].name} could not be loaded`, e)
  }
}
export async function loadShapePolygon(): Promise<void> {
  const files = await open('Load Polygon', 'Shape file', ['shp'])
  const shp = files?.find((f) => extension(f.name) === 'shp')
  if (!files || !shp) return
  try {
    takePolygons(readShapePolygons(shapeOf(files, shp)))
  } catch (e) {
    await showError(`${shp.name} could not be loaded`, e)
  }
}
export async function savePolygon(): Promise<void> {
  const shapes = editor.polygons.map((p) => p.corners)
  if (!shapes.length) return
  const { version } = await desktop.call('app.info', {}).catch(() => ({ version: '' }))
  await save('Save Polygon', 'polygon.poly', [{ name: 'Polygon', extensions: ['poly'] }], writePolyFile(shapes, version))
}
