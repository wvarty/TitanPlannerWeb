/** The bar's settings, TP's keys in the display's units, and the plan's home. */
import { create } from 'zustand'
import { fenceFrom, fenceAreas, type Fence } from '@tgcs/core/mission/fence-check.ts'
import { altModeOf } from '@tgcs/core/mission/items.ts'
import type { ExtraCommands } from '@tgcs/core/mission/commands.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { link, readField, readParam, readSetting, readUnits, useVehicles, writeSetting } from '../stores/index.ts'
import { editor, usePlanScreen, type PlanSettings } from './context.ts'
import { ground } from './ground.ts'

const rounded = (v: number) => Number(v.toFixed(2))
/** Changes some of the bar, for the plan and for the next start. Meters. */
export function setPlanSettings(change: Partial<PlanSettings>): void {
  const settings = { ...usePlanScreen.getState().settings, ...change }
  usePlanScreen.setState({ settings })
  const { wpRadius, defaultAlt, altMode, verifyHeight, spline } = settings
  editor.configure({ wpRadius, defaultAlt, altMode, verifyHeight, spline })
  const { alt, dist } = readUnits()
  if (change.wpRadius !== undefined) writeSetting('TXT_WPRad', rounded(wpRadius * dist.multiplier))
  if (change.loiterRadius !== undefined) writeSetting('TXT_loiterrad', rounded(settings.loiterRadius * dist.multiplier))
  if (change.defaultAlt !== undefined) writeSetting('TXT_DefaultAlt', rounded(defaultAlt * alt.multiplier))
  if (change.altWarning !== undefined) writeSetting('fpminaltwarning', rounded(settings.altWarning * alt.multiplier))
  if (change.altMode !== undefined) writeSetting('FPaltmode', altMode)
}
/** TP's PlannerExtraCommand and PlannerExtraCommandIDs: the user's own commands, as JSON. */
export function extraCommands(labels: string, ids: string): ExtraCommands | undefined {
  const read = (text: string): Record<string, unknown> => {
    try {
      const o: unknown = JSON.parse(text || '{}')
      return typeof o === 'object' && o !== null && !Array.isArray(o) ? (o as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const names = Object.entries(read(labels)).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((l) => typeof l === 'string'))
  if (!names.length) return undefined
  return { labels: Object.fromEntries(names), ids: Object.fromEntries(Object.entries(read(ids)).filter((e): e is [string, number] => typeof e[1] === 'number')) }
}

let started = false
/** Once, as the screen is first opened: what was set the last time. */
export function startPlan(): void {
  if (started) return
  started = true
  const { alt, dist } = readUnits()
  const settings: PlanSettings = {
    // TP's designer has these, in whatever unit
    wpRadius: readSetting('TXT_WPRad', 30) / dist.multiplier, loiterRadius: readSetting('TXT_loiterrad', 45) / dist.multiplier,
    defaultAlt: readSetting('TXT_DefaultAlt', 100) / alt.multiplier, altWarning: readSetting('fpminaltwarning', 0) / alt.multiplier,
    altMode: altModeOf(readSetting('FPaltmode', 3)) ?? 3, verifyHeight: false, spline: false,
  }
  usePlanScreen.setState({ settings, ground: ground.fetch })
  const { wpRadius, defaultAlt, altMode } = settings
  editor.configure({ units: readUnits(), wpRadius, defaultAlt, altMode, terrain: ground.at, extraCommands: extraCommands(readSetting('PlannerExtraCommand', ''), readSetting('PlannerExtraCommandIDs', '')) ?? { labels: {}, ids: {} } })
  const home = { lat: readSetting('TXT_homelat', 0), lng: readSetting('TXT_homelng', 0), alt: readSetting('TXT_homealt', 0) / alt.multiplier }
  if (!editor.home && (home.lat !== 0 || home.lng !== 0)) editor.setHome(home)
  let kept = editor.home
  editor.onChange(() => {
    // a file loaded has its own altitude frame go on
    const mode = editor.settings.altMode
    if (mode !== usePlanScreen.getState().settings.altMode) setPlanSettings({ altMode: mode })
    if (editor.home === kept) return
    kept = editor.home
    writeSetting('TXT_homelat', kept?.lat ?? null)
    writeSetting('TXT_homelng', kept?.lng ?? null)
    writeSetting('TXT_homealt', kept ? rounded(kept.alt * readUnits().alt.multiplier) : null)
    // the FLY map shows it until the vehicle has a home of its own; nothing is sent
    const vehicle = useVehicles.getState().selected
    if (kept && vehicle !== undefined) link.call('plan.places', { vehicle, home: kept }).catch(console.error)
  })
}
/** Home where it was clicked or dragged, at the ground's height, which may have to be fetched first. */
export async function placeHome(p: LatLng): Promise<void> {
  if (ground.at(p) === undefined) await ground.fetch([p]).catch(() => undefined)
  editor.placeHome(p)
}

/** How the vehicle's fence is set, with the areas given. TP TerrainProfilePanel.cs, FlightPlanner.MapOverlay.cs. */
export function vehicleFence(items: readonly MissionItem[]): Fence {
  const has = (name: string) => readField<{ geofence?: boolean }>(name)?.geofence
  return fenceFrom((name) => readParam(name)?.value, has('sensors_present') ? has('sensors_enabled') === true : undefined, fenceAreas(items))
}

/** Where the pointer is: on the map, or along the terrain profile in meters. Each shows the other's. */
export const usePointer = create<{ at: LatLng | undefined; distance: number | undefined }>(() => ({ at: undefined, distance: undefined }))
