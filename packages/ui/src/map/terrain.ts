/**
 * The ground's heights for the map's terrain: tiles made here from the elevation service's heights, as Terrarium pictures,
 * which MapLibre drapes everything it draws over. The same heights as the profile's and the old 3D map's.
 */
import { addProtocol, type Map as GlMap, type RasterDEMSourceSpecification, type RasterDEMTileSource } from 'maplibre-gl'
import { isTouch } from '../stores/form.ts'
import { services } from '../stores/index.ts'

export const DEM = 'dem'
/** a tile's side in heights: a tile of zoom 13 has one every 38 m at the equator, as fine as SRTM's */
const SIDE = 128
/** cells that were on their way are asked for again after this long */
const AGAIN_MS = 4000
const maps = new Set<GlMap>()
let version = 0, again: ReturnType<typeof setTimeout> | undefined

/**
 * From how far out the ground has its heights. The map is flat from further out than zoom 10 (camera.ts), and there each tile
 * takes cells of 26 MB that a phone has no memory for.
 */
const lowest = (): number => (isTouch() ? 9 : 5)
const tiles = (): string[] => [`dem://${version}/{z}/{x}/{y}`]
export const demSource = (): RasterDEMSourceSpecification => ({ type: 'raster-dem', tiles: tiles(), tileSize: 256, encoding: 'terrarium', minzoom: lowest(), maxzoom: 13 })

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

let registered = false
function register(): void {
  if (registered) return
  registered = true
  addProtocol(DEM, async ({ url }) => {
    const [z, x, y] = url.split('/').slice(-3).map(Number) as [number, number, number]
    const area = { west: lngOf(x, z), east: lngOf(x + 1, z), north: latOf(y, z), south: latOf(y + 1, z) }
    // without the services, or their heights, the ground is level: a map with no terrain beats none
    const grid = await services.call('elevation.grid', { area, columns: SIDE, rows: SIDE }).catch(() => undefined)
    if (grid?.loading) again ??= setTimeout(refresh, AGAIN_MS)
    const data = await createImageBitmap(new ImageData(terrarium(grid?.heights ?? new Float32Array(SIDE * SIDE)), SIDE, SIDE))
    return { data }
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
