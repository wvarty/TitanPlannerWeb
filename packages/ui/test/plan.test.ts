import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { writeFence, writeMissionJson, writeRally, writeWaypoints } from '@tgcs/core/mission/files.ts'
import { newItem } from '@tgcs/core/mission/items.ts'
import { toUtm } from '@tgcs/core/mission/geodesy.ts'
import { commandTable } from '@tgcs/core/mission/commands.ts'
import { missionOverlay } from '@tgcs/core/mission/overlay.ts'
import { SEGMENT } from '@tgcs/core/mission/segments.ts'
import { legacyOverlay } from '../src/map/legacy.ts'
import { editor, usePlanScreen } from '../src/plan/context.ts'
import { inBox, outlineAt, pressWhileDrawing } from '../src/plan/drawing.ts'
import { addBelow, clearAll, drawnPolygonToFence, duplicate, pickRow, removeRows, setFenceKind, showPlan, verifyHeights } from '../src/plan/edit.ts'
import { readPlanFile, shapeOf, type PlanFile } from '../src/plan/files.ts'
import { ground, groundCache, groundFollower, TRIES } from '../src/plan/ground.ts'
import { homeOf, timeText } from '../src/plan/cards.tsx'
import { deletePicked } from '../src/plan/map-menu.ts'
import { corner, removeCorner, utmGrid } from '../src/plan/PlanLayers.tsx'
import { homeFollower, radiiOf } from '../src/plan/PlanSync.tsx'
import { columnText, setColumn } from '../src/plan/cells.tsx'
import { extraCommands } from '../src/plan/state.ts'
import { moved } from '../src/plan/StyleEditor.tsx'
import { cellLabel, heading, textColumns } from '../src/plan/table-cells.ts'
import { clampRange, zoomRange } from '../src/plan/TerrainProfile.tsx'
import { passes, radiusParams, takeItems } from '../src/plan/transfer.tsx'
import { placesOf } from '../src/plan/view.ts'

const wp = (lat: number, lng: number, alt = 100) => newItem(MAV_CMD.WAYPOINT, { frame: 3, lat, lng, alt })
const file = (name: string, text: string): PlanFile => ({ name, data: new TextEncoder().encode(text) })
const square = [{ lat: -35, lng: 149 }, { lat: -35, lng: 149.01 }, { lat: -35.01, lng: 149.01 }, { lat: -35.01, lng: 149 }]
beforeEach(() => {
  for (const type of [2, 1, 0] as const) {
    editor.type = type
    editor.clear()
  }
  for (const p of editor.polygons) editor.removePolygon(p.key)
  usePlanScreen.setState({ row: undefined, group: new Set(), polygon: undefined })
  corner.now = undefined
})

describe('the ground', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  it('asks once for a place and tells when it is known', async () => {
    const lookup = vi.fn((points: unknown[]) => Promise.resolve(points.map(() => 12 as number | null)))
    const cache = groundCache(lookup), heard = vi.fn()
    cache.subscribe(heard)
    expect(cache.at({ lat: 1, lng: 2 })).toBeUndefined()
    expect(cache.at({ lat: 1, lng: 2 })).toBeUndefined()
    await vi.advanceTimersByTimeAsync(50)
    expect(cache.at({ lat: 1, lng: 2 })).toBe(12)
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenCalledTimes(1)
    expect(cache.waiting).toBe(false)
  })
  it('does not ask again while the answer is on its way, and says that it waits', async () => {
    const lookup = vi.fn((points: unknown[]) => new Promise<(number | null)[]>((done) => setTimeout(() => done(points.map(() => 12)), 10_000)))
    const cache = groundCache(lookup)
    for (let i = 0; i < 20; i++) {
      cache.at({ lat: 1, lng: 2 })
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(cache.waiting).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(cache.at({ lat: 1, lng: 2 })).toBe(12)
    expect(cache.waiting).toBe(false)
  })
  it('asks again for what is still being downloaded, and gives up in the end', async () => {
    const lookup = vi.fn((points: unknown[]) => Promise.resolve(points.map(() => null)))
    const cache = groundCache(lookup)
    cache.at({ lat: 1, lng: 2 })
    expect(cache.waiting).toBe(true)
    await vi.advanceTimersByTimeAsync(200_000)
    expect(lookup).toHaveBeenCalledTimes(TRIES)
    expect(cache.waiting).toBe(false)
    cache.at({ lat: 1, lng: 2 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(lookup).toHaveBeenCalledTimes(TRIES)
  })
  it('follows a pointer that moves without coming and going, and shows nothing where nothing is known', async () => {
    // the answer takes longer than the pointer stays anywhere
    const cache = groundCache((points) => new Promise((done) => setTimeout(() => done(points.map((p) => (p.lat < 2 ? p.lat * 100 : null))), 60)))
    const under = groundFollower(cache)
    under({ lat: 1, lng: 0 })
    await vi.advanceTimersByTimeAsync(5000)
    expect(under({ lat: 1, lng: 0 })).toBe(100)
    await vi.advanceTimersByTimeAsync(5000)
    for (let i = 1; i <= 50; i++) {
      const height = under({ lat: 1 + i / 100, lng: 0 })
      expect(height).toBeLessThanOrEqual(100 + i)
      expect(height).toBeGreaterThan(90 + i)
      await vi.advanceTimersByTimeAsync(16)
    }
    await vi.advanceTimersByTimeAsync(200)
    expect(under({ lat: 1.5, lng: 0 })).toBeCloseTo(150)
    // over a place without data the last height goes after a second
    expect(under({ lat: 3, lng: 0 })).toBeCloseTo(150)
    await vi.advanceTimersByTimeAsync(2000)
    expect(under({ lat: 3, lng: 0 })).toBeUndefined()
  })
  it('fetches in parts', async () => {
    const lookup = vi.fn((points: { lat: number }[]) => Promise.resolve(points.map((p) => p.lat as number | null)))
    const found = await groundCache(lookup).fetch(Array.from({ length: 4500 }, (_, i) => ({ lat: i / 100, lng: 0 })))
    expect(lookup).toHaveBeenCalledTimes(3)
    expect(found[4321]).toBeCloseTo(43.21)
  })
})

describe('the plan\'s home beside the vehicle\'s', () => {
  const brisbane = { lat: -27.77212, lng: 153.23986, alt: 34 }, edwards = { lat: 34.98, lng: -117.86, alt: 700 }
  const moved = (by: number) => ({ ...brisbane, alt: brisbane.alt + by })
  const at = (home: typeof brisbane | undefined, armed = false, key = 'a') => ({ key, armed, home })
  it('goes with it as it moves, until one is placed, and again once the vehicle arms', () => {
    const follow = homeFollower()
    expect(follow(at(brisbane), undefined)).toEqual(brisbane)
    expect(follow(at(moved(0.1)), brisbane)).toEqual(moved(0.1))
    // Set Home Here, and a disarmed vehicle that moves its own with every fix
    for (const by of [0.2, 0.3, 0.4]) expect(follow(at(moved(by)), edwards)).toBeUndefined()
    expect(follow(at(moved(0.4), true), edwards)).toEqual(moved(0.4))
    // placed again in flight
    expect(follow(at(moved(0.5), true), edwards)).toBeUndefined()
    expect(follow(at(moved(0.5)), edwards)).toBeUndefined()
  })
  it('takes that of another vehicle, also when it comes later, but not over one placed meanwhile', () => {
    const follow = homeFollower()
    expect(follow(at(undefined), edwards)).toBeUndefined()
    expect(follow(at(brisbane), edwards)).toEqual(brisbane)
    expect(follow(at(undefined, false, 'b'), brisbane)).toBeUndefined()
    expect(follow(at(undefined, false, 'b'), edwards)).toBeUndefined()
    expect(follow(at(brisbane, false, 'b'), edwards)).toBeUndefined()
  })
})

describe('the table', () => {
  it('has the headings of the current row’s command', () => {
    const info = commandTable('Copter').byName('LOITER_TURNS')
    const [p1, , p3] = textColumns(0, 'GEO')
    expect(heading(p1!, info)).toBe(info!.labels[0])
    expect(heading(p3!, undefined)).toBe('P3')
    const alt = textColumns(0, 'GEO').at(-1)!
    expect(heading(alt, info)).toBe('Alt')
    expect(cellLabel(alt, info, 4)).toBe('Alt (m) of 4')
  })
  it('has the columns of the coordinates chosen, and none for a fence’s altitude', () => {
    expect(textColumns(0, 'GEO').map((c) => c.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'lat', 'lng', 'alt'])
    expect(textColumns(0, 'UTM').map((c) => c.id).slice(4)).toEqual(['zone', 'easting', 'northing', 'alt'])
    expect(textColumns(1, 'MGRS').map((c) => c.id).slice(4)).toEqual(['mgrs'])
  })
  it('takes a cell in each system, and refuses what is no number', () => {
    const [key] = editor.addItems([wp(-35, 149)])
    expect(setColumn(key!, 'alt', '12.5')).toBe(true)
    expect(columnText(editor.row(key!)!, 'alt')).toBe('12.5')
    expect(setColumn(key!, 'alt', 'x')).toBe(false)
    const easting = Number(columnText(editor.row(key!)!, 'easting'))
    expect(setColumn(key!, 'easting', String(easting + 100))).toBe(true)
    expect(Number(columnText(editor.row(key!)!, 'easting'))).toBeCloseTo(easting + 100, 1)
    const mgrs = columnText(editor.row(key!)!, 'mgrs')
    expect(setColumn(key!, 'mgrs', mgrs)).toBe(true)
    expect(setColumn(key!, 'mgrs', 'nowhere')).toBe(false)
  })
  it('adds below the current row, and duplicates it', () => {
    const [a] = editor.addItems([wp(1, 1), wp(2, 2)])
    pickRow(a)
    const b = addBelow()
    expect(editor.index(b)).toBe(1)
    duplicate(a!)
    expect(editor.rows.map((r) => r.lat)).toEqual([1, 1, 0, 2])
    expect(usePlanScreen.getState().row).toBe(editor.rows[1]!.key)
  })
  it('makes the next row current as one is deleted', () => {
    const [a, b, c] = editor.addItems([wp(1, 1), wp(2, 2), wp(3, 3)])
    pickRow(b)
    removeRows([b!])
    expect(usePlanScreen.getState().row).toBe(c)
    removeRows([c!])
    expect(usePlanScreen.getState().row).toBe(a)
  })
})

describe('deleting on the map', () => {
  it('takes the group before the current row, in one step to undo', () => {
    const [a, b, c] = editor.addItems([wp(1, 1), wp(2, 2), wp(3, 3)])
    usePlanScreen.setState({ group: new Set([a!, b!]), row: c })
    deletePicked()
    expect(editor.rows.map((r) => r.key)).toEqual([c])
    editor.undo()
    expect(editor.rows).toHaveLength(3)
  })
  it('takes a corner of a fence, and the fence with the third last', () => {
    showPlan(1)
    const [key] = editor.addPolygons([square])
    drawnPolygonToFence(key!, true)
    expect(editor.rows.map((r) => r.p1)).toEqual([4, 4, 4, 4])
    removeRows([editor.rows[1]!.key])
    expect(editor.rows.map((r) => r.p1)).toEqual([3, 3, 3])
    removeRows([editor.rows[1]!.key])
    expect(editor.rows).toHaveLength(0)
  })
  it('takes a corner of a plain polygon, and the polygon with the third last', () => {
    const [key] = editor.addPolygons([square])
    removeCorner({ polygon: key!, index: 0 })
    expect(editor.polygon(key!)!.corners).toHaveLength(3)
    removeCorner({ polygon: key!, index: 0 })
    expect(editor.polygon(key!)).toBeUndefined()
  })
})

describe('the fence', () => {
  it('keeps a polygon drawn here as a plain one when it is cleared, and drops the others', () => {
    showPlan(1)
    editor.addItems([newItem(MAV_CMD.FENCE_CIRCLE_EXCLUSION, { p1: 30, lat: 1, lng: 1 })])
    const [key] = editor.addPolygons([square])
    drawnPolygonToFence(key!, true)
    const fence = editor.fencePolygons[0]!
    setFenceKind(fence, false)
    expect(editor.fencePolygons[0]!.command).toBe(MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION)
    clearAll()
    expect(editor.rows).toHaveLength(0)
    expect(editor.polygons.map((p) => p.corners)).toEqual([square])
    editor.undo()
    expect(editor.rows).toHaveLength(5)
    expect(editor.polygons).toHaveLength(0)
  })
  it('is a plain polygon again with the kind it has already', () => {
    showPlan(1)
    const [key] = editor.addPolygons([square])
    drawnPolygonToFence(key!, true)
    setFenceKind(editor.fencePolygons[0]!, true)
    expect(editor.rows).toHaveLength(0)
    expect(usePlanScreen.getState().polygon?.kind).toBe('polygon')
  })
})

describe('drawing', () => {
  const p = (x: number, y: number) => ({ x, y })
  it('ends on the first corner, and takes no corner twice', () => {
    const three = [p(0, 0), p(100, 0), p(100, 100)]
    expect(pressWhileDrawing([], p(5, 5))).toBe('corner')
    expect(pressWhileDrawing(three.slice(0, 2), p(3, 3))).toBe('corner')
    expect(pressWhileDrawing(three, p(3, 3))).toBe('finish')
    expect(pressWhileDrawing(three, p(101, 101))).toBe('none')
  })
  it('finds the outline under a press and the points in a box', () => {
    const a = { ref: 'a', corners: [p(0, 0), p(100, 0), p(100, 100), p(0, 100)] }, b = { ref: 'b', corners: [p(50, 0), p(150, 0), p(150, 100)] }
    expect(outlineAt([a, b], p(75, 4))).toBe('b')
    expect(outlineAt([a, b], p(4, 50))).toBe('a')
    expect(outlineAt([a, b], p(30, 50))).toBeUndefined()
    expect(inBox([{ key: 1, x: 5, y: 5 }, { key: 2, x: 50, y: 5 }], p(20, 20), p(0, 0))).toEqual([1])
  })
  it('draws the UTM grid ten kilometers, one or a hundred meters apart by what is in view', () => {
    const lines = utmGrid(149, -35.02, 149.03, -35)
    expect(lines.length).toBeGreaterThan(20)
    const xs = lines.map((l) => toUtm(l[0]!).x).filter((x) => Math.abs(x % 100) < 0.5 || Math.abs((x % 100) - 100) < 0.5)
    expect(xs.length).toBeGreaterThan(20)
    expect(utmGrid(0, -0.01, 0.02, 0.01).flat().every((c) => Math.abs(c.lat) < 0.05)).toBe(true)
    expect(utmGrid(0, 85, 1, 86)).toEqual([])
  })
})

describe('files', () => {
  const o = { defaultAlt: 80, frame: 3 }
  const read = (f: PlanFile) => readPlanFile(f, [f], o)
  it('takes a mission from waypoints and JSON, with its home apart', () => {
    const home = { lat: -35, lng: 149, alt: 584 }, items = [wp(-35.1, 149.1, 50), wp(-35.2, 149.2, 60)]
    for (const f of [file('a.waypoints', writeWaypoints(home, items)), file('a.mission', writeMissionJson(home, items))]) {
      const found = read(f)
      expect(found.type).toBe(0)
      expect(found.home!.lat).toBeCloseTo(-35)
      expect(found.items.map((i) => i.alt)).toEqual([50, 60])
    }
  })
  it('knows a fence and rally points by their items, and the old files by their ending', () => {
    const fence = writeWaypoints(undefined, [newItem(MAV_CMD.FENCE_CIRCLE_INCLUSION, { p1: 40, lat: 1, lng: 2 })])
    expect(read(file('x.waypoints', fence)).type).toBe(1)
    expect(read(file('x.txt', writeWaypoints(undefined, [newItem(MAV_CMD.RALLY_POINT, { lat: 1, lng: 2, alt: 30 })]))).type).toBe(2)
    const fen = read(file('old.FEN', writeFence(square[0]!, square, '1')))
    expect(fen.type).toBe(1)
    expect(fen.items.map((i) => i.command)).toEqual([MAV_CMD.FENCE_RETURN_POINT, ...square.map(() => MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION)])
    expect(read(file('old.ral', writeRally([{ lat: 1, lng: 2, alt: 30 }], '1')))).toMatchObject({ type: 2, items: [{ command: MAV_CMD.RALLY_POINT, alt: 30 }] })
  })
  it('makes a KML’s lines waypoints, at Default Alt where they have no height, and its marks points of interest', () => {
    const found = read(file('a.kml', '<kml><Document><Placemark><name>Gate</name><Point><coordinates>149,-35,0</coordinates></Point></Placemark><Placemark><LineString><coordinates>149,-35,60 149.1,-35.1,0</coordinates></LineString></Placemark></Document></kml>'))
    expect(found.items.map((i) => i.alt)).toEqual([60, 80])
    expect(found.pois).toEqual([expect.objectContaining({ name: 'Gate', lat: -35 })])
  })
  it('finds a shape file’s sidecars whatever their case', () => {
    const shp = file('Area.shp', 's'), all = [shp, file('AREA.DBF', 'd'), file('area.prj', 'p'), file('other.prj', 'q')]
    expect(shapeOf(all, shp)).toMatchObject({ prj: 'p', dbf: all[1]!.data })
  })
})

describe('read and write', () => {
  const ask = (answer: boolean) => ({ message: vi.fn(() => Promise.resolve()), question: vi.fn(() => Promise.resolve(answer)) })
  it('stops for a missing home and a low altitude, and says which', async () => {
    const a = ask(true)
    expect(await passes([{ kind: 'no home' }], 0, false, a, vi.fn())).toBe(false)
    expect(a.message).toHaveBeenLastCalledWith('Write', 'Your home location is invalid')
    expect(await passes([{ kind: 'low', number: 3 }], 0, false, a, vi.fn())).toBe(false)
    expect(a.message).toHaveBeenLastCalledWith('Write', 'Low alt on WP#3\nPlease reduce the alt warning, or increase the altitude')
    expect(await passes([{ kind: 'no home' }], 1, false, a, vi.fn())).toBe(true)
  })
  it('asks about Absolute and turns to Relative on No, and about a zero altitude', async () => {
    const no = ask(false), relative = vi.fn()
    expect(await passes([{ kind: 'absolute' }], 0, false, no, relative)).toBe(true)
    expect(relative).toHaveBeenCalledOnce()
    expect(await passes([{ kind: 'zero altitude', number: 2 }], 0, true, no, relative)).toBe(false)
    expect(no.question).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining('WP# 2 has zero altitude. If you actually') as string }))
  })
  it('sets only the radii the vehicle has, in their own units', () => {
    const has = (...names: string[]) => (n: string) => names.includes(n)
    expect(radiusParams(has('WPNAV_RADIUS'), 2, 60)).toEqual([{ name: 'WPNAV_RADIUS', value: 200 }])
    expect(radiusParams(has('WP_RADIUS', 'WP_LOITER_RAD'), 90, -60)).toEqual([{ name: 'WP_RADIUS', value: 90 }, { name: 'WP_LOITER_RAD', value: -60 }])
  })
  it('takes the vehicle’s radii in meters', () => {
    const from = (o: Record<string, number>) => radiiOf((n) => o[n])
    expect(from({ WPNAV_RADIUS: 200 })).toEqual({ wpRadius: 2 })
    expect(from({ WP_RADIUS_M: 3, WPNAV_RADIUS: 200 })).toEqual({ wpRadius: 3 })
    expect(from({ WP_RADIUS: 90, WP_LOITER_RAD: -60 })).toEqual({ wpRadius: 90, loiterRadius: -60 })
  })
  it('shows what was read, with its home, as not changed', () => {
    editor.addItems([wp(5, 5)])
    takeItems(0, [wp(-35, 149, 584), wp(-35.1, 149.1)])
    expect(editor.rows).toHaveLength(1)
    expect(editor.home).toEqual({ lat: -35, lng: 149, alt: 584 })
    expect(editor.isChanged(0)).toBe(false)
    editor.undo()
    expect(editor.rows[0]!.lat).toBe(5)
  })
})

describe('the legacy overlay', () => {
  it('goes from waypoint to waypoint, and dashed from home and back', () => {
    const home = { lat: -35, lng: 149, alt: 0 }
    const items = [newItem(MAV_CMD.TAKEOFF, { alt: 20 }), wp(-35.01, 149), newItem(MAV_CMD.DO_SET_ROI, { lat: -35.02, lng: 149.02 }), wp(-35.01, 149.01), newItem(MAV_CMD.DO_JUMP, { p1: 2, p2: 3 })]
    const now = missionOverlay(home, items, { vehicle: 'Copter', wpRadius: 2, loiterRadius: 60, units: editor.settings.units })
    const { segments, markers } = legacyOverlay(now, home, items)
    expect(segments.map((s) => [s.flags, s.path[0]!.lng, s.path.at(-1)!.lng])).toEqual([[SEGMENT.ALTERNATE, 149, 149], [SEGMENT.ALTERNATE, 149.01, 149], [0, 149, 149.01]])
    expect(markers).toBe(now.markers)
  })
})

describe('the rest', () => {
  it('keeps a stretch of the profile in the route, and zooms about the pointer', () => {
    expect(clampRange({ start: -50, end: 100 }, 1000)).toEqual({ start: 0, end: 150 })
    expect(clampRange({ start: 990, end: 995 }, 1000)).toEqual({ start: 960, end: 1000 })
    const r = zoomRange({ start: 0, end: 1000 }, 250, 0.8, 1000)
    expect(r).toEqual({ start: 50, end: 850 })
    expect((250 - r.start) / (r.end - r.start)).toBeCloseTo(0.25)
  })
  it('says what is wrong with home as it is typed', () => {
    expect(homeOf('91', '0', '0')).toBe('The latitude is a number from -90 to 90.')
    expect(homeOf('1', '', '0')).toBe('The longitude is a number from -180 to 180.')
    expect(homeOf('1', '2', 'x')).toBe('The altitude is a number.')
    expect(homeOf('1', '2', '3')).toEqual({ lat: 1, lng: 2, alt: 3 })
  })
  it('writes a time as people say it', () => expect([42, 580, 7320].map(timeText)).toEqual(['42 s', '9 min 40 s', '2 h 2 min']))
  it('reads the user’s own commands, and nothing from settings that aren’t JSON', () => {
    expect(extraCommands('{"MY_CMD":["A","B"]}', '{"MY_CMD":31010}')).toEqual({ labels: { MY_CMD: ['A', 'B'] }, ids: { MY_CMD: 31010 } })
    expect(extraCommands('oops', '')).toBeUndefined()
  })
  it('moves a style’s rule, and not past the ends', () => {
    expect(moved([1, 2, 3], 1, 1)).toEqual([1, 3, 2])
    expect(moved([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  })
  it('counts a circle’s size as part of where a fence is', () => {
    expect(placesOf([newItem(MAV_CMD.FENCE_CIRCLE_INCLUSION, { p1: 100, lat: 1, lng: 1 })])).toHaveLength(4)
    expect(placesOf([newItem(MAV_CMD.DO_JUMP), wp(1, 1)])).toEqual([{ lat: 1, lng: 1 }])
  })
  it('puts the ticked rows Default Alt over the ground', async () => {
    const at = vi.spyOn(ground, 'fetch').mockResolvedValue([])
    const [a, b] = editor.addItems([wp(-35, 149, 10), wp(-35.1, 149, 10)])
    editor.setHome({ lat: -35, lng: 149, alt: 500 })
    editor.configure({ defaultAlt: 100, terrain: () => 550, units: editor.settings.units })
    editor.check([a!], true)
    await verifyHeights()
    expect(editor.row(a!)!.alt).toBe(150)
    expect(editor.row(b!)!.alt).toBe(10)
    at.mockRestore()
  })
})
