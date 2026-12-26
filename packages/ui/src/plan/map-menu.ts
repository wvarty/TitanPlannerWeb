/** The map's menu. TP GCSViews/FlightPlanner.cs contextMenuStrip1, in the mock's groups. */
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MenuEntry } from '../components/index.ts'
import { poiMenu } from '../map/poi/PoiLayer.tsx'
import { readSetting, useVehicles, writeSetting } from '../stores/index.ts'
import { editor, plan, usePlanScreen, type PlanEntry } from './context.ts'
import * as edit from './edit.ts'
import { entriesIn } from './extensions.ts'
import { loadPolygon, loadShapePolygon, savePolygon } from './files.ts'
import { showKmlOverlay, clearKmlOverlays, hasKmlOverlays } from './kml-overlay.tsx'
import { prefetch, prefetchPath, rotateMap, measure } from './map-tools.tsx'
import { corner, removeCorner, type Target } from './PlanLayers.tsx'
import { useDrawing } from './drawing.ts'
import { placeHome } from './state.ts'
import { openStyleEditor } from './StyleEditor.tsx'
import { zoomToHome, zoomToPlan, zoomToVehicle } from './view.ts'
import { viewKml } from '../windows/outputs/web.ts'

/** The parts' own entries for a place, where the plan shown is one of theirs. */
export function partEntries(place: PlanEntry['in'][number], at: LatLng): MenuEntry[] {
  const now = plan()
  return entriesIn(place).filter((e) => (e.types ?? [0]).includes(now.type))
    .map((e) => ({ label: e.label, ...(e.icon && { icon: e.icon }), disabled: e.disabled?.(now) ?? false, onSelect: () => void e.run(plan(), at) }))
}
const connected = () => useVehicles.getState().selected !== undefined

export function insertEntries(at: LatLng): MenuEntry[] {
  if (editor.type === 1) return [
    { label: 'Fence Circle Here', onSelect: () => void edit.addHere(at) },
    { label: 'Fence Circle at Vehicle', disabled: !connected(), onSelect: () => void edit.addAtVehicle() },
    { label: 'Fence Circle Around Home', onSelect: () => void edit.fenceAroundHome() },
    { label: edit.hasReturnPoint() ? 'Move Return Point Here' : 'Return Point Here', onSelect: () => editor.setFenceReturn(at) },
  ]
  if (editor.type === 2) return [
    { label: 'Rally Point Here', onSelect: () => void edit.addHere(at) },
    { label: 'Rally Point at Vehicle', disabled: !connected(), onSelect: () => void edit.addAtVehicle() },
  ]
  const advanced = partEntries('advanced', at)
  return [
    { label: 'Waypoint Here', onSelect: () => void edit.insertWaypoint(at) },
    { label: 'Waypoint at Vehicle', disabled: !connected(), onSelect: () => void edit.addAtVehicle() },
    { label: 'Spline WP', onSelect: () => void edit.insertSpline(at) },
    { label: 'Loiter', items: [
      { label: 'Forever', onSelect: () => edit.loiterForever(at) },
      { label: 'Time', onSelect: () => void edit.loiterTime(at) },
      { label: 'Circles', onSelect: () => void edit.loiterTurns(at) },
    ] },
    { label: 'Jump', items: [{ label: 'Start', onSelect: () => void edit.jumpToStart() }, { label: 'WP #', onSelect: () => void edit.jumpToWaypoint() }] },
    { label: 'Takeoff', onSelect: () => void edit.takeoff() },
    { label: 'Land', onSelect: () => edit.land(at) },
    { label: 'RTL', onSelect: () => edit.returnToLaunch() },
    { label: 'Set ROI', onSelect: () => edit.regionOfInterest(at) },
    ...partEntries('insert', at),
    ...(advanced.length ? ['divider' as const, { label: 'Advanced', items: advanced }] : []),
  ]
}
export const startDrawing = (): void => {
  usePlanScreen.setState({ polygon: undefined })
  useDrawing.setState({ corners: [] })
}
export function polygonEntries(at: LatLng): MenuEntry[] {
  const own = plan().polygon ? partEntries('polygon', at) : []
  return [
    { label: 'Draw a Polygon', onSelect: startDrawing },
    { label: 'Load Polygon', items: [
      { label: 'From File', onSelect: () => void loadPolygon() },
      { label: 'From SHP', onSelect: () => void loadShapePolygon() },
      { label: 'From Current Waypoints', onSelect: () => void edit.polygonFromWaypoints() },
    ] },
    { label: 'Save Polygon', disabled: editor.polygons.length === 0, onSelect: () => void savePolygon() },
    ...(own.length ? ['divider' as const, ...own] : []),
  ]
}
export const zoomEntries = (): MenuEntry[] => [
  { label: 'Zoom to Vehicle', disabled: !connected(), onSelect: zoomToVehicle },
  { label: 'Zoom to Mission', disabled: editor.rows.length === 0, onSelect: zoomToPlan },
  { label: 'Zoom to Home', disabled: !editor.home, onSelect: zoomToHome },
]
export function toolEntries(at: LatLng): MenuEntry[] {
  const legacy = !readSetting('UseWPOverlay2', true)
  return [
    { label: 'Measure Distance', onSelect: () => void measure() },
    { label: 'Rotate Map', onSelect: () => void rotateMap() },
    { label: 'Zoom To', items: zoomEntries() },
    { label: 'Prefetch', onSelect: () => prefetch() },
    { label: 'Prefetch WP Path', disabled: editor.rows.length < 1, onSelect: () => void prefetchPath() },
    { label: 'KML Overlay', onSelect: () => void showKmlOverlay() },
    { label: 'View KML', onSelect: () => void viewKml() },
    ...(hasKmlOverlays() ? [{ label: 'Clear KML Overlay', onSelect: clearKmlOverlays }] : []),
    { label: 'Reverse WPs', disabled: editor.type !== 0 || editor.rows.length < 2, onSelect: () => editor.reverse() },
    ...partEntries('mapTool', at),
    'divider',
    { label: 'Edit Style', disabled: legacy, onSelect: () => openStyleEditor() },
    { label: 'Use Legacy Overlay', checked: legacy, onSelect: () => writeSetting('UseWPOverlay2', legacy) },
  ]
}

/** What Delete takes: the group, the corner pressed last, or the current row. */
export function deletePicked(target?: Target): void {
  const { group, row } = usePlanScreen.getState()
  if (target?.kind === 'corner') return removeCorner(target)
  if (group.size && (target?.kind !== 'row' || group.has(target.key))) return edit.removeRows(group)
  if (target?.kind === 'row') return edit.removeRows([target.key])
  if (corner.now && plan().polygon?.ref.kind === 'polygon') return removeCorner(corner.now)
  if (row !== undefined) edit.removeRows([row])
}
const canDelete = (target?: Target): boolean => {
  const { group, row } = usePlanScreen.getState()
  return target?.kind === 'row' || target?.kind === 'corner' || group.size > 0 || (target === undefined && (row !== undefined || corner.now !== undefined))
}

export function mapEntries(at: LatLng, target: Target | undefined): MenuEntry[] {
  return [
    { label: 'Delete', shortcut: 'Del', tone: 'danger', disabled: !canDelete(target), onSelect: () => deletePicked(target) },
    { label: 'Insert', items: insertEntries(at) },
    poiMenu(at),
    { label: 'Polygon', items: polygonEntries(at) },
    { label: 'Map Tool', items: toolEntries(at) },
    'divider',
    { label: 'Modify Alt', disabled: editor.type === 1 || editor.rows.length === 0, onSelect: () => void edit.modifyAltitudes() },
    { label: 'Enter UTM Coord', onSelect: () => void edit.enterUtm(at) },
    { label: 'Tracker Home', disabled: !connected(), onSelect: () => void edit.trackerHomeHere(at) },
    { label: 'Set Home Here', onSelect: () => void placeHome(at) },
    'divider',
    { label: 'Clear', tone: 'danger', disabled: editor.rows.length === 0, onSelect: edit.clearAll },
  ]
}
