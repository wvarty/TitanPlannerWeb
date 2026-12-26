import { describe, expect, it } from 'vitest'
import { MAV_CMD, MAV_FRAME } from '../../src/mavlink/generated/enums.ts'
import { commandTable, fliesTo } from '../../src/mission/commands.ts'
import { PlanEditor, type EditorSettings } from '../../src/mission/editor.ts'
import { newItem } from '../../src/mission/items.ts'
import { displayUnits } from '../../src/util/units.ts'

const feet = displayUnits({ distunits: 'Feet', altunits: 'Feet' })
const at = { lat: 34.98, lng: -117.86 }
const editor = (o: Partial<EditorSettings> = {}) => new PlanEditor({ vehicle: 'Copter', ...o })
const wps = (e: PlanEditor, n: number) => Array.from({ length: n }, (_, i) => e.addAt({ lat: 10 + i / 1000, lng: 20 }))
const commands = (e: PlanEditor) => e.rows.map((r) => r.command)

describe('the command list', () => {
  it('is each vehicle\'s own', () => {
    const copter = commandTable('Copter')
    expect(copter.commands[0]).toMatchObject({ name: 'WAYPOINT', id: 16, labels: ['Delay', '', '', '', 'Lat', 'Long', 'Alt (m)'] })
    expect(commandTable('Copter', 0, feet).byName('WAYPOINT')!.labels[6]).toBe('Alt (ft)')
    expect(commandTable('Plane').byName('WAYPOINT')!.labels).not.toEqual(copter.byName('WAYPOINT')!.labels)
    expect(commandTable('Unknown').commands).toEqual(copter.commands)
    expect(commandTable('Rover').commands).not.toEqual(copter.commands)
    for (const v of ['Copter', 'Plane', 'Rover'] as const)
      for (const c of commandTable(v).commands) expect([c.labels.length, c.multipliers.length, c.id > 0]).toEqual([7, 7, true])
  })
  it('has the fence\'s and the rally points\'', () => {
    expect(commandTable('Copter', 1).commands.map((c) => c.name)).toEqual(['FENCE_RETURN_POINT', 'FENCE_POLYGON_VERTEX_INCLUSION',
      'FENCE_POLYGON_VERTEX_EXCLUSION', 'FENCE_CIRCLE_EXCLUSION', 'FENCE_CIRCLE_INCLUSION', 'FENCE_HOME_CIRCLE_INCLUSION'])
    expect(commandTable('Copter', 2, feet).commands.map((c) => c.labels[6])).toEqual(['Alt (ft)'])
  })
  it('takes the user\'s own', () => {
    const t = commandTable('Copter', 0, feet, { labels: { MY_COMMAND: ['Speed'], WAYPOINT: ['Mine'] }, ids: { MY_COMMAND: 42000 } })
    expect(t.byId(42000)).toMatchObject({ name: 'MY_COMMAND', labels: ['Speed', '', '', '', '', '', ''] })
    expect(t.byName('WAYPOINT')!.labels[0]).toBe('Mine')
  })
  it('knows what is flown to', () => {
    expect([MAV_CMD.WAYPOINT, MAV_CMD.DO_JUMP, MAV_CMD.CONDITION_YAW, MAV_CMD.RALLY_POINT].map(fliesTo)).toEqual([true, false, false, true])
  })
})

describe('PlanEditor', () => {
  it('adds where the map was clicked, as the settings have it', () => {
    const e = editor({ units: feet, defaultAlt: 100 / feet.alt.multiplier, altMode: 10 })
    const key = e.addAt({ lat: 34.123456789, lng: -117.123456749 })
    expect(e.row(key)).toMatchObject({ command: MAV_CMD.WAYPOINT, frame: 10, lat: 34.1234568, lng: -117.1234567 })
    expect(e.cellText(e.row(key)!, 'alt')).toBe('100')
    e.configure({ spline: true })
    expect(e.row(e.addAt(at))!.command).toBe(MAV_CMD.SPLINE_WAYPOINT)
    e.configure({ defaultAlt: 0 })
    expect(e.cellText(e.row(e.addAt(at))!, 'alt')).toBe('15')
    e.type = 1
    e.configure({ wpRadius: 12.346 })
    expect(e.row(e.addAt(at))).toMatchObject({ command: MAV_CMD.FENCE_CIRCLE_EXCLUSION, p1: 12.35, alt: 0 })
    e.type = 2
    expect(e.row(e.addAt(at))).toMatchObject({ command: MAV_CMD.RALLY_POINT })
  })
  it('says what a click on the map would add, without adding it', () => {
    const e = editor({ defaultAlt: 80, altMode: 3 })
    // a waypoint, a spline one, a fence's circle and a rally point: each as the click that follows adds it
    for (const set of [() => undefined, () => e.configure({ spline: true }), () => { e.type = 1 }, () => { e.type = 2 }]) {
      set()
      const before = e.rows.length, would = e.previewAt(at)
      expect(e.rows).toHaveLength(before)
      expect(e.row(e.addAt(at))).toMatchObject(would)
    }
    e.type = 0
    expect(e.previewAt(at)).toMatchObject({ command: MAV_CMD.SPLINE_WAYPOINT, frame: 3, alt: 80, lat: at.lat, lng: at.lng })
  })
  it('puts Default Alt over the terrain with verify height on', () => {
    const e = editor({ verifyHeight: true, defaultAlt: 50, terrain: (p) => (p.lat > 50 ? undefined : 200.4) })
    e.setHome({ ...at, alt: 100 })
    expect(e.row(e.addAt(at))!.alt).toBe(150)
    expect(e.row(e.addAt({ lat: 60, lng: 0 }))!.alt).toBe(50)
    e.configure({ altMode: 0 })
    expect(e.row(e.add(MAV_CMD.WAYPOINT, { ...at, alt: 5 }))!.alt).toBe(250)
  })
  it('has a drag take its altitude along with the terrain', () => {
    const e = editor({ verifyHeight: true, defaultAlt: 50, terrain: (p) => p.lat * 10 })
    e.setHome({ lat: 10, lng: 0, alt: 100 })
    const key = e.addAt({ lat: 10, lng: 0 })
    expect(e.row(key)!.alt).toBe(50)
    e.beginGroup()
    for (const lat of [10.5, 11, 12]) e.drag(key, { lat, lng: 0 })
    e.endGroup()
    expect(e.row(key)).toMatchObject({ lat: 12, alt: 70 })
    e.undo()
    expect(e.row(key)).toMatchObject({ lat: 10, alt: 50 })
  })
  it('changes what TP changes with the command', () => {
    const e = editor({ units: feet, defaultAlt: 30.48 })
    const key = e.addAt(at)
    e.setCommand(key, MAV_CMD.LAND)
    expect(e.row(key)!.alt).toBe(0)
    e.setCommand(key, MAV_CMD.TAKEOFF)
    expect(e.row(key)).toMatchObject({ lat: 0, lng: 0 })
    expect(e.cellText(e.row(key)!, 'alt')).toBe('100')
    e.setCommand(key, MAV_CMD.DO_DIGICAM_CONTROL)
    expect(e.row(key)!.lat).toBe(1)
    // the number shown stays, though it isn't an altitude now
    expect(e.cellText(e.row(key)!, 'alt')).toBe('100')
    e.setCommand(key, 12345)
    expect(e.commandName(e.row(key)!)).toBe('UNKNOWN')
  })
  it('reads and shows its cells in the display\'s units', () => {
    const e = editor({ units: feet })
    const key = e.addAt(at)
    e.setCell(key, 'alt', '250.5')
    expect(e.row(key)!.alt).toBeCloseTo(76.3524, 4)
    expect(e.cellText(e.row(key)!, 'alt')).toBe('250.5')
    e.setCell(key, 'p1', '-3')
    expect(e.row(key)!.p1).toBe(0)
    e.setCell(key, 'lat', ' 34.5 ')
    e.setCell(key, 'lng', '')
    expect(e.row(key)).toMatchObject({ lat: 34.5, lng: 0 })
    expect(() => e.setCell(key, 'p2', '1..2')).toThrow()
    const mgrs = e.mgrs(e.row(key)!)
    e.setMgrs(key, mgrs)
    expect(e.row(key)!.lat).toBeCloseTo(34.5, 4)
    e.setUtm(key, { ...e.utm(e.row(key)!), y: 0 })
    expect(e.row(key)!.lat).toBeCloseTo(0, 6)
  })
  it('moves, removes and reverses', () => {
    const e = editor()
    const [a, b, c] = wps(e, 3) as [number, number, number]
    const keys = () => e.rows.map((r) => r.key)
    e.move(c, -1)
    expect(keys()).toEqual([a, c, b])
    e.move(a, -1)
    e.move(b, 1)
    expect(keys()).toEqual([a, c, b])
    e.reverse()
    expect(keys()).toEqual([b, c, a])
    e.remove([b, a])
    expect(keys()).toEqual([c])
    for (let i = 0; i < 6; i++) e.undo()
    expect(keys()).toEqual([])
    expect(e.canUndo).toBe(false)
    for (let i = 0; i < 6; i++) e.redo()
    expect(keys()).toEqual([c])
    expect(e.canRedo).toBe(false)
  })
  it('modifies all the altitudes', () => {
    const e = editor({ units: feet, defaultAlt: 100 / feet.alt.multiplier })
    wps(e, 2)
    const alts = () => e.rows.map((r) => e.cellText(r, 'alt'))
    e.modifyAltitudes('20')
    expect(alts()).toEqual(['120', '120'])
    e.modifyAltitudes('*2')
    expect(alts()).toEqual(['240', '240'])
    expect(() => e.modifyAltitudes('up')).toThrow()
  })
  it('leaves DO_JUMP alone as TP does, and renumbers it where asked', () => {
    for (const renumberJumps of [false, true]) {
      const e = editor({ renumberJumps })
      const [a, b, c] = wps(e, 3) as [number, number, number]
      const jump = e.add(MAV_CMD.DO_JUMP, { p1: 2, p2: 5 })
      const to = () => e.row(jump)!.p1
      e.add(MAV_CMD.WAYPOINT, at, 0)
      expect(to()).toBe(renumberJumps ? 3 : 2)
      e.move(c, -1)
      expect(to()).toBe(renumberJumps ? 4 : 2)
      e.remove([a])
      expect(to()).toBe(renumberJumps ? 3 : 2)
      e.update(jump, { p1: 1 })
      expect(to()).toBe(1)
      e.undo()
      // the item it went to is gone: left as it was
      e.remove([b])
      expect(to()).toBe(renumberJumps ? 3 : 2)
    }
  })
  it('undoes only what changed something, up to 40 steps, and keeps the ticks', () => {
    const e = editor()
    const [a, b] = wps(e, 2) as [number, number]
    e.update(a, { p1: 3 })
    e.update(a, { p1: 3 })
    e.check([b], true)
    e.undo()
    expect(e.rows.map((r) => [r.p1, r.checked ?? false])).toEqual([[0, false], [0, true]])
    e.redo()
    expect(e.row(a)!.p1).toBe(3)
    e.setHome({ ...at, alt: 5 })
    e.undo()
    expect(e.home).toBeUndefined()
    e.undo()
    e.addAt(at)
    expect(e.canRedo).toBe(false)
    for (let i = 0; i < 60; i++) e.update(a, { p1: i + 10 })
    let n = 0
    for (; e.canUndo; n++) e.undo()
    expect(n).toBe(40)
  })
  it('keeps three plans, each with its own undo', () => {
    const e = editor()
    wps(e, 2)
    e.type = 1
    expect([e.rows.length, e.canUndo]).toEqual([0, false])
    e.addAt(at)
    e.type = 0
    e.undo()
    expect([e.rows.length, e.items(1).length]).toEqual([1, 1])
  })
  it('shows the vehicle\'s copy until it is changed here', () => {
    const e = editor()
    const copy = (n: number) => Array.from({ length: n }, (_, i) => newItem(MAV_CMD.WAYPOINT, { lat: i, lng: 1, alt: 100 }))
    e.setVehicleItems(0, copy(2))
    expect([e.rows.length, e.isChanged()]).toEqual([2, false])
    e.setVehicleItems(0, copy(3))
    expect(e.rows).toHaveLength(3)
    e.remove([e.rows[0]!.key])
    expect(e.isChanged()).toBe(true)
    e.setVehicleItems(0, copy(4))
    expect(e.rows).toHaveLength(2)
    e.setVehicleItems(0, copy(4), true)
    expect([e.rows.length, e.isChanged()]).toEqual([4, false])
    e.undo()
    expect(e.rows).toHaveLength(2)
    e.setVehicleItems(1, [newItem(MAV_CMD.FENCE_RETURN_POINT, at)])
    expect(e.items(1)).toHaveLength(1)
  })
  it('loads up to an empty item, and the altitude mode with it', () => {
    const e = editor()
    e.load([newItem(MAV_CMD.WAYPOINT, { ...at, frame: MAV_FRAME.GLOBAL }), newItem(MAV_CMD.DO_JUMP, { p1: 1 }), newItem(0), newItem(16)])
    expect([e.rows.length, e.settings.altMode]).toEqual([2, 0])
    e.load([newItem(MAV_CMD.LAND, at)], true)
    expect(commands(e)).toEqual([16, MAV_CMD.DO_JUMP, MAV_CMD.LAND])
  })
  it('inserts on a leg before its bookmarks', () => {
    const e = editor()
    const [, b] = wps(e, 2) as [number, number]
    e.add(MAV_CMD.DO_LAND_START, {}, 1)
    e.insertOnLeg(b, at)
    expect(commands(e)).toEqual([16, 16, MAV_CMD.DO_LAND_START, 16])
  })
  it('verifies the ticked rows\' heights', () => {
    const e = editor({ defaultAlt: 50, terrain: (p) => (p.lat > 50 ? undefined : 120) })
    expect(e.verifyHeights()).toBe('no rows')
    const a = e.addAt(at)
    const far = e.addAt({ lat: 60, lng: 1 })
    const jump = e.add(MAV_CMD.DO_JUMP)
    e.check([a, far, jump], true)
    expect(e.verifyHeights()).toBe('no home')
    e.setHome({ ...at, alt: 100 })
    expect(e.verifyHeights()).toEqual({ changed: 1, noTerrain: 1, noPosition: 1 })
    expect(e.row(a)!.alt).toBe(70)
    e.configure({ defaultAlt: 0 })
    expect(e.verifyHeights()).toBe('no default altitude')
  })
  it('finds what TP stops a write for', () => {
    const e = editor({ units: feet, defaultAlt: 100 / feet.alt.multiplier, altMode: 0 })
    const [a, b] = wps(e, 2) as [number, number]
    e.update(b, { alt: 0 })
    expect(e.problems(0)).toEqual([{ kind: 'no home' }, { kind: 'absolute' }, { kind: 'zero altitude', number: 2 }])
    e.setHome({ ...at, alt: 0 })
    e.configure({ altMode: 3 })
    expect(e.problems(100 / feet.alt.multiplier)).toEqual([{ kind: 'low', number: 2 }, { kind: 'zero altitude', number: 2 }])
    e.setCommand(b, MAV_CMD.LAND)
    expect(e.row(a)).toBeDefined()
    expect(e.problems(10)).toEqual([])
  })
})

const square = [{ lat: 10, lng: 20 }, { lat: 10, lng: 20.01 }, { lat: 10.01, lng: 20.01 }, { lat: 10.01, lng: 20 }]
describe('polygons and the fence', () => {
  it('makes a fence of a polygon and a polygon of a fence, in one step each', () => {
    const e = editor()
    e.type = 1
    const [key] = e.addPolygons([square]) as [number]
    e.polygonToFence(key, true)
    expect(e.polygons).toEqual([])
    expect(e.rows.map((r) => [r.p1, r.alt, r.lat])).toEqual(square.map((c, i) => [4, i, c.lat]))
    const [fence] = e.fencePolygons
    expect(fence).toMatchObject({ start: 0, count: 4, command: MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION, corners: square })
    e.setFenceKind(fence!, false)
    expect(e.fencePolygons[0]!.command).toBe(MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION)
    e.setFenceKind(e.fencePolygons[0]!, false)
    expect([e.rows.length, e.polygons[0]!.corners]).toEqual([0, square])
    for (let i = 0; i < 3; i++) e.undo()
    expect([e.rows.length, e.polygons.length]).toEqual([0, 1])
  })
  it('counts the corners again when one is added or removed', () => {
    const e = editor()
    e.type = 1
    e.addAt(at)
    const [a, b] = e.addPolygons([square, square]) as [number, number]
    e.polygonToFence(a, true)
    e.polygonToFence(b, true)
    const p1s = () => e.rows.slice(1).map((r) => r.p1)
    e.insertOnLeg(e.rows[6]!.key, at)
    expect(p1s()).toEqual([4, 4, 4, 4, 5, 5, 5, 5, 5])
    // the last side, back to the first corner
    e.insertOnLeg(e.rows[1]!.key, at)
    expect(p1s()).toEqual([5, 5, 5, 5, 5, 5, 5, 5, 5, 5])
    expect(e.rows[5]!.lat).toBe(at.lat)
    e.removeFenceCorner(e.rows[1]!.key)
    expect(p1s()).toEqual([4, 4, 4, 4, 5, 5, 5, 5, 5])
    expect(e.fencePolygons).toHaveLength(2)
  })
  it('offsets either, and says where nothing is left', () => {
    const e = editor()
    e.type = 1
    const [key] = e.addPolygons([square]) as [number]
    expect(e.offsetPolygon(key, -5000)).toBe(false)
    expect(e.offsetPolygon(key, 10)).toBe(true)
    e.polygonToFence(key, true)
    expect(e.offsetFence(e.fencePolygons[0]!, -10)).toBe(true)
    expect(e.fencePolygons[0]!.corners[0]!.lat).toBeCloseTo(10, 6)
  })
  it('has one return point', () => {
    const e = editor()
    e.type = 1
    e.setFenceReturn(at)
    e.setFenceReturn({ lat: 1, lng: 2 })
    expect(e.items()).toMatchObject([{ command: MAV_CMD.FENCE_RETURN_POINT, lat: 1, lng: 2 }])
  })
  it('takes a polygon from three waypoints or more', () => {
    const e = editor()
    wps(e, 2)
    expect(e.polygonFromWaypoints()).toBeUndefined()
    e.addAt(at)
    expect(e.polygon(e.polygonFromWaypoints()!)!.corners).toHaveLength(3)
  })
})

it("has nothing to undo of a home the vehicle gave, and doesn't undo it with what came before", () => {
  const e = new PlanEditor()
  e.followHome({ lat: 1, lng: 2, alt: 3 })
  e.undo()
  expect(e.home).toEqual({ lat: 1, lng: 2, alt: 3 })
  e.setHome({ lat: 5, lng: 5, alt: 5 })
  e.followHome({ lat: 7, lng: 7, alt: 7 })
  e.undo()
  expect(e.home).toEqual({ lat: 1, lng: 2, alt: 3 })
})
