/**
 * The PLAN screen's model: the mission, the fence and the rally points, each with its own undo, and the plain polygons on
 * the map. Items are in SI units; a cell's text is in the display's. Rows and plans are never changed in place, so a
 * view can compare them. TP FlightPlanner.cs, FlightPlanner.Plans.cs and FlightPlanner.Polygons.cs.
 */
import { MAV_CMD, MAV_FRAME } from '../mavlink/generated/enums.ts'
import type { VehicleClass } from '../state/current-state.ts'
import { Emitter } from '../util/event.ts'
import { SI_UNITS, type DisplayUnits } from '../util/units.ts'
import { CELLS, commandTable, fliesTo, hasAltitude, hasPosition, UNKNOWN, type Cell, type CommandInfo, type CommandTable, type ExtraCommands } from './commands.ts'
import { FormatError, formatDouble, formatFixed, formatG, parseDouble, parseFloat32, parseInteger, roundAway, shortFloat, tryParseDouble } from './dotnet.ts'
import { fromMgrs, fromUtm, toMgrs, toUtm, type LatLng, type Utm } from './geodesy.ts'
import type { MissionItem, MissionType } from './item.ts'
import { altModeOf, identicalItems, newItem, sameItems, verifiedAltitude, type AltMode } from './items.ts'
import { offsetCorners, openCorners, type Corners } from './polygons.ts'

export interface PlanRow extends Readonly<MissionItem> {
  /** Stays with the row as it moves. */
  readonly key: number
  readonly checked?: boolean
  /** What made it, such as the survey whose waypoint it is */
  readonly tag?: string
}
export interface Home {
  readonly lat: number
  readonly lng: number
  /** Meters above sea level */
  readonly alt: number
}
export interface PlanPolygon {
  readonly key: number
  readonly corners: Corners
}
/** A polygon of the fence: the rows from `start` on. */
export interface FencePolygon {
  readonly start: number
  readonly count: number
  readonly command: number
  readonly corners: Corners
}
export interface EditorSettings {
  vehicle: VehicleClass
  units: DisplayUnits
  extraCommands?: ExtraCommands
  /** The frame of the rows added. */
  altMode: AltMode
  /** The Default Alt box, in meters. */
  defaultAlt: number
  /** Whether rows added and dragged get their altitude from the terrain. */
  verifyHeight: boolean
  /** Whether waypoints are added as spline waypoints. */
  spline: boolean
  /** The WP Radius box, in meters: what a fence circle placed on the map starts with. */
  wpRadius: number
  /** Have DO_JUMP follow the item it jumps to as rows are added, removed and moved. TP never does. */
  renumberJumps: boolean
  /** The ground's height above sea level in meters, undefined while it isn't known. */
  terrain: (p: LatLng) => number | undefined
}
export interface VerifiedHeights {
  changed: number
  noTerrain: number
  noPosition: number
}

interface Plan {
  readonly rows: readonly PlanRow[]
}
interface State {
  readonly plan: Plan
  readonly home: Home | undefined
  readonly polygons: readonly PlanPolygon[]
}
interface Kept {
  plan: Plan
  vehicles: readonly MissionItem[]
  history: State[]
  undone: State[]
  /** Set while the rows are the vehicle's. */
  untouched: boolean
}
/** TP keeps so many steps. */
const STEPS = 40
const JUMPS: ReadonlySet<number> = new Set([MAV_CMD.DO_JUMP])
const BOOKMARKS: ReadonlySet<number> = new Set([MAV_CMD.JUMP_TAG, MAV_CMD.DO_LAND_START, MAV_CMD.DO_RETURN_PATH_START])
const isVertex = (command: number): boolean =>
  command === MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION || command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION

const itemOf = (r: PlanRow): MissionItem =>
  ({ command: r.command, frame: r.frame, p1: r.p1, p2: r.p2, p3: r.p3, p4: r.p4, lat: r.lat, lng: r.lng, alt: r.alt })

/** The polygons in a fence. TP ReadFencePolygons. */
export function fencePolygons(items: readonly MissionItem[]): FencePolygon[] {
  const polygons: FencePolygon[] = []
  for (let i = 0; i < items.length;) {
    const { command, p1 } = items[i]!
    const count = Math.trunc(p1)
    const corners = items.slice(i, i + count)
    if (!isVertex(command) || count < 3 || corners.length < count || corners.some((c) => c.command !== command)) {
      i++
      continue
    }
    polygons.push({ start: i, count, command, corners: corners.map(({ lat, lng }) => ({ lat, lng })) })
    i += count
  }
  return polygons
}
export const fenceRows = (corners: Corners, command: number, frame: number): MissionItem[] =>
  corners.map((c, i) => newItem(command, { frame, p1: corners.length, lat: c.lat, lng: c.lng, alt: i }))

const sameHome = (a: Home | undefined, b: Home | undefined) => a === b || (a && b && a.lat === b.lat && a.lng === b.lng && a.alt === b.alt)

export class PlanEditor {
  #settings: EditorSettings = {
    vehicle: 'Unknown', units: SI_UNITS, altMode: 3, defaultAlt: 100, verifyHeight: false, spline: false, wpRadius: 0,
    renumberJumps: false, terrain: () => undefined,
  }
  #plans = new Map<MissionType, Kept>()
  #type: MissionType = 0
  #home: Home | undefined
  #polygons: readonly PlanPolygon[] = []
  #keys = 0
  #tables = new Map<MissionType, CommandTable>()
  #grouped: State | undefined
  #changed = new Emitter<void>()
  /** Whenever any of it is another. */
  readonly onChange = this.#changed.event

  constructor(settings: Partial<EditorSettings> = {}) {
    Object.assign(this.#settings, settings)
  }
  get settings(): Readonly<EditorSettings> {
    return this.#settings
  }
  configure(settings: Partial<EditorSettings>): void {
    this.#settings = { ...this.#settings, ...settings }
    this.#tables.clear()
    this.#changed.emit()
  }

  // ---- what there is ----

  /** The plan shown, which the rest is about. */
  get type(): MissionType {
    return this.#type
  }
  set type(type: MissionType) {
    if (type === this.#type) return
    this.#type = type
    this.#changed.emit()
  }
  get rows(): readonly PlanRow[] {
    return this.#kept().plan.rows
  }
  get home(): Home | undefined {
    return this.#home
  }
  /** The ones that aren't a fence. */
  get polygons(): readonly PlanPolygon[] {
    return this.#polygons
  }
  get fencePolygons(): FencePolygon[] {
    return this.#type === 1 ? fencePolygons(this.rows) : []
  }
  /** Without home. */
  items(type: MissionType = this.#type): MissionItem[] {
    return this.#kept(type).plan.rows.map(itemOf)
  }
  /** Home as the item a mission starts with; all zeros where there is none. */
  get homeItem(): MissionItem {
    return newItem(MAV_CMD.WAYPOINT, { frame: MAV_FRAME.GLOBAL, ...this.#home })
  }
  get commands(): CommandTable {
    return this.table(this.#type)
  }
  table(type: MissionType): CommandTable {
    let table = this.#tables.get(type)
    if (!table) this.#tables.set(type, (table = commandTable(this.#settings.vehicle, type, this.#settings.units, this.#settings.extraCommands)))
    return table
  }
  index(key: number): number {
    return this.rows.findIndex((r) => r.key === key)
  }
  row(key: number): PlanRow | undefined {
    return this.rows.find((r) => r.key === key)
  }
  /** "WAYPOINT", or "UNKNOWN" for one that isn't in the list. */
  commandName(row: MissionItem): string {
    return this.commands.byId(row.command)?.name ?? UNKNOWN
  }

  #kept(type: MissionType = this.#type): Kept {
    let kept = this.#plans.get(type)
    if (!kept) this.#plans.set(type, (kept = { plan: { rows: [] }, vehicles: [], history: [], undone: [], untouched: true }))
    return kept
  }
  get #state(): State {
    return { plan: this.#kept().plan, home: this.#home, polygons: this.#polygons }
  }

  // ---- undo and redo ----

  get canUndo(): boolean {
    return this.#kept().history.length > 0
  }
  get canRedo(): boolean {
    return this.#kept().undone.length > 0
  }
  undo(): void {
    this.#step('history', 'undone')
  }
  redo(): void {
    this.#step('undone', 'history')
  }
  /** Has all the changes made in `fn` be one step. */
  group(fn: () => void): void {
    if (this.#grouped) return fn()
    this.beginGroup()
    try {
      fn()
    } finally {
      this.endGroup()
    }
  }
  /** The same over time, as for a drag: all until endGroup is one step. */
  beginGroup(): void {
    this.#grouped ??= this.#state
  }
  endGroup(): void {
    const before = this.#grouped
    this.#grouped = undefined
    if (before) this.#remember(before)
    this.#changed.emit()
  }

  // whether anything there is to undo differs: ticks don't
  #isSame(a: State, b: State): boolean {
    return (a.plan === b.plan || identicalItems(a.plan.rows, b.plan.rows)) && !!sameHome(a.home, b.home) && a.polygons === b.polygons
  }
  #remember(before: State): void {
    if (this.#isSame(before, this.#state)) return
    const kept = this.#kept()
    kept.history = [...kept.history, before].slice(-STEPS)
    kept.undone = []
  }
  #set(next: Partial<State>): void {
    const before = this.#state
    if (next.plan) {
      this.#kept().plan = next.plan
      if (!identicalItems(next.plan.rows, before.plan.rows)) this.#kept().untouched = false
    }
    if ('home' in next) this.#home = next.home
    if (next.polygons) this.#polygons = next.polygons
    if (this.#grouped) return this.#changed.emit()
    this.#remember(before)
    this.#changed.emit()
  }
  #step(from: 'history' | 'undone', to: 'history' | 'undone'): void {
    const kept = this.#kept()
    const now = this.#state
    for (;;) {
      const back = kept[from].pop()
      if (!back) break
      if (this.#isSame(back, now)) continue
      kept[to].push(now)
      // the rows' ticks stay where they are the same rows
      const ticks = back.plan.rows.length === now.plan.rows.length
      kept.plan = {
        rows: back.plan.rows.map((r, i) => {
          const checked = ticks && (now.plan.rows[i]!.checked ?? false)
          return checked === (r.checked ?? false) ? r : { ...r, checked }
        }),
      }
      kept.untouched = sameItems(kept.plan.rows, kept.vehicles, this.#type === 0)
      this.#home = back.home
      this.#polygons = back.polygons
      break
    }
    this.#changed.emit()
  }

  // ---- the vehicle's copy ----

  /**
   * What the vehicle has, without home. It is shown where the plan was the vehicle's copy before; `replace` where it was
   * asked for, with Read.
   */
  setVehicleItems(type: MissionType, items: readonly MissionItem[], replace = false): void {
    const kept = this.#kept(type)
    const shown = replace || (kept.untouched && !sameItems(items, kept.plan.rows, type === 0))
    kept.vehicles = items.map((i) => ({ ...i }))
    if (shown) {
      const rows = this.#load(items)
      if (type === this.#type) this.#set({ plan: { rows } })
      else kept.plan = { rows }
    }
    kept.untouched = sameItems(items, kept.plan.rows, type === 0)
    this.#changed.emit()
  }
  /** Whether a plan is other than the vehicle's copy: what isn't written yet. */
  isChanged(type: MissionType = this.#type): boolean {
    const kept = this.#kept(type)
    return !sameItems(kept.plan.rows, kept.vehicles, type === 0)
  }

  // ---- rows ----

  #makeRow(item: MissionItem, tag?: string): PlanRow {
    return { ...item, key: ++this.#keys, ...(tag === undefined ? {} : { tag }) }
  }
  /** TP processToScreen: what comes after an empty item, or one of a vehicle that never had a mission, isn't one. */
  #load(items: readonly MissionItem[]): PlanRow[] {
    const end = items.findIndex((i) => i.command === 0 || i.command === 255)
    return (end < 0 ? items : items.slice(0, end)).map((i) => this.#makeRow(itemOf(i as PlanRow)))
  }
  #write(rows: readonly PlanRow[]): void {
    this.#set({ plan: { rows: this.#type === 0 && this.#settings.renumberJumps ? renumberJumps(this.rows, rows) : rows } })
  }

  /**
   * Has the plan be these items, without home, or adds them to it. The altitude mode becomes the last one's, as TP has
   * it: what is added next is like what was loaded.
   */
  load(items: readonly MissionItem[], append = false): void {
    const rows = this.#load(items)
    const last = rows.findLast((r) =>
      r.command === MAV_CMD.WAYPOINT || r.command === MAV_CMD.SPLINE_WAYPOINT || r.command === MAV_CMD.TAKEOFF || r.command === MAV_CMD.DO_SET_HOME)
    const mode = last && altModeOf(last.frame)
    if (mode !== undefined) this.#settings.altMode = mode
    this.#write(append ? [...this.rows, ...rows] : rows)
  }
  /** Clears the list. Polygons that were made a fence here are for the caller to keep, with fenceToPolygon. */
  clear(): void {
    this.#write([])
  }

  /** As a new row at `at`, or the end, and its key. Values in meters and degrees; a waypoint's altitude as the settings have it. */
  add(command: number, values: Partial<MissionItem> = {}, at = this.rows.length, tag?: string): number {
    const row = this.#makeRow(this.#made(command, values), tag)
    this.#write(this.rows.toSpliced(at, 0, row))
    return row.key
  }
  /** The item `add` makes of a command and its values. */
  #made(command: number, values: Partial<MissionItem>): MissionItem {
    const { spline, altMode } = this.#settings
    const shown = command === MAV_CMD.WAYPOINT && spline ? MAV_CMD.SPLINE_WAYPOINT : command
    let item = newItem(shown, { frame: altMode, ...values })
    for (const p of ['p1', 'p2', 'p3', 'p4', 'alt'] as const) item[p] = Math.fround(item[p])
    if (command === MAV_CMD.WAYPOINT || command === MAV_CMD.LOITER_UNLIM) {
      item = { ...newItem(shown, { frame: item.frame }), lat: item.lat, lng: item.lng, alt: item.alt, p1: command === MAV_CMD.WAYPOINT ? Math.max(0, Math.fround(item.p1)) : 0 }
      item = this.#place(item, item, item.alt)
    }
    return item
  }
  /** Several rows as they are, in one step. */
  addItems(items: readonly MissionItem[], at = this.rows.length, tag?: string): number[] {
    const rows = items.map((i) => this.#makeRow({ ...itemOf(i as PlanRow) }, tag))
    this.#write(this.rows.toSpliced(at, 0, ...rows))
    return rows.map((r) => r.key)
  }
  /** A click on the map. TP AddWPToMap. */
  addAt(p: LatLng): number {
    const row = this.#makeRow(this.previewAt(p))
    this.#write([...this.rows, row])
    return row.key
  }
  /** What a click on the map there adds, without adding it: for a mark of it under the pointer. */
  previewAt(p: LatLng): MissionItem {
    if (this.#type === 0) return this.#made(MAV_CMD.WAYPOINT, p)
    const circle = this.#type === 1
    const item = newItem(circle ? MAV_CMD.FENCE_CIRCLE_EXCLUSION : MAV_CMD.RALLY_POINT,
      { frame: this.#settings.altMode, p1: circle ? this.fenceCircleRadius : 0 })
    return this.#place(item, p, 0)
  }
  /** Meters, for a fence circle placed on the map. */
  get fenceCircleRadius(): number {
    const { wpRadius } = this.#settings
    return wpRadius > 0 ? roundAway(wpRadius * 100) / 100 : 5
  }
  /**
   * The plus on a leg was dragged: a corner of the fence's polygon, or a waypoint before the one the leg goes to. TP
   * FlightPlanner.cs MainMap_MouseUp. `next`: the key of the row the leg goes to.
   */
  insertOnLeg(next: number, p: LatLng): number | undefined {
    let at = this.index(next)
    if (at < 0 || this.#type === 2) return undefined
    if (this.#type === 0) {
      while (at > 0 && BOOKMARKS.has(this.rows[at - 1]!.command)) at--
      return this.add(MAV_CMD.WAYPOINT, { ...p, alt: this.#settings.defaultAlt }, at)
    }
    const fence = this.fencePolygons.find((f) => at >= f.start && at < f.start + f.count)
    // the leg back to the first corner goes to it, but the corner belongs at the end
    if (fence && at === fence.start) at = fence.start + fence.count
    const like = this.rows[Math.max(at - 1, 0)]!
    const row = this.#makeRow(newItem(like.command, { frame: this.#settings.altMode, ...p, p1: fence ? fence.count + 1 : 0 }))
    const rows = this.rows.map((r, i) => (fence && i >= fence.start && i < fence.start + fence.count ? { ...r, p1: fence.count + 1 } : r))
    this.#write(rows.toSpliced(at, 0, row))
    return row.key
  }
  remove(keys: Iterable<number>): void {
    const gone = new Set(keys)
    this.#write(this.rows.filter((r) => !gone.has(r.key)))
  }
  /** Takes a corner off a polygon of the fence, which the other corners count. TP ReCalcFence. */
  removeFenceCorner(key: number): void {
    const at = this.index(key)
    const fence = this.fencePolygons.find((f) => at >= f.start && at < f.start + f.count)
    this.#write(this.rows.map((r, i) => (fence && i >= fence.start && i < fence.start + fence.count ? { ...r, p1: fence.count - 1 } : r))
      .filter((r) => r.key !== key))
  }
  /** Moves a row so many places: -1 is up. */
  move(key: number, by: number): void {
    const from = this.index(key)
    const to = from + by
    if (from < 0 || to < 0 || to >= this.rows.length) return
    this.#write(this.rows.toSpliced(from, 1).toSpliced(to, 0, this.rows[from]!))
  }
  reverse(): void {
    this.#write(this.rows.toReversed())
  }
  /** "20" is up 20, "*2" twice the altitude, in the display's units: all rows. @throws FormatError */
  modifyAltitudes(text: string): void {
    const times = text.includes('*') ? parseFloat32(text.replaceAll('*', ' ')) : 1
    const more = text.includes('*') ? 0 : parseFloat32(text)
    this.#write(this.rows.map((r) => {
      const m = this.commands.byId(r.command)?.multipliers[6] ?? 1
      return { ...r, alt: Math.fround((r.alt * m * times + more) / m) }
    }))
  }
  check(keys: Iterable<number>, checked: boolean): void {
    const which = new Set(keys)
    this.#set({ plan: { rows: this.rows.map((r) => (which.has(r.key) && (r.checked ?? false) !== checked ? { ...r, checked } : r)) } })
  }
  #change(key: number, change: (row: PlanRow) => MissionItem): void {
    this.#write(this.rows.map((r) => (r.key === key ? { ...r, ...change(r) } : r)))
  }
  /** Any of a row's values, as they are. */
  update(key: number, values: Partial<MissionItem>): void {
    this.#change(key, (r) => ({ ...r, ...values }))
  }
  setFrame(key: number, frame: number): void {
    this.update(key, { frame })
  }
  /** Another command in the row, with what TP changes along with it. `command`: for UNKNOWN, what was entered. */
  setCommand(key: number, command: number): void {
    this.#change(key, (r) => {
      const from = this.commands.byId(r.command)
      const to = this.commands.byId(command)
      const item: MissionItem = { ...itemOf(r), command }
      // the numbers in the cells stay as they are
      CELLS.forEach((c, i) => {
        const factor = (from?.multipliers[i] ?? 1) / (to?.multipliers[i] ?? 1)
        if (factor !== 1) item[c] = c === 'lat' || c === 'lng' ? item[c] * factor : Math.fround(item[c] * factor)
      })
      if (command === MAV_CMD.TAKEOFF) {
        if (item.alt === 0) item.alt = Math.fround(this.#settings.defaultAlt)
        item.lat = item.lng = 0
      } else if (command === MAV_CMD.LAND) item.alt = 0
      else if (command === MAV_CMD.DO_DIGICAM_CONTROL && item.lat === 0) item.lat = 1
      else if (command === MAV_CMD.WAYPOINT) item.p1 = Math.max(0, item.p1)
      return item
    })
  }

  // ---- cells ----

  info(row: MissionItem): CommandInfo | undefined {
    return this.commands.byId(row.command)
  }
  /** A cell's text, in the display's units. */
  cellText(row: MissionItem, cell: Cell): string {
    const v = row[cell]
    const multiplier = this.info(row)?.multipliers[CELLS.indexOf(cell)] ?? 1
    if (cell === 'lat' || cell === 'lng') return formatDouble(v * multiplier)
    // a float shown as a double, as TP has it, would be 98.4252014160156
    return multiplier === 1 ? formatDouble(shortFloat(v)) : formatG(Math.fround(v) * multiplier, 7)
  }
  /** What was typed in a cell. @throws FormatError where it isn't a number */
  setCell(key: number, cell: Cell, text: string): void {
    const value = text.trim() === '' ? 0 : parseDouble(text)
    this.#change(key, (r) => {
      const si = value / (this.info(r)?.multipliers[CELLS.indexOf(cell)] ?? 1)
      const v = cell === 'lat' || cell === 'lng' ? si : Math.fround(si)
      return { ...itemOf(r), [cell]: cell === 'p1' && r.command === MAV_CMD.WAYPOINT ? Math.max(0, v) : v }
    })
  }
  utm(row: MissionItem): Utm {
    return toUtm(row)
  }
  setUtm(key: number, utm: Utm): void {
    this.update(key, fromUtm(utm))
  }
  mgrs(row: MissionItem): string {
    return toMgrs(row)
  }
  /** @throws FormatError */
  setMgrs(key: number, text: string): void {
    this.update(key, fromMgrs(text))
  }

  // ---- positions and altitudes ----

  /**
   * TP setfromMap: the position, where the command has one, and for `alt` in meters the altitude, 0 being Default Alt.
   * With verify height on, Default Alt above the terrain, whatever it was.
   */
  #place(item: MissionItem, p: LatLng, alt?: number): MissionItem {
    const info = this.info(item)
    const out = { ...item }
    if (hasPosition(info)) {
      out.lat = Number(formatFixed(p.lat, 7))
      out.lng = Number(formatFixed(p.lng, 7))
    }
    if (alt !== undefined && hasAltitude(info)) {
      const { defaultAlt, verifyHeight, altMode, vehicle, units, terrain } = this.#settings
      const m = units.alt.multiplier
      const above = Math.trunc(Number(formatG(defaultAlt * m, 7)))
      const given = Math.trunc(Number(formatG(alt * m, 7)))
      let shown = above === 0 ? (vehicle === 'Copter' ? 15 : 50) : given !== 0 ? given : Number(formatG(defaultAlt * m, 7))
      if (verifyHeight) {
        shown = above
        const ground = altMode === 3 && !this.#home ? undefined : terrain(out)
        if (ground !== undefined) shown = verifiedAltitude(altMode, ground * m, above, (this.#home?.alt ?? 0) * m)
      }
      out.alt = Math.fround(shown / m)
    }
    return out
  }
  /** A row's marker was dragged there. With verify height on, its altitude goes with the terrain under it. */
  drag(key: number, p: LatLng): void {
    this.#change(key, (r) => {
      const { verifyHeight, altMode, units, terrain } = this.#settings
      const item = this.#place(r, p)
      if (verifyHeight && altMode !== 10 && hasAltitude(this.info(r))) {
        const was = terrain(r)
        const is = terrain(p)
        if (was !== undefined && is !== undefined)
          item.alt = Math.fround(roundAway((r.alt + is - was) * units.alt.multiplier) / units.alt.multiplier)
      }
      return item
    })
  }
  /** Home as it is. */
  setHome(home: Home | undefined): void {
    this.#set({ home })
  }
  /** Home as the vehicle has it: nobody's change, so there is nothing of it to undo. */
  followHome(home: Home): void {
    const old = this.#home
    const follow = (s: State): State => (!s.home && !old) || (s.home && old && sameHome(s.home, old)) ? { ...s, home } : s
    for (const type of [0, 1, 2] as const) {
      const kept = this.#kept(type)
      kept.history = kept.history.map(follow)
      kept.undone = kept.undone.map(follow)
    }
    this.#home = home
    this.#changed.emit()
  }
  /** Home dragged or clicked there, at the ground's height. */
  placeHome(p: LatLng): void {
    this.setHome({ lat: p.lat, lng: p.lng, alt: this.#settings.terrain(p) ?? 0 })
  }
  /** Home's boxes' texts, altitude in the display's units. Not a home unless all three are numbers. */
  homeFromText(lat: string, lng: string, alt: string): Home | undefined {
    const [a, b, c] = [lat, lng, alt].map(tryParseDouble)
    return a === undefined || b === undefined || c === undefined ? undefined : { lat: a, lng: b, alt: c / this.#settings.units.alt.multiplier }
  }

  /** The Verify Height button: the ticked rows' altitudes as Default Alt above the terrain, each in its own frame. */
  verifyHeights(): VerifiedHeights | 'no rows' | 'no default altitude' | 'no home' {
    const ticked = this.rows.filter((r) => r.checked)
    const { units, terrain, defaultAlt } = this.#settings
    const m = units.alt.multiplier
    const above = Math.trunc(Number(formatG(defaultAlt * m, 7)))
    const home = this.#home && (this.#home.lat !== 0 || this.#home.lng !== 0) ? this.#home : undefined
    if (ticked.length === 0) return 'no rows'
    if (above === 0) return 'no default altitude'
    if (!home && ticked.some((r) => altModeOf(r.frame) === 3)) return 'no home'
    const result = { changed: 0, noTerrain: 0, noPosition: 0 }
    this.#write(this.rows.map((r) => {
      if (!r.checked) return r
      const info = this.info(r)
      const mode = altModeOf(r.frame)
      if (!hasPosition(info) || !hasAltitude(info) || !fliesTo(r.command) || mode === undefined || (r.lat === 0 && r.lng === 0)) {
        result.noPosition++
        return r
      }
      const ground = terrain(r)
      if (ground === undefined) {
        result.noTerrain++
        return r
      }
      result.changed++
      return { ...r, alt: Math.fround(verifiedAltitude(mode, ground * m, above, (home?.alt ?? 0) * m) / m) }
    }))
    return result
  }

  // ---- polygons ----

  addPolygons(shapes: readonly Corners[]): number[] {
    const added = shapes.map((s) => ({ key: ++this.#keys, corners: openCorners(s) }))
    this.#set({ polygons: [...this.#polygons, ...added] })
    return added.map((p) => p.key)
  }
  polygon(key: number): PlanPolygon | undefined {
    return this.#polygons.find((p) => p.key === key)
  }
  /** Other corners for one; gone where there are none. */
  setPolygon(key: number, corners: Corners): void {
    const open = openCorners(corners)
    this.#set({ polygons: open.length === 0 ? this.#polygons.filter((p) => p.key !== key) : this.#polygons.map((p) => (p.key === key ? { ...p, corners: open } : p)) })
  }
  removePolygon(key: number): void {
    this.setPolygon(key, [])
  }
  /** Moves the sides out or in; where that takes it apart, the rest are polygons of their own. False where nothing would be left. */
  offsetPolygon(key: number, meters: number): boolean {
    const polygon = this.polygon(key)
    const [first, ...rest] = polygon ? offsetCorners(polygon.corners, meters) : []
    if (!first) return false
    this.group(() => {
      this.setPolygon(key, first)
      if (rest.length > 0) this.addPolygons(rest)
    })
    return true
  }
  offsetFence(fence: FencePolygon, meters: number): boolean {
    const shapes = offsetCorners(fence.corners, meters)
    if (shapes.length === 0) return false
    this.#writeFence(fence.start, fence.count, shapes, fence.command)
    return true
  }
  #writeFence(start: number, remove: number, shapes: readonly Corners[], command: number): void {
    const rows = shapes.flatMap((s) => fenceRows(s, command, this.#settings.altMode)).map((i) => this.#makeRow(i))
    this.#write(this.rows.toSpliced(start, remove, ...rows))
  }
  /** A plain polygon becomes part of the fence: an inclusion or an exclusion. */
  polygonToFence(key: number, inclusion: boolean): void {
    const polygon = this.polygon(key)
    if (!polygon || polygon.corners.length < 3 || this.#type !== 1) return
    this.group(() => {
      this.removePolygon(key)
      this.#writeFence(this.rows.length, 0, [polygon.corners], inclusion ? MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION : MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION)
    })
  }
  /** Has it be the other kind, or a plain polygon again where it is that kind already; its key then. */
  setFenceKind(fence: FencePolygon, inclusion: boolean): number | undefined {
    const command = inclusion ? MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION : MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION
    if (fence.command === command) return this.fenceToPolygon(fence)
    this.#writeFence(fence.start, fence.count, [fence.corners], command)
    return undefined
  }
  fenceToPolygon(fence: FencePolygon): number {
    let key = 0
    this.group(() => {
      this.removeFence(fence)
      key = this.addPolygons([fence.corners])[0]!
    })
    return key
  }
  removeFence(fence: FencePolygon): void {
    this.#writeFence(fence.start, fence.count, [], fence.command)
  }
  /** A vehicle takes one return point only, so where there is one it moves. */
  setFenceReturn(p: LatLng): void {
    const row = this.rows.find((r) => r.command === MAV_CMD.FENCE_RETURN_POINT)
    if (row) this.update(row.key, { lat: Number(formatFixed(p.lat, 7)), lng: Number(formatFixed(p.lng, 7)) })
    else this.add(MAV_CMD.FENCE_RETURN_POINT, p)
  }
  /** From the mission's waypoints: undefined with less than three. */
  polygonFromWaypoints(): number | undefined {
    const corners = this.items(0).filter((i) => i.command === MAV_CMD.WAYPOINT && (i.lat !== 0 || i.lng !== 0)).map(({ lat, lng }) => ({ lat, lng }))
    return corners.length < 3 ? undefined : this.addPolygons([corners])[0]
  }

  // ---- before writing ----

  /** What TP stops for or asks about before it writes the mission, worst first. `altWarning`: the Alt Warn box, in meters. */
  problems(altWarning = 0): PlanProblem[] {
    const { vehicle, altMode, units } = this.#settings
    const m = units.alt.multiplier
    const out: PlanProblem[] = []
    if (!this.#home) out.push({ kind: 'no home' })
    // a fence has no altitudes
    if (altMode === 0 && this.#type !== 1) out.push({ kind: 'absolute' })
    const own: ReadonlySet<number> = new Set([MAV_CMD.TAKEOFF, MAV_CMD.LAND, MAV_CMD.RETURN_TO_LAUNCH])
    const zero: ReadonlySet<number> = new Set([MAV_CMD.WAYPOINT, MAV_CMD.LOITER_TIME, MAV_CMD.LOITER_UNLIM, MAV_CMD.LOITER_TURNS, MAV_CMD.LOITER_TO_ALT])
    const known = this.rows.map((r, i) => ({ r, number: i + 1 })).filter(({ r }) => this.info(r))
    for (const { r, number } of known)
      if (r.command < MAV_CMD.LAST && Number(formatG(r.alt * m, 7)) < Number(formatG(altWarning * m, 7)) && !own.has(r.command)) out.push({ kind: 'low', number })
    if (vehicle === 'Plane' || vehicle === 'Copter')
      for (const { r, number } of known) if (r.alt === 0 && zero.has(r.command)) out.push({ kind: 'zero altitude', number })
    return out
  }
}

/** `number`: the item's, from 1 */
export type PlanProblem = { kind: 'no home' } | { kind: 'absolute' } | { kind: 'low'; number: number } | { kind: 'zero altitude'; number: number }

/** Has each DO_JUMP go to the item it went to before. One to an item that is gone is left as it was. */
export function renumberJumps(before: readonly PlanRow[], after: readonly PlanRow[]): readonly PlanRow[] {
  if (!after.some((r) => JUMPS.has(r.command))) return after
  const now = new Map(after.map((r, i) => [r.key, i + 1]))
  const jumps = new Map(before.filter((r) => JUMPS.has(r.command)).map((r) => [r.key, r.p1]))
  return after.map((r) => {
    const old = jumps.get(r.key)
    // one that was changed by hand just now is right as it is
    if (!JUMPS.has(r.command) || old !== r.p1) return r
    const target = before[r.p1 - 1]
    const to = target && now.get(target.key)
    return to === undefined || to === r.p1 ? r : { ...r, p1: to }
  })
}

/** A command's number typed for UNKNOWN. @throws FormatError */
export function parseCommandId(text: string): number {
  const id = parseInteger(text)
  if (id < 0 || id > 65535) throw new FormatError('A command is a number from 0 to 65535')
  return id
}
