/**
 * The ground's heights for the map's terrain: tiles made here from the elevation service's heights, as Terrarium pictures,
 * which MapLibre drapes everything it draws over. The same heights as the profile's and the old 3D map's.
 */
import { addProtocol, type Map as GlMap, type RasterDEMSourceSpecification, type RasterDEMTileSource } from 'maplibre-gl'
import { services } from '../stores/index.ts'

export const DEM = 'dem'
/** a tile's side in heights: a tile of zoom 13 has one every 38 m at the equator, as fine as SRTM's */
const SIDE = 128
/** cells that were on their way are asked for again after this long */
const AGAIN_MS = 4000
/** a finer tile comes this long after the coarsest one of its ground, and no longer waits for one than the second number */
const AFTER_MS = 60, WAIT_MS = 2000
const maps = new Set<GlMap>()
let version = 0, again: ReturnType<typeof setTimeout> | undefined

/**
 * From how far out the ground has its heights: the map is flat from further out than zoom 10 (camera.ts). It is also the tile
 * MapLibre keeps under every finer one, and draws a place with while that place's own heights are on their way
 * (TerrainTileManager.getSourceTile), as TP's 3D map starts a tile from its nearest ancestor with heights
 * (TerrainQuadtree.Request, whose roots are of this zoom too). So it has to have heights: one of zoom 9 is over four
 * one-degree cells at most, which the service reads and fetches; a wider one came back as sea (elevation/grid.ts), and ground
 * that waited for its heights stood at sea level, a wall down from the ground beside it.
 */
export const LOWEST = 9
const tiles = (): string[] => [`dem://${version}/{z}/{x}/{y}`]
export const demSource = (): RasterDEMSourceSpecification => ({ type: 'raster-dem', tiles: tiles(), tileSize: 256, encoding: 'terrarium', minzoom: LOWEST, maxzoom: 13 })

const lngOf = (x: number, z: number): number => (x / 2 ** z) * 360 - 180
const latOf = (y: number, z: number): number => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI

/** Heights as Terrarium has them: red and green the whole meters above -32768, blue the 256ths. Sea and what isn't known are 0 m. */
export function terrarium(heights: Float32Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(heights.length * 4)
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i]!, v = (Number.isFinite(h) ? h : 0) + 32768, whole = Math.floor(v)
    out[i * 4] = whole >> 8
    out[i * 4 + 1] = whole & 255
    out[i * 4 + 2] = Math.floor((v - whole) * 256)
    out[i * 4 + 3] = 255
  }
  return out
}

function refresh(): void {
  again = undefined
  version++
  for (const m of maps) {
    try { m.getSource<RasterDEMTileSource>(DEM)?.setTiles(tiles()) } catch { /* gone */ }
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** the coarsest tiles that are on their way, each until a moment after it is there */
const coming = new Map<string, Promise<void>>()
/** The tiles that had every height, the latest MOST of them: asked for again with the rest, they are not worked out again. */
const whole = new Map<string, Uint8ClampedArray<ArrayBuffer>>(), MOST = 300

/**
 * Heights that are not known yet take the nearest known one of their row, a row with none the nearest row's: the ground goes
 * on level from where it is known, and does not drop to the sea. False where none is known. TP starts a tile whose heights
 * have not come from its ancestor's, and from the ground's height by the camera (TerrainQuadtree.Request, FallbackHeights).
 */
export function fill(heights: Float32Array, side: number): boolean {
  let rows = 0
  const known = new Uint8Array(side)
  for (let y = 0; y < side; y++) {
    const row = y * side
    let last = NaN
    for (let x = 0; x < side; x++) {
      if (Number.isFinite(heights[row + x]!)) last = heights[row + x]!
      else if (Number.isFinite(last)) heights[row + x] = last
    }
    if (!Number.isFinite(last)) continue
    for (let x = side - 1; x >= 0; x--) {
      if (Number.isFinite(heights[row + x]!)) last = heights[row + x]!
      else heights[row + x] = last
    }
    known[y] = 1
    rows++
  }
  if (!rows) return false
  for (let y = 0; y < side; y++) {
    if (known[y]) continue
    let from = -1
    for (let d = 1; d < side && from < 0; d++) from = known[y - d] ? y - d : known[y + d] ? y + d : -1
    heights.copyWithin(y * side, from * side, (from + 1) * side)
  }
  return true
}

/** A tile's heights as a picture; none where they are all still on their way, and the coarser tile's stand in for them. */
async function heights(z: number, x: number, y: number): Promise<ImageBitmap | null> {
  const key = `${z}/${x}/${y}`, had = whole.get(key)
  if (had) return createImageBitmap(new ImageData(had, SIDE, SIDE))
  const area = { west: lngOf(x, z), east: lngOf(x + 1, z), north: latOf(y, z), south: latOf(y + 1, z) }
  // without the services, or their heights, the ground is level: a map with no terrain beats none
  const grid = await services.call('elevation.grid', { area, columns: SIDE, rows: SIDE }).catch(() => undefined)
  if (grid?.loading) {
    again ??= setTimeout(refresh, AGAIN_MS)
    if (!fill(grid.heights, SIDE)) return null
  }
  const bytes = terrarium(grid?.heights ?? new Float32Array(SIDE * SIDE))
  if (grid && !grid.loading && grid.heights.every(Number.isFinite)) {
    whole.set(key, bytes)
    if (whole.size > MOST) whole.delete(whole.keys().next().value!)
  }
  return createImageBitmap(new ImageData(bytes, SIDE, SIDE))
}

/** MapLibre's answer for a tile that has nothing: it draws the ground there with the coarser tile's heights (RasterDEMTileSource.loadTile) */
const NONE = new ArrayBuffer(0)
let registered = false
function register(): void {
  if (registered) return
  registered = true
  addProtocol(DEM, async ({ url }) => {
    const [z, x, y] = url.split('/').slice(-3).map(Number) as [number, number, number]
    if (z <= LOWEST) {
      const key = `${z}/${x}/${y}`, data = heights(z, x, y)
      const there = data.then(() => wait(AFTER_MS), () => undefined).then(() => { if (coming.get(key) === there) coming.delete(key) })
      coming.set(key, there)
      return { data: (await data) ?? NONE }
    }
    // After the coarsest tile of its ground, which the map asks for first (around.ts): until that one is there the ground
    // beside this tile is at sea level, and this one alone at its height would stand over it as a block
    const by = z - LOWEST, coarse = coming.get(`${LOWEST}/${x >> by}/${y >> by}`)
    const [data] = await Promise.all([heights(z, x, y), coarse && Promise.race([coarse, wait(WAIT_MS)])])
    return { data: data ?? NONE }
  })
}

/** The map's terrain is on or off. Its source stays, so that the tiles it has are there the next time. */
export function setTerrain(map: GlMap, on: boolean): void {
  register()
  if (on) {
    maps.add(map)
    if (!map.getSource(DEM)) map.addSource(DEM, demSource())
    if (!map.getTerrain()) map.setTerrain({ source: DEM, exaggeration: 1 })
  } else {
    maps.delete(map)
    if (map.getTerrain()) map.setTerrain(null)
  }
}
export const forget = (map: GlMap): void => { maps.delete(map) }
