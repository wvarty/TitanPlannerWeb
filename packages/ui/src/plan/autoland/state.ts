/** The fixed wing autoland sequences of the mission, and the one being edited. TP GCSViews/FlightPlanner.Autoland.cs. The table stays the mission: a sequence is found in its rows. */
import { create } from 'zustand'
import {
  AUTOLAND_DEFAULTS, autolandFingerprint, autolandRadius, AUTOLAND_ROW, DEFAULT_OBSTACLE_HEIGHT, findAutolands, holdForObstacle, isInBox, layOutAutoland, sameFingerprint, takeoffHeading, type AutolandLayout,
  type AutolandParams,
} from '@tgcs/core/mission/autoland.ts'
import { distanceOf, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { confirm } from '../../components/index.ts'
import { readParam, readSetting, writeSetting } from '../../stores/index.ts'
import { plan, usePlanScreen, type Plan } from '../context.ts'

export const PANEL = 'autoland'
const ROWS = Object.keys(AUTOLAND_ROW).length
const CONVERTED = 'autoland_converted'
const CONVERTED_KEPT = 200

interface State {
  /** The key of its DO_LAND_START row, and where its LAND is, should the rows have come from elsewhere since */
  selected: { key: number; land: LatLng } | undefined
  drag: { key: number; layout: AutolandLayout } | undefined
  /** Box widths, which no row carries, by LAND */
  widths: Readonly<Record<string, number>>
}
export const useAutoland = create<State>(() => ({ selected: undefined, drag: undefined, widths: {} }))
const landKey = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`
const converted = () => readSetting(CONVERTED, '').split(';').filter(Boolean)
const rounded = (v: number) => Number(v.toFixed(6))

export interface Sequence { key: number; start: number; layout: AutolandLayout }
export function sequencesOf(p: Plan): Sequence[] {
  if (p.type !== 0) return []
  const { widths } = useAutoland.getState()
  const boxWidth = (land: LatLng) => widths[landKey(land)] ?? readSetting('autoland_box_width', AUTOLAND_DEFAULTS.boxWidth)
  return findAutolands(p.editor.items(), { boxWidth, converted: converted() }).map(({ start, layout }) => ({ key: p.editor.rows[start]!.key, start, layout }))
}
export function selectedOf(p: Plan, all: readonly Sequence[]): Sequence | undefined {
  const { selected } = useAutoland.getState()
  if (!selected || usePlanScreen.getState().panel !== PANEL) return undefined
  return all.find((s) => s.key === selected.key) ?? all.find((s) => distanceOf(s.layout.land, selected.land) < 2)
}
const holding = (all: readonly Sequence[], row: number) => all.find((s) => row >= s.start && row < s.start + ROWS)

export function select(s: Sequence | undefined): void {
  useAutoland.setState({ selected: s && { key: s.key, land: s.layout.land } })
  const p = plan()
  if (s) {
    // one thing is edited at a time
    p.selectPolygon(undefined)
    p.openPanel(PANEL)
  } else if (usePlanScreen.getState().panel === PANEL) p.openPanel(undefined)
}
export function pickRow(p: Plan, key: number | undefined): void {
  const all = sequencesOf(p)
  const s = key === undefined ? undefined : holding(all, p.editor.index(key))
  if (s?.key !== selectedOf(p, all)?.key) select(s)
}
export const owns = (p: Plan, key: number): boolean => holding(sequencesOf(p), p.editor.index(key)) !== undefined
/** A click on the map while one is edited is not a new waypoint; away from its box it ends that. */
export function clickMap(p: Plan, at: LatLng): boolean {
  const s = selectedOf(p, sequencesOf(p))
  if (!s) return false
  if (!isInBox(s.layout, at)) select(undefined)
  return true
}

export const isAdvanced = (): boolean => readSetting('autoland_advanced', false)
/** What the loiter turns with, and where that is from. */
export function loiterRadius(p: Plan): { from: string } & Pick<AutolandParams, 'loiterRadius' | 'clockwiseRadius'> {
  const own = readParam('WP_LOITER_RAD')?.value
  const box = Math.abs(p.settings.loiterRadius)
  return { ...autolandRadius(own, box || undefined), from: own ? 'WP_LOITER_RAD' : box ? 'loiter radius box' : 'default' }
}
/** A new one's: in Simple mode the standard ones over the last obstacle height, in Advanced mode the last ones. */
function defaults(): Partial<AutolandParams> {
  const number = (key: string, otherwise: number) => readSetting(`autoland_${key}`, otherwise)
  if (!isAdvanced()) return { holdAlt: holdForObstacle({}, number('obstacle_height', DEFAULT_OBSTACLE_HEIGHT)) }
  const d = AUTOLAND_DEFAULTS
  return {
    holdAlt: number('hold_alt', d.holdAlt), preApproach: number('pre_angle', d.preApproach), finalApproach: number('final_angle', d.finalApproach), loiterTime: number('loiter_time', d.loiterTime),
    downwindOffset: number('downwind_offset', d.downwindOffset), boxLength: number('box_length', d.boxLength), boxWidth: number('box_width', d.boxWidth),
  }
}
function saveDefaults({ obstacleHeight, params: p }: AutolandLayout): void {
  const set = (key: string, v: number) => { writeSetting(`autoland_${key}`, rounded(v)) }
  set('obstacle_height', obstacleHeight)
  if (!isAdvanced()) return
  set('hold_alt', p.holdAlt)
  set('pre_angle', p.preApproach)
  set('final_angle', p.finalApproach)
  set('loiter_time', p.loiterTime)
  set('downwind_offset', p.downwindOffset)
  set('box_length', p.boxLength)
  set('box_width', p.boxWidth)
}
function keep(layout: AutolandLayout): void {
  useAutoland.setState(({ widths }) => ({ widths: { ...widths, [landKey(layout.land)]: layout.params.boxWidth } }))
  // one laid out where a converted one was is an autoland again
  const mark = autolandFingerprint(layout.rows, 0)
  const all = converted()
  const left = all.filter((f) => !sameFingerprint(f, mark))
  if (left.length < all.length) writeSetting(CONVERTED, left.join(';') || null)
}
export function insert(p: Plan, at: LatLng): void {
  const { from: _, ...radius } = loiterRadius(p)
  const items: MissionItem[] = p.editor.items()
  const home = p.home && { lat: p.home.lat, lng: p.home.lng, alt: p.home.alt }
  const layout = layOutAutoland(at, { ...defaults(), ...radius, heading: takeoffHeading(home, items) })
  keep(layout)
  const [key] = p.addItems(layout.rows)
  if (key !== undefined) select({ key, start: items.length, layout })
}
export function change(s: Sequence, land: LatLng, params: AutolandParams): void {
  const p = plan()
  const { from: _, ...radius } = loiterRadius(p)
  const layout = layOutAutoland(land, { ...params, ...radius })
  keep(layout)
  p.undoGroup(() => {
    layout.rows.forEach((row, i) => {
      const key = p.editor.rows[s.start + i]?.key
      if (key !== undefined) p.editor.update(key, row)
    })
  })
  saveDefaults(layout)
  select({ ...s, layout })
}
export function remove(s: Sequence): void {
  const p = plan()
  select(undefined)
  p.editor.remove(p.editor.rows.slice(s.start, s.start + ROWS).map((r) => r.key))
}
export async function convert(s: Sequence): Promise<void> {
  const yes = await confirm({
    title: 'Convert to waypoints', action: 'Convert to Waypoints',
    text: 'Convert this autoland sequence to plain waypoints?\n\nThe waypoints stay as they are and can then be edited one by one, but the sequence can no longer be edited as an autoland. This can’t be undone.',
  })
  if (!yes) return
  const mark = autolandFingerprint(plan().editor.items(), s.start)
  select(undefined)
  if (mark) writeSetting(CONVERTED, [...converted().filter((f) => !sameFingerprint(f, mark)), mark].slice(-CONVERTED_KEPT).join(';'))
}
