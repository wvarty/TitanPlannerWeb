/**
 * What the parts of the PLAN screen share: the plan, what is selected in it, and how another part joins the screen.
 *
 * A part (survey, generators, autoland) is a file `plan/{survey,autoland,generators}/<name>.plan.ts(x)` that exports
 * `plan: PlanExtension`. It is found by itself (extensions.ts). Its entries are in the Insert button, the map's menu and
 * the polygon's card; its panel is beside the map; its layer is drawn on the map.
 *
 * In a component use `usePlan()`, which renders again with every change. In a handler use `plan()`.
 * Everything is in SI units and degrees; `units` is for showing it.
 */
import { useMemo, useSyncExternalStore, type ComponentType } from 'react'
import type { Map as GlMap } from 'maplibre-gl'
import { create } from 'zustand'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { PlanEditor, type FencePolygon, type Home } from '@tgcs/core/mission/editor.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem, MissionType } from '@tgcs/core/mission/item.ts'
import type { AltMode } from '@tgcs/core/mission/items.ts'
import type { VehicleClass } from '@tgcs/core/state/current-state.ts'
import type { DisplayUnits } from '@tgcs/core/util/units.ts'
import type { IconName } from '../theme/Icon.tsx'
import { useVehicles } from '../stores/index.ts'

/** The plan itself: the mission, the fence and the rally points with their undo. One for the app, so it stays as the screen is left. */
export const editor = new PlanEditor()

/** A plain polygon by its key, or one of the fence by the row it starts at. */
export type PolygonRef = { kind: 'polygon'; key: number } | { kind: 'fence'; start: number }
export interface SelectedPolygon {
  ref: PolygonRef
  corners: readonly LatLng[]
  fence?: FencePolygon
}
/** The bar over the table. Meters. */
export interface PlanSettings {
  wpRadius: number
  /** Below zero turns the other way, as WP_LOITER_RAD */
  loiterRadius: number
  defaultAlt: number
  /** Alt Warn */
  altWarning: number
  altMode: AltMode
  verifyHeight: boolean
  spline: boolean
}
export interface Plan {
  readonly editor: PlanEditor
  /** The plan shown: mission 0, fence 1, rally 2 */
  readonly type: MissionType
  readonly home: Home | undefined
  /** The selected vehicle, if one is connected */
  readonly vehicle: VehicleInfo | undefined
  readonly vehicleClass: VehicleClass
  readonly units: DisplayUnits
  readonly settings: PlanSettings
  /** The PLAN map while it is there */
  readonly map: GlMap | undefined
  readonly polygon: SelectedPolygon | undefined
  /** The key of the table's current row */
  readonly row: number | undefined
  /** Keys of the rows picked with Ctrl on the map */
  readonly group: ReadonlySet<number>
  /** Adds them as one step to undo, at the end or before the row `at` (from 0). Their keys. */
  addItems(items: readonly MissionItem[], at?: number, tag?: string): number[]
  /** All that `fn` changes is one step to undo. */
  undoGroup(fn: () => void): void
  /** undefined for none */
  selectPolygon(ref: PolygonRef | undefined): void
  selectRow(key: number | undefined): void
  /** The panel at the side of the map, by its id; undefined closes it */
  openPanel(id: string | undefined): void
  /** Asks for a click on the map; undefined when Esc was pressed or another was asked for. */
  pickOnMap(prompt: string): Promise<LatLng | undefined>
  /** The ground's height above sea level in meters, undefined where it isn't known. Waits for it. */
  ground(points: readonly LatLng[]): Promise<(number | undefined)[]>
}

// ---- joining the screen ----

export interface PlanEntry {
  id: string
  label: string
  icon?: IconName
  /**
   * `advanced`: Insert > Advanced, in the map's menu and the Insert button. `polygon`: the polygon's menu and card, for
   * the one selected. `mapTool`: the map menu's Map Tool. `map`: a round button on the map.
   */
  in: readonly ('insert' | 'advanced' | 'polygon' | 'mapTool' | 'map')[]
  /** The plans it is for; a mission's only when left out */
  types?: readonly MissionType[]
  /** Shown but not to be pressed */
  disabled?(plan: Plan): boolean
  /** `at`: where the map was right-clicked, or the middle of it from a button */
  run(plan: Plan, at: LatLng): void | Promise<void>
}
export interface PlanPanel {
  id: string
  title: string
  View: ComponentType
  /** Pixels; 360 when left out */
  width?: number
}
export interface PlanExtension {
  entries?: readonly PlanEntry[]
  panels?: readonly PlanPanel[]
  /** Always there, inside the MapView, so useMap() and GeoLayer work in it. For previews, handles and boxes */
  Layer?: ComponentType
  /** Rows that only move with the rest of what they are part of: dragging their marker, alone or in a group, does nothing. */
  ownsRow?(plan: Plan, key: number): boolean
  /** A row was picked: in the table, or by a click on its marker. undefined: none is now. */
  onRowPicked?(plan: Plan, key: number | undefined): void
  /** A click on the map off any marker, before it adds anything: true when it was this part's. */
  onMapClick?(plan: Plan, at: LatLng): boolean
}

// ---- the screen's own state ----

export interface PlanScreenState {
  map: GlMap | undefined
  polygon: PolygonRef | undefined
  row: number | undefined
  group: ReadonlySet<number>
  panel: string | undefined
  pick: { prompt: string; done(at: LatLng | undefined): void } | undefined
  settings: PlanSettings
  /** What the vehicle was last, kept as it leaves: the plan stays a plane's */
  vehicleClass: VehicleClass
  ground: (points: readonly LatLng[]) => Promise<(number | undefined)[]>
}
export const usePlanScreen = create<PlanScreenState>(() => ({
  map: undefined, polygon: undefined, row: undefined, group: new Set(), panel: undefined, pick: undefined, vehicleClass: 'Unknown',
  settings: { wpRadius: 30, loiterRadius: 45, defaultAlt: 100, altWarning: 0, altMode: 3, verifyHeight: false, spline: false },
  ground: (points) => Promise.resolve(points.map(() => undefined)),
}))

let version = 0
editor.onChange(() => { version++ })
/** Renders again with every change to the plan. */
export function useEditor(): PlanEditor {
  useSyncExternalStore(subscribe, () => version)
  return editor
}
const subscribe = (cb: () => void) => editor.onChange(cb)

const classes: Readonly<Record<string, VehicleClass>> = { ArduPlane: 'Plane', Ateryx: 'Plane', ArduRover: 'Rover', ArduCopter2: 'Copter', ArduSub: 'Copter', ArduTracker: 'Tracker' }
/** As the state's `vehicleClass`. */
export const vehicleClassOf = (v: VehicleInfo): VehicleClass => classes[v.firmware] ?? 'Unknown'

const same = (a: PolygonRef | undefined, b: PolygonRef | undefined) => JSON.stringify(a) === JSON.stringify(b)
function selected(ref: PolygonRef | undefined): SelectedPolygon | undefined {
  if (!ref) return undefined
  if (ref.kind === 'polygon') {
    const polygon = editor.polygon(ref.key)
    return polygon && { ref, corners: polygon.corners }
  }
  const fence = editor.fencePolygons.find((f) => f.start === ref.start)
  return fence && { ref, corners: fence.corners, fence }
}

const actions = {
  addItems: (items: readonly MissionItem[], at?: number, tag?: string) => editor.addItems(items, at, tag),
  undoGroup: (fn: () => void) => editor.group(fn),
  selectPolygon(ref: PolygonRef | undefined) {
    if (!same(ref, usePlanScreen.getState().polygon)) usePlanScreen.setState({ polygon: ref })
  },
  selectRow: (row: number | undefined) => usePlanScreen.setState({ row }),
  openPanel: (panel: string | undefined) => usePlanScreen.setState({ panel }),
  pickOnMap(prompt: string): Promise<LatLng | undefined> {
    usePlanScreen.getState().pick?.done(undefined)
    return new Promise((resolve) => {
      const pick = {
        prompt,
        done(at: LatLng | undefined) {
          if (usePlanScreen.getState().pick === pick) usePlanScreen.setState({ pick: undefined })
          resolve(at)
        },
      }
      usePlanScreen.setState({ pick })
    })
  },
  ground: (points: readonly LatLng[]) => usePlanScreen.getState().ground(points),
}
function assemble(s: PlanScreenState, vehicle: VehicleInfo | undefined): Plan {
  return {
    editor, type: editor.type, home: editor.home, vehicle, vehicleClass: s.vehicleClass, units: editor.settings.units, settings: s.settings,
    map: s.map, polygon: selected(s.polygon), row: s.row, group: s.group, ...actions,
  }
}
const vehicleNow = (): VehicleInfo | undefined => {
  const { selected, vehicles } = useVehicles.getState()
  return selected === undefined ? undefined : vehicles[selected]
}
/** The plan as it is now, for a handler. */
export const plan = (): Plan => assemble(usePlanScreen.getState(), vehicleNow())
/** The plan for a component: it renders again with every change to it. */
export function usePlan(): Plan {
  const now = useSyncExternalStore(subscribe, () => version)
  const state = usePlanScreen()
  const vehicle = useVehicles((s) => (s.selected === undefined ? undefined : s.vehicles[s.selected]))
  // the editor is changed in place: `now` stands for it
  return useMemo(() => assemble(state, vehicle), [state, vehicle, now])
}

