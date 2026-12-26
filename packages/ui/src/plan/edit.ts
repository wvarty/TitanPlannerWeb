/** What the buttons, the menus and the keys do to the plan. TP GCSViews/FlightPlanner.cs. */
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { fromUtm, utmZone, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import { newItem } from '@tgcs/core/mission/items.ts'
import { newWaypointPlace } from '@tgcs/core/mission/new-waypoint.ts'
import type { MissionItem, MissionType } from '@tgcs/core/mission/item.ts'
import { confirm, prompt, showError, showMessage, toast } from '../components/index.ts'
import { link, readField, readParam, readUnits } from '../stores/index.ts'
import type { FencePolygon } from '@tgcs/core/mission/editor.ts'
import { editor, plan, usePlanScreen } from './context.ts'
import { extensions } from './extensions.ts'
import { ground } from './ground.ts'

// ---- selection ----

/** A row became the current one: in the table, or by its marker. */
export function pickRow(key: number | undefined): void {
  if (usePlanScreen.getState().row === key) return
  plan().selectRow(key)
  // a fence's row stands for the whole of its polygon
  const at = editor.type === 1 && key !== undefined ? editor.index(key) : -1
  const fence = at < 0 ? undefined : editor.fencePolygons.find((f) => at >= f.start && at < f.start + f.count)
  if (fence) plan().selectPolygon({ kind: 'fence', start: fence.start })
  for (const x of extensions) x.onRowPicked?.(plan(), key)
}
export const ownsRow = (key: number): boolean => extensions.some((x) => x.ownsRow?.(plan(), key))
export const setGroup = (group: ReadonlySet<number>): void => usePlanScreen.setState({ group })
export function showPlan(type: MissionType): void {
  if (editor.type === type) return
  usePlanScreen.setState({ group: new Set(), row: undefined, polygon: undefined })
  editor.type = type
}

/** The Mission, Fence and Rally choice. The first time, an empty fence says how one is made. TP FlightPlanner.Polygons.cs ShowFenceHint. */
export function choosePlan(type: MissionType): void {
  showPlan(type)
  if (type === 1 && !editor.rows.length && !editor.polygons.length) void confirm({
    title: 'Fence', action: 'OK', showAgain: 'FlightPlan Fence Polygons',
    text: "Draw or load a polygon with the round polygon button at the left of the map, then choose Fence Inclusion (stay inside it) or Fence Exclusion (stay out of it) in its box. A click on a polygon's outline opens its box again.\n\nA click anywhere else on the map adds a circle to stay out of, as large as the WP Radius.",
  })
}

// ---- rows ----

/** Where the row after the current one goes, or the end. */
const below = (): number => {
  const at = editor.index(usePlanScreen.getState().row ?? -1)
  return at < 0 ? editor.rows.length : at + 1
}
/** TP BUT_Add_Click: a row of the plan's own kind with nothing in it yet but Default Alt. */
export function addBelow(): number {
  const command = editor.type === 0 ? MAV_CMD.WAYPOINT : editor.type === 1 ? MAV_CMD.FENCE_CIRCLE_EXCLUSION : MAV_CMD.RALLY_POINT
  const { defaultAlt, altMode } = editor.settings
  const item = newItem(command, { frame: altMode, alt: editor.type === 1 ? 0 : Math.fround(defaultAlt), p1: editor.type === 1 ? editor.fenceCircleRadius : 0 })
  const [key] = editor.addItems([item], below())
  pickRow(key)
  return key!
}
/**
 * A row's menu: a waypoint of the mission before or after it, on the way between the items either side, else at the map's middle.
 * It is made as one clicked on the map is, so with Default Alt, Verify Height and Spline. TP FlightPlanner.Table.cs AddWaypointAt.
 */
export async function addBeside(key: number, side: 'above' | 'below'): Promise<void> {
  const index = editor.index(key)
  if (editor.type !== 0 || index < 0) return
  const before = side === 'above' ? key : editor.rows[index + 1]?.key
  const middle = plan().map?.getCenter()
  const place = newWaypointPlace(editor.items(), side === 'above' ? index : index + 1, editor.home) ?? (middle && { lat: middle.lat, lng: middle.lng })
  if (!place) return
  if (editor.settings.verifyHeight && ground.at(place) === undefined) await ground.fetch([place]).catch(() => undefined)
  // the plan may have changed while the ground was fetched
  const at = before === undefined ? editor.rows.length : editor.index(before)
  if (editor.type === 0 && at >= 0) pickRow(editor.add(MAV_CMD.WAYPOINT, place, at))
}
export function duplicate(key: number): void {
  const at = editor.index(key), row = editor.rows[at]
  if (!row) return
  pickRow(editor.addItems([row], at + 1)[0])
}
/** The rows go, and what was current is the one that took their place. */
export function removeRows(keys: Iterable<number>): void {
  const gone = new Set(keys)
  const at = editor.rows.findIndex((r) => gone.has(r.key))
  const fence = editor.fencePolygons.find((f) => at >= f.start && at < f.start + f.count)
  if (fence && gone.size === 1) {
    // a polygon needs three corners: without one of them it is none
    if (fence.count <= 3) editor.removeFence(fence)
    else editor.removeFenceCorner([...gone][0]!)
  } else editor.remove(gone)
  const { row, group } = usePlanScreen.getState()
  if (row !== undefined && gone.has(row)) pickRow(editor.rows[Math.min(at, editor.rows.length - 1)]?.key)
  if (group.size) setGroup(new Set([...group].filter((k) => !gone.has(k))))
}

/** Rows of fence polygons that were drawn here as plain ones, by their first row's key: they outlive Clear. */
const drawnHere = new Set<number>()
export const noteFence = (start: number): void => void (editor.rows[start] && drawnHere.add(editor.rows[start].key))
/** Clear, and Clear All. TP clearMissionToolStripMenuItem_Click: a polygon made a fence here is a plain one again. */
export function clearAll(): void {
  editor.group(() => {
    if (editor.type === 1)
      for (;;) {
        const fence = editor.fencePolygons.find((f) => drawnHere.has(editor.rows[f.start]!.key))
        if (!fence) break
        drawnHere.delete(editor.rows[fence.start]!.key)
        editor.fenceToPolygon(fence)
      }
    editor.clear()
  })
  usePlanScreen.setState({ group: new Set(), polygon: undefined })
  pickRow(undefined)
}

/** TP but_verifyheight_Click, and its words. */
export async function verifyHeights(): Promise<void> {
  // all that is needed of the terrain first, so that a press does it in one go
  await ground.fetch(editor.rows.filter((r) => r.checked && (r.lat !== 0 || r.lng !== 0))).catch(() => undefined)
  const done = editor.verifyHeights()
  const title = 'Verify Height'
  if (done === 'no rows') return showMessage(title, 'Tick the box of each waypoint to verify, or the box in the column header for all of them.')
  if (done === 'no default altitude') return showMessage(title, 'Default Alt must be a whole number other than 0, in the same unit as the Alt column.')
  if (done === 'no home') return showMessage(title, 'Set the home location first. Relative altitudes are measured from the home altitude.')
  const text = `${done.changed} row(s) updated.`
  if (!done.noTerrain && !done.noPosition) return void toast({ tone: 'success', title: text })
  return showMessage(title, [text, done.noTerrain && `${done.noTerrain} skipped: no terrain data yet. It downloads in the background, try again shortly.`,
    done.noPosition && `${done.noPosition} skipped: the command has no position or no altitude.`].filter(Boolean).join('\n'))
}

// ---- inserts ----

const whole = (text: string): string | undefined => (/^\s*[+-]?\d+\s*$/.test(text) ? undefined : 'A whole number')
const number = (text: string): string | undefined => (text.trim() !== '' && Number.isFinite(Number(text)) ? undefined : 'A number')
const askNumber = async (title: string, label: string, value: number | string, check = number): Promise<number | undefined> => {
  const text = await prompt({ title, label, value: String(value), check })
  return text === null ? undefined : Number(text)
}
/** Adds a command at the end, as TP's menu does. */
const put = (command: number, values: Partial<MissionItem>): void => pickRow(editor.add(command, values))
/** A mission's command goes to the mission whatever was shown. */
const mission = (): void => showPlan(0)

const C = MAV_CMD
/** TP insertWpToolStripMenuItem_Click */
export async function insertWaypoint(at: LatLng): Promise<void> {
  mission()
  const row = editor.index(usePlanScreen.getState().row ?? -1)
  const n = await askNumber('Insert WP', 'Insert WP after wp#', row < 0 ? editor.rows.length : row + 1,
    (t) => whole(t) ?? (Number(t) < 0 || Number(t) > editor.rows.length ? 'Invalid insert position' : undefined))
  if (n === undefined) return
  await ground.fetch([at]).catch(() => undefined)
  pickRow(editor.add(C.WAYPOINT, { lat: at.lat, lng: at.lng }, n))
}
export async function insertSpline(at: LatLng): Promise<void> {
  mission()
  const row = editor.index(usePlanScreen.getState().row ?? -1)
  const n = await askNumber('Insert WP', 'Insert WP after wp#', row < 0 ? editor.rows.length : row + 1,
    (t) => whole(t) ?? (Number(t) < 0 || Number(t) > editor.rows.length ? 'Invalid insert position' : undefined))
  if (n === undefined) return
  pickRow(editor.add(C.SPLINE_WAYPOINT, { lat: at.lat, lng: at.lng, alt: editor.settings.defaultAlt }, n))
}
export const loiterForever = (at: LatLng): void => {
  mission()
  put(C.LOITER_UNLIM, { lat: at.lat, lng: at.lng })
}
const there = (at: LatLng) => ({ lat: at.lat, lng: at.lng, alt: editor.settings.defaultAlt })
export async function loiterTime(at: LatLng): Promise<void> {
  mission()
  const p1 = await askNumber('Loiter Time', 'Loiter Time', 5)
  if (p1 !== undefined) put(C.LOITER_TIME, { p1, ...there(at) })
}
export async function loiterTurns(at: LatLng): Promise<void> {
  mission()
  const p1 = await askNumber('Loiter Turns', 'Loiter Turns', 3)
  if (p1 !== undefined) put(C.LOITER_TURNS, { p1, ...there(at) })
}
const repeats = () => askNumber('Jump repeat', 'Number of times to Repeat', 5, whole)
export async function jumpToStart(): Promise<void> {
  mission()
  const p2 = await repeats()
  if (p2 !== undefined) put(C.DO_JUMP, { p1: 1, p2 })
}
export async function jumpToWaypoint(): Promise<void> {
  mission()
  const p1 = await askNumber('WP No', 'Jump to WP no?', 1, whole)
  const p2 = p1 === undefined ? undefined : await repeats()
  if (p1 !== undefined && p2 !== undefined) put(C.DO_JUMP, { p1, p2 })
}
/** TP takeoffToolStripMenuItem_Click: the first item, as ArduPilot wants it. */
export async function takeoff(): Promise<void> {
  mission()
  const { name, multiplier } = readUnits().alt
  const alt = await askNumber('Altitude', `Please enter your takeoff altitude in ${name}`, name === 'ft' ? 30 : 10)
  if (alt === undefined) return
  // a QuadPlane that takes off straight up has no use for one: Q_OPTIONS bit 1 has it take off as a plane
  const q = readParam('Q_OPTIONS')?.value
  const p1 = plan().vehicleClass === 'Plane' && (q === undefined || (q & 2) !== 0) ? await askNumber('Takeoff Pitch', 'Please enter your takeoff pitch', 15) : 0
  if (p1 !== undefined) put(C.TAKEOFF, { p1, alt: alt / multiplier })
}
export const land = (at: LatLng): void => {
  mission()
  put(C.LAND, { lat: at.lat, lng: at.lng, alt: 1 })
}
export const returnToLaunch = (): void => {
  mission()
  put(C.RETURN_TO_LAUNCH, {})
}
export const regionOfInterest = (at: LatLng): void => {
  mission()
  put(C.DO_SET_ROI, there(at))
}

export function vehiclePosition(): LatLng | undefined {
  const lat = readField('lat') ?? 0, lng = readField('lng') ?? 0
  return lat !== 0 || lng !== 0 ? { lat, lng } : undefined
}
/** What a click there adds, where the vehicle is: a waypoint, a fence circle or a rally point. */
export async function addAtVehicle(): Promise<void> {
  const at = vehiclePosition()
  if (!at) return showMessage('Invalid Location', 'The vehicle has no position yet.')
  await addHere(at)
}
/** A click on the map. The ground is fetched first where its height is wanted. */
export async function addHere(at: LatLng): Promise<void> {
  if (editor.settings.verifyHeight && ground.at(at) === undefined) await ground.fetch([at]).catch(() => undefined)
  pickRow(editor.addAt(at))
}

// ---- fence and rally ----

/** AC_Fence has FENCE_HOME_CIRCLE_INCLUSION in no list of its own: TP writes it, and so does this. */
export async function fenceAroundHome(): Promise<void> {
  const radius = await askNumber('Fence Circle', 'Radius (m)', readParam('FENCE_RADIUS')?.value ?? 300)
  if (radius === undefined) return
  showPlan(1)
  put(C.FENCE_HOME_CIRCLE_INCLUSION, { p1: radius })
}
export const hasReturnPoint = (): boolean => editor.items(1).some((i) => i.command === C.FENCE_RETURN_POINT)

// ---- the whole plan ----

export async function modifyAltitudes(): Promise<void> {
  const text = await prompt({ title: 'Alt Change', label: 'Please enter the alt change you require.\n(20 = up 20, *2 = up by alt * 2)', value: '0' })
  if (text === null) return
  try {
    editor.modifyAltitudes(text)
  } catch (e) {
    await showError('Alt Change', e)
  }
}
/** TP enterUTMCoordToolStripMenuItem_Click, for both halves of the world: TP takes every zone as a southern one. */
export async function enterUtm(at: LatLng): Promise<void> {
  const south = at.lat < 0
  const read = (text: string) => /^\s*(\d{1,2})\s*([NS])?\s*$/i.exec(text)
  const zone = await prompt({ title: 'Zone', label: 'Enter Zone. (eg 50S, 11N)', value: `${Math.abs(utmZone(at))}${south ? 'S' : 'N'}`, check: (t) => {
    const n = Number(read(t)?.[1])
    return n >= 1 && n <= 60 ? undefined : 'A zone is 1 to 60 and N or S'
  } })
  if (zone === null) return
  const x = await askNumber('Easting', 'Easting', 578994)
  const y = x === undefined ? undefined : await askNumber('Northing', 'Northing', 6126244)
  if (x === undefined || y === undefined) return
  const [, n, half] = read(zone)!
  const p = fromUtm({ x, y, zone: Number(n) * ((half?.toUpperCase() ?? 'S') === 'S' ? -1 : 1) })
  await addHere(p)
  plan().map?.easeTo({ center: [p.lng, p.lat] })
}
/** Where an antenna tracker stands: the app's own note of it, which its tracker uses. Nothing is sent to the vehicle. */
export async function trackerHomeHere(at: LatLng): Promise<void> {
  const { vehicle, units } = plan()
  if (!vehicle) return showMessage('Tracker Home', 'Please connect first')
  const known = (await ground.fetch([at]).catch(() => []))[0]
  const alt = await askNumber('Tracker Alt', `Enter tracker ASL alt (${units.alt.name})`, known === undefined ? 0 : Math.round(known * units.alt.multiplier))
  if (alt === undefined) return
  await link.call('plan.places', { vehicle: vehicle.key, tracker: { lat: at.lat, lng: at.lng, alt: alt / units.alt.multiplier } }).catch((e: unknown) => showError('Tracker Home', e))
}
export async function polygonFromWaypoints(): Promise<void> {
  mission()
  const key = editor.polygonFromWaypoints()
  if (key === undefined) return showMessage('Polygon', 'A polygon takes three waypoints or more.')
  plan().selectPolygon({ kind: 'polygon', key })
  if (await confirm({ title: 'Polygon', text: 'Clear current waypoints?', action: 'Yes', cancel: 'No' })) clearAll()
}

// ---- polygons and the fence ----

/** A drawn polygon becomes part of the fence, and stays selected. */
export function drawnPolygonToFence(key: number, inclusion: boolean): void {
  editor.polygonToFence(key, inclusion)
  const fence = editor.fencePolygons.at(-1)
  if (!fence) return
  noteFence(fence.start)
  plan().selectPolygon({ kind: 'fence', start: fence.start })
}
/** The other kind, or with the kind it has already a plain polygon again. */
export function setFenceKind(fence: FencePolygon, inclusion: boolean): void {
  const key = editor.setFenceKind(fence, inclusion)
  if (key !== undefined) return plan().selectPolygon({ kind: 'polygon', key })
  noteFence(fence.start)
  plan().selectPolygon({ kind: 'fence', start: fence.start })
}
