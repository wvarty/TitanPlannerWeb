/** TP MissionPlannerTests/Controls/Map3DTerrainTests.cs: UtmProjectionTests to MaxZoomTests and TileLoaderTests. */
import { describe, expect, it } from 'vitest'
import { fromCentralMeridian, fromUtm, toUtm, WorldFrame, ZONE_CHANGE, zoneFor } from '../../src/map3d/frame.ts'
import { gridArea, loadTile, type Sources } from '../../src/map3d/load.ts'
import { TileLoader, type TileResult } from '../../src/map3d/loader.ts'
import { Frustum, lookAt, multiply, perspective } from '../../src/map3d/matrix.ts'
import { buildIndices, buildMesh, DEM_METERS, FLOATS, gridLatLngs, gridSizeFor, heightsFromAncestor, indexCount, MAX_GRID, MIN_GRID, vertexCount } from '../../src/map3d/mesh.ts'
import { AHEAD_ZOOM, ROOT_ZOOM, TerrainQuadtree, type Selection, type TileRequest } from '../../src/map3d/quadtree.ts'
import { Terrain } from '../../src/map3d/terrain.ts'
import { ancestorAt, centerLat, centerLng, childOf, fogRange, latLngToTile, maxZoomFor, parentOf, tileKey, tileLat, tileLng, tileMeters, tileName, viewRadius, type TileId } from '../../src/map3d/tiles.ts'
import { toUtm as geodesyUtm, utmZone } from '../../src/mission/geodesy.ts'

const places = [[37.4219, -122.0841], [40.015, -105.2705], [33.749, -84.388], [51.5072, -0.1276], [-33.8688, 151.2093], [-37.8136, 144.9631], [1.3521, 103.8198], [64.1466, -21.9426]] as const

describe('UtmProjection', () => {
  it('matches the conversion the rest uses', () => {
    for (const [lat, lng] of places) {
      const zone = Math.abs(utmZone({ lat, lng }))
      const want = geodesyUtm({ lat, lng })
      const got = toUtm(lat, lng, zoneFor(lat, lng))
      expect(Math.abs(zoneFor(lat, lng))).toBe(zone)
      expect(got.e).toBeCloseTo(want.x, 1)
      expect(Math.abs(got.n - want.y)).toBeLessThan(0.02)
    }
  })
  it('round trips inside and well outside the zone', () => {
    for (const [lat, lng] of places)
      for (const off of [0, 2, -3, 5]) {
        const zone = zoneFor(lat, lng)
        const { e, n } = toUtm(lat, lng + off, zone)
        const back = fromUtm(e, n, zone)
        expect(Math.abs(back.lat - lat)).toBeLessThan(1e-8)
        expect(Math.abs(back.lng - lng - off)).toBeLessThan(1e-8)
      }
  })
  it('keeps the origin near the center without changing zone', () => {
    const f = new WorldFrame()
    expect(f.update(40, -105)).toBe(true)
    const { zoneVersion, version } = f
    expect(f.update(40.01, -105)).toBe(false)
    expect(f.update(40.2, -105)).toBe(true)
    expect([f.version, f.zoneVersion]).toEqual([version + 1, zoneVersion])
    const o = f.toLocal(40.2, -105)
    expect(Math.hypot(o.x, o.y)).toBeLessThan(1e-6)
    const p = f.toLatLng(1000, 2000)
    const back = f.toLocal(p.lat, p.lng)
    expect(back.x).toBeCloseTo(1000, 4)
    expect(back.y).toBeCloseTo(2000, 4)
  })
  it('changes zone during a long flight', () => {
    const f = new WorldFrame()
    f.update(45, -105)
    expect(f.zone).toBe(13)
    const { zoneVersion } = f
    for (let lng = -105; lng < -100;) {
      lng += 0.05
      f.update(45, lng)
      expect(fromCentralMeridian(lng, f.zone)).toBeLessThanOrEqual(ZONE_CHANGE + 0.05)
    }
    expect([f.zone, f.zoneVersion]).toEqual([14, zoneVersion + 1])
  })
})

describe('TileMath', () => {
  it('tile coordinates are the web mercator ones and turn back', () => {
    // as the slippy map's well known formula has them
    const lat = 37.4219, lng = -122.0841
    for (const z of [3, 9, 14, 17, 19]) {
      const p = latLngToTile(lat, lng, z)
      const r = (lat * Math.PI) / 180
      expect(p.x).toBeCloseTo(((lng + 180) / 360) * 2 ** z, 6)
      expect(p.y).toBeCloseTo(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** z, 6)
      expect(tileLat(p.y, z)).toBeCloseTo(lat, 9)
      expect(tileLng(p.x, z)).toBeCloseTo(lng, 9)
    }
  })
  it('children and parents are consistent', () => {
    const t = { x: 1234, y: 5678, z: 14 }
    for (let c = 0; c < 4; c++) {
      const child = childOf(t, c)
      expect(child.z).toBe(15)
      expect(parentOf(child)).toEqual(t)
      expect(ancestorAt(childOf(child, 3), 14)).toEqual(t)
    }
    expect(new Set([tileKey(t), tileKey({ ...t, z: 15 }), tileKey(childOf(t, 0)), tileKey(childOf(t, 3))]).size).toBe(4)
  })
})

describe('TileMeshBuilder', () => {
  it('the grid follows the elevation\'s resolution at every latitude', () => {
    for (const lat of [30, 33.7, 37.4, 40, 45, -33.9, 60]) {
      let previous = Infinity
      for (let z = 9; z <= 20; z++) {
        const p = latLngToTile(lat, 10, z)
        const n = gridSizeFor({ x: Math.floor(p.x), y: Math.floor(p.y), z })
        expect(n).toBeGreaterThanOrEqual(MIN_GRID)
        expect(n).toBeLessThanOrEqual(Math.min(previous, MAX_GRID))
        expect(n === MIN_GRID || tileMeters(lat, z) / n >= DEM_METERS / 2).toBe(true)
        previous = n
      }
    }
  })
  it('has skirts and consistent indices', () => {
    const id = { x: 26943, y: 51200, z: 17 }
    const n = gridSizeFor(id)
    const { lats, lngs } = gridLatLngs(id, n)
    const heights = Float32Array.from({ length: (n + 1) ** 2 }, (_, k) => 1600 + (k % 7))
    const mesh = buildMesh(id, n, lats, lngs, heights, zoneFor(lats[0]!, lngs[0]!))
    expect(mesh.vertices.length).toBe(vertexCount(n) * FLOATS)
    const indices = buildIndices(n)
    expect(indices.length).toBe(indexCount(n))
    expect(new Set(indices).size).toBe(vertexCount(n))
    expect(Math.max(...indices)).toBe(vertexCount(n) - 1)
    const skirt = (n + 1) ** 2
    for (let v = skirt; v < vertexCount(n); v++) expect(mesh.vertices[v * 5 + 2]).toBeLessThan(1600)
    expect(mesh.minHeight).toBeLessThan(1600)
    expect(mesh.maxHeight).toBeCloseTo(1606, 3)
    for (let v = 0; v < skirt; v++) expect(Math.max(Math.abs(mesh.vertices[v * 5]!), Math.abs(mesh.vertices[v * 5 + 1]!))).toBeLessThan(400)
    expect([...mesh.vertices.subarray(3, 5)]).toEqual([0, 0])
    expect([...mesh.vertices.subarray((skirt - 1) * 5 + 3, skirt * 5)]).toEqual([1, 1])
  })
  it('an ancestor\'s heights are interpolated into its children', () => {
    const parent = { x: 100, y: 200, z: 12 }
    const heights = Float32Array.from({ length: 81 }, (_, k) => (k % 9) * 10)
    const h = heightsFromAncestor(childOf(parent, 1), 4, parent, heights, 8)
    expect([h[0], h[2], h[4]]).toEqual([40, 60, 80])
  })
})

const LAT = 40.015, LNG = -105.2705
const RAD = Math.PI / 180
function view(f: WorldFrame, height: number, heading: number, pitch: number, lat = LAT, lng = LNG, ground = 1600): Selection {
  const { x, y } = f.toLocal(lat, lng)
  const eye = { x, y, z: ground + height }
  const forward = { x: Math.sin(heading * RAD) * Math.cos(pitch * RAD), y: Math.cos(heading * RAD) * Math.cos(pitch * RAD), z: Math.sin(pitch * RAD) }
  const radius = viewRadius(height)
  const look = { x: eye.x + forward.x * 100, y: eye.y + forward.y * 100, z: eye.z + forward.z * 100 }
  return {
    camera: eye, forward, lat, lng, viewRadius: radius, viewportHeight: 600, fovY: Math.PI / 3, maxZoom: 18, referenceHeight: ground,
    frustum: new Frustum(multiply(perspective(Math.PI / 3, 1.5, 1, radius * 1.05), lookAt(eye, look, { x: 0, y: 0, z: 1 }))),
  }
}
function scene(lat = LAT, lng = LNG) {
  const frame = new WorldFrame()
  frame.update(lat, lng)
  return { frame, tree: new TerrainQuadtree(frame) }
}
function loadAll(tree: TerrainQuadtree, requests: readonly TileRequest[], minHeight = 1550, maxHeight = 1650): void {
  for (const r of [...requests]) Object.assign(tree.getOrCreate(r.id), { state: 'ready', heightsKnown: true, minHeight, maxHeight })
}
const contains = (t: TileId, lat: number, lng: number): boolean => {
  const p = latLngToTile(lat, lng, t.z)
  return Math.floor(p.x) === t.x && Math.floor(p.y) === t.y
}
const ahead = (f: WorldFrame, meters: number, lat = LAT, lng = LNG) => {
  const { x, y } = f.toLocal(lat, lng)
  return f.toLatLng(x, y + meters)
}
const settle = (tree: TerrainQuadtree, v: Selection, min?: number, max?: number) => {
  for (let i = 0; i < 25; i++) {
    tree.select(v, 0)
    if (tree.requests.length === 0) break
    loadAll(tree, tree.requests, min, max)
  }
  tree.select(v, 0)
}

describe('TerrainQuadtree', () => {
  it('starts with coarse coverage around the camera', () => {
    const { frame, tree } = scene()
    tree.select(view(frame, 100, 0, -10), 0)
    expect(tree.draw).toHaveLength(0)
    expect(tree.hasGaps).toBe(true)
    const order = new Map(tree.requests.map((r, i) => [tileName(r.id), i]))
    for (const { id } of tree.requests) if (id.z > ROOT_ZOOM) expect(order.get(tileName(parentOf(id)))).toBeLessThan(order.get(tileName(id))!)
    expect(tree.requests[0]!.id.z).toBe(ROOT_ZOOM)
    expect(contains(tree.requests[0]!.id, LAT, LNG)).toBe(true)
  })
  it('refines without holes or overlaps and puts detail under the camera', () => {
    const { frame, tree } = scene()
    settle(tree, view(frame, 100, 0, -20))
    const drawn = tree.draw.map((t) => t.id)
    const set = new Set(drawn.map(tileKey))
    for (const id of drawn) for (let z = id.z - 1; z >= ROOT_ZOOM; z--) expect(set.has(tileKey(ancestorAt(id, z)))).toBe(false)
    const near = ahead(frame, 400)
    const covering = drawn.filter((t) => contains(t, near.lat, near.lng))
    expect(covering).toHaveLength(1)
    expect(covering[0]!.z).toBeGreaterThanOrEqual(16)
    const far = ahead(frame, 20000)
    expect(drawn.filter((t) => contains(t, far.lat, far.lng)).map((t) => t.z <= 13)).toEqual([true])
    expect(drawn.length).toBeLessThan(400)
  })
  it('refines when some children are beyond the view radius', () => {
    const lat = 25.7851726, lng = -80.129338
    const { frame, tree } = scene(lat, lng)
    settle(tree, { ...view(frame, 100, 0, 0, lat, lng, 2), maxZoom: 17 }, -5, 20)
    const p = ahead(frame, 300, lat, lng)
    const covering = tree.draw.filter((t) => contains(t.id, p.lat, p.lng))
    expect(covering).toHaveLength(1)
    expect(covering[0]!.id.z).toBeGreaterThanOrEqual(16)
  })
  it('loads near and the middle of the view before the edges', () => {
    const { frame, tree } = scene()
    const v = view(frame, 150, 90, -15)
    for (let i = 0; i < 6; i++) {
      tree.select(v, 0)
      loadAll(tree, tree.requests.slice(0, 10))
    }
    tree.select(v, 0)
    const c = frame.toLocal(LAT, LNG)
    const at = (id: TileId) => {
      const p = frame.toLocal(centerLat(id), centerLng(id))
      return { dx: p.x - c.x, dy: p.y - c.y }
    }
    const byZoom = new Map<number, number[]>()
    for (const { id, kind } of tree.requests) {
      const { dx, dy } = at(id)
      if (kind === 'full' && dx > 0 && Math.abs(dy) < dx) byZoom.set(id.z, [...(byZoom.get(id.z) ?? []), Math.hypot(dx, dy)])
    }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
    const levels = [...byZoom.values()].filter((d) => d.length >= 4)
    expect(levels.length).toBeGreaterThan(2)
    for (const d of levels) expect(mean(d.slice(0, d.length >> 2))).toBeLessThanOrEqual(mean(d.slice(d.length - (d.length >> 2))))
  })
  it('the ground under the camera does not wait for the horizon', () => {
    const { frame, tree } = scene()
    const v = view(frame, 100, 0, -20)
    const p = ahead(frame, 250)
    let loaded = 0
    let near = -1
    for (let i = 0; i < 500; i++) {
      tree.select(v, 0)
      if (near < 0 && tree.draw.some((t) => t.id.z >= 16 && contains(t.id, p.lat, p.lng))) near = loaded
      if (tree.requests.length === 0) break
      loaded += Math.min(4, tree.requests.length)
      loadAll(tree, tree.requests.slice(0, 4))
    }
    expect(near).toBeGreaterThan(0)
    expect(near).toBeLessThan(loaded / 2)
  })
  it('asks for finer tiles ahead but not past where imagery is sure', () => {
    const { frame, tree } = scene()
    tree.select({ ...view(frame, 60, 0, -20), maxZoom: 22 }, 0)
    expect(Math.max(...tree.requests.map((r) => r.id.z))).toBe(AHEAD_ZOOM)
    const down = tree.requests.filter((r) => contains(r.id, LAT, LNG)).map((r) => r.id.z)
    expect(down.length).toBeGreaterThan(3)
    expect(down).toEqual([...down].sort((a, b) => a - b))
  })
  it('coarse ground fades out until what it stands in for has loaded', () => {
    const { frame, tree } = scene()
    const v = view(frame, 100, 0, -20)
    tree.select(v, 0)
    loadAll(tree, tree.requests.filter((r) => r.id.z === ROOT_ZOOM))
    tree.select(v, 0)
    expect(tree.hasFades && tree.hasGaps).toBe(true)
    expect(tree.draw.filter((t) => contains(t.id, LAT, LNG)).map((t) => t.fadesOut)).toEqual([true])
    for (let i = 0; i < 60 && tree.requests.length > 0; i++) {
      loadAll(tree, tree.requests)
      tree.select(v, 0)
    }
    expect(tree.hasFades || tree.hasGaps || tree.draw.some((t) => t.fadesOut)).toBe(false)
  })
  const answer = (tree: TerrainQuadtree, v: Selection, state: (z: number) => 'ready' | 'noData' | 'unavailable', rounds = 25) => {
    for (let i = 0; i < rounds; i++) {
      tree.select(v, 0)
      for (const { id } of [...tree.requests]) Object.assign(tree.getOrCreate(id), { state: state(id.z), heightsKnown: true, minHeight: 1550, maxHeight: 1650, retryAt: Infinity })
    }
    tree.select(v, 0)
  }
  it('missing imagery stops refinement instead of leaving holes', () => {
    const { frame, tree } = scene()
    answer(tree, { ...view(frame, 100, 0, -20), maxZoom: 20 }, (z) => (z >= 17 ? 'noData' : 'ready'))
    expect(Math.max(...tree.draw.map((t) => t.id.z))).toBe(16)
  })
  it('offline refines past uncached levels to cached ones', () => {
    const { frame, tree } = scene()
    answer(tree, view(frame, 100, 0, -20), (z) => (z < 13 ? 'unavailable' : 'ready'))
    const p = ahead(frame, 400)
    const covering = tree.draw.filter((t) => contains(t.id, p.lat, p.lng))
    expect(covering).toHaveLength(1)
    expect(covering[0]!.id.z).toBeGreaterThanOrEqual(16)
    expect(tree.draw.every((t) => t.id.z >= 13)).toBe(true)
  })
  it('offline keeps a cached parent rather than leaving holes', () => {
    const { frame, tree } = scene()
    answer(tree, view(frame, 100, 0, -20), (z) => (z === ROOT_ZOOM ? 'ready' : 'unavailable'), 5)
    expect(tree.draw.length).toBeGreaterThan(0)
    expect(tree.draw.every((t) => t.id.z === ROOT_ZOOM)).toBe(true)
    expect(tree.draw.some((t) => contains(t.id, LAT, LNG))).toBe(true)
    expect(tree.hasFades).toBe(false)
  })
  it('pruning keeps tiles that are waiting to retry', () => {
    const { frame, tree } = scene()
    Object.assign(tree.getOrCreate({ x: 1, y: 2, z: 19 }), { state: 'noData', retryAt: 1000 })
    tree.getOrCreate({ x: 3, y: 4, z: 19 })
    for (let i = 0; i < 10; i++) tree.select(view(frame, 100, 0, -20), 0)
    tree.prune(5, 500)
    expect(tree.get({ x: 1, y: 2, z: 19 })).toBeDefined()
    expect(tree.get({ x: 3, y: 4, z: 19 })).toBeUndefined()
    tree.prune(5, 2000)
    expect(tree.get({ x: 1, y: 2, z: 19 })).toBeUndefined()
  })
  it('terrain continues across the antimeridian', () => {
    const lat = -16.85, lng = 179.95
    const { frame, tree } = scene(lat, lng)
    settle(tree, { ...view(frame, 300, 90, -5, lat, lng, 0), maxZoom: 14 }, -10, 50)
    expect(tree.draw.filter((t) => contains(t.id, lat, -179.9))).toHaveLength(1)
  })
  it('the view radius grows with altitude and hides the edge in fog', () => {
    let previous = 0
    for (const h of [1, 30, 100, 500, 1000, 5000, 20000]) {
      const r = viewRadius(h)
      expect(r).toBeGreaterThanOrEqual(Math.max(previous, 30000))
      expect(r).toBeLessThanOrEqual(150000)
      const { start, end } = fogRange(r)
      expect(start < end && end < r).toBe(true)
      previous = r
    }
  })
})

describe('MaxZoom', () => {
  it('follows the height above the ground and holds until it is clearly past a boundary', () => {
    expect([[30, 20], [300, 20], [2000, 24]].map(([h, z]) => maxZoomFor(h!, z!))).toEqual([24, 22, 20])
    expect([[105, 24], [115, 24], [95, 22], [85, 22]].map(([h, z]) => maxZoomFor(h!, z!))).toEqual([24, 22, 22, 24])
    expect([[520, 22], [560, 22], [480, 20], [440, 20]].map(([h, z]) => maxZoomFor(h!, z!))).toEqual([22, 20, 20, 22])
  })
  it('hovering at a boundary never flips the level', () => {
    for (let i = 0; i < 1000; i++) expect(maxZoomFor(100 + Math.sin(i * 7.3) * 3, 24)).toBe(24)
  })
})

/** Tiles around Boulder, CO (UTM zone 13), numbered by x offset */
const request = (x: number, priority: number, zoom = 12): TileRequest =>
  ({ id: { x: (800 + x) * 2 ** (zoom - 12), y: 1550 * 2 ** (zoom - 12), z: zoom }, kind: 'full', priority, gridN: 4, zone: 13, zoneVersion: 1, fallbackHeight: 42 })
const unknown = (loading: boolean) => ({ heights: new Float32Array(25).fill(NaN), loading })
const tick = () => new Promise((r) => setTimeout(r, 5))
function imagery(loading = true) {
  const fetched: number[] = []
  const gate = Promise.withResolvers<void>()
  const from: Sources<string> = {
    picture: async (id) => {
      await gate.promise
      fetched.push((id.x >> (id.z - 12)) - 800)
      return id.z > 15 ? 'noData' : { image: tileName(id) }
    },
    heights: async () => unknown(loading),
  }
  return { fetched, open: () => gate.resolve(), load: (r: TileRequest, s: AbortSignal) => loadTile(r, from, s) }
}
const all = <I>(l: TileLoader<I>) => {
  const out: TileResult<I>[] = []
  for (let r = l.take(); r; r = l.take()) out.push(r)
  return out
}

describe('TileLoader', () => {
  it('takes the best request first and builds meshes', async () => {
    const i = imagery()
    const loader = new TileLoader(i.load, { limit: 1 })
    loader.setRequests([request(1, 5), request(2, 1), request(3, 3)])
    i.open()
    await tick()
    const results = all(loader)
    expect(i.fetched).toEqual([2, 3, 1])
    expect(results.map((r) => [r.outcome, r.heightsAreFallback, r.mesh!.heights.every((h) => h === 42)])).toEqual(Array(3).fill(['loaded', true, true]))
  })
  it('drops requests that are no longer wanted', async () => {
    const i = imagery(false)
    const loader = new TileLoader(i.load, { limit: 1 })
    loader.setRequests([request(1, 1), request(2, 2), request(3, 3)])
    loader.setRequests([request(3, 3), request(1, 1)])
    i.open()
    await tick()
    expect(all(loader)).toHaveLength(2)
    expect(i.fetched).toEqual([1, 3])
  })
  it('reports missing imagery', async () => {
    const i = imagery(false)
    const loader = new TileLoader(i.load)
    i.open()
    loader.setRequests([request(1, 1, 17)])
    await tick()
    expect(all(loader).map((r) => [r.outcome, r.mesh])).toEqual([['noData', undefined]])
  })
  it('keeps no results after dispose', async () => {
    const i = imagery()
    const dropped: unknown[] = []
    const loader = new TileLoader(i.load, { limit: 2, drop: (r) => void dropped.push(r.image) })
    loader.setRequests([request(1, 1), request(2, 2)])
    loader.dispose()
    i.open()
    await tick()
    expect(loader.take()).toBeUndefined()
    expect(dropped).toHaveLength(2)
  })
  it('sea is at zero once nothing is being fetched, and a remesh waits for the heights', async () => {
    const i = imagery(false)
    i.open()
    const sea = await loadTile(request(1, 1), { picture: async () => ({ image: 'x' }), heights: async () => unknown(false) }, new AbortController().signal)
    expect(sea.heightsAreFallback).toBe(false)
    expect(sea.mesh!.heights.every((h) => h === 0)).toBe(true)
    const wait = await loadTile({ ...request(1, 1), kind: 'remesh' }, { picture: async () => 'offline', heights: async () => unknown(true) }, new AbortController().signal)
    expect(wait.outcome).toBe('stillPending')
  })
  it('what is known of a tile is carried on over what is still to come', async () => {
    const heights = new Float32Array(25).fill(NaN)
    heights.set([1, 2, 3, 4, 5], 0)
    const r = await loadTile(request(1, 1), { picture: async () => ({ image: 'x' }), heights: async () => ({ heights, loading: true }) }, new AbortController().signal)
    expect(r.heightsAreFallback).toBe(true)
    expect([...r.mesh!.heights]).toEqual([1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5])
  })
  it('asks for heights whose cells have the grid\'s corners in the middle', () => {
    const id = { x: 700, y: 1600, z: 12 }
    const a = gridArea(id, 8)
    const { lngs } = gridLatLngs(id, 8)
    expect(a.west + ((a.east - a.west) * 0.5) / 9).toBeCloseTo(lngs[0]!, 9)
    expect(a.west + ((a.east - a.west) * 8.5) / 9).toBeCloseTo(lngs[8]!, 9)
  })
})

describe('Terrain', () => {
  function terrain(budget?: number) {
    const frame = new WorldFrame()
    frame.update(LAT, LNG)
    const released: string[] = []
    let now = 0
    const t = new Terrain<string>(frame, {
      load: (r, s) => loadTile(r, { picture: async (id) => ({ image: tileName(id) }), heights: async (_, n) => ({ heights: new Float32Array((n + 1) ** 2).fill(1600), loading: false }) }, s),
      gpu: { upload: () => 100_000, release: (tile) => { if (tile.bytes) released.push(tileName(tile.id)) } }, now: () => now, ...(budget && { budget }),
    })
    const run = async (v: Selection, frames = 60) => {
      for (let i = 0; i < frames; i++) {
        t.update(v)
        now += 16
        if (!t.busy && i > 5) break
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    return { frame, t, released, run }
  }
  it('loads to the finest level, knows the ground and goes quiet', async () => {
    const { frame, t, run } = terrain()
    await run(view(frame, 100, 0, -20), 400)
    expect(t.busy).toBe(false)
    expect(t.hasGaps).toBe(false)
    expect(t.heightAt(LAT, LNG)).toBeCloseTo(1600, 2)
    expect(t.stats.drawn).toBeGreaterThan(20)
    expect(t.stats.zooms.reduce((a, b) => a + b, 0)).toBe(t.stats.drawn)
    expect(t.heightAt(0, 0)).toBeUndefined()
  })
  it('stays within its memory and frees it all in the end', async () => {
    const { frame, t, released, run } = terrain(8_000_000)
    for (let k = 0; k < 4; k++) await run(view(frame, 100, k * 90, -20), 150)
    expect(released.length).toBeGreaterThan(0)
    t.dispose()
    expect(t.stats.gpuBytes === 0 || t.tree.size === 0).toBe(true)
  })
})
