/** Web Mercator map tiles, and how far and how fine the 3D map looks. TP Controls/Map3D/Terrain/TileId.cs. */

/** y counts from the north. */
export interface TileId { x: number; y: number; z: number }

export const TILE_SIZE = 256
const EARTH_RADIUS = 6378137
export const MAX_LATITUDE = 85.05112878
const RAD = Math.PI / 180

/** One number for each tile down to zoom 24, the finest there is: 5 + 24 + 24 bits, which a double holds. */
export const tileKey = (t: TileId): number => (t.z * 0x1000000 + t.x) * 0x1000000 + t.y
export const parentOf = (t: TileId): TileId => ({ x: t.x >> 1, y: t.y >> 1, z: t.z - 1 })
/** 0 north-west, 1 north-east, 2 south-west, 3 south-east */
export const childOf = (t: TileId, index: number): TileId => ({ x: t.x * 2 + (index & 1), y: t.y * 2 + (index >> 1), z: t.z + 1 })
export const ancestorAt = (t: TileId, zoom: number): TileId => ({ x: t.x >> (t.z - zoom), y: t.y >> (t.z - zoom), z: zoom })
export const tileName = (t: TileId): string => `${t.z}/${t.x}/${t.y}`

/** Of a place in a tile too: x and y can be fractions. */
export const tileLng = (x: number, zoom: number): number => (x / 2 ** zoom) * 360 - 180
export const tileLat = (y: number, zoom: number): number => Math.atan(Math.sinh(Math.PI - (2 * Math.PI * y) / 2 ** zoom)) / RAD
export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const phi = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat)) * RAD
  const count = 2 ** zoom
  return { x: ((lng + 180) / 360) * count, y: ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * count }
}
/** Meters along an edge of a tile at a latitude */
export const tileMeters = (lat: number, zoom: number): number => (2 * Math.PI * EARTH_RADIUS * Math.cos(lat * RAD)) / 2 ** zoom
export const centerLat = (t: TileId): number => tileLat(t.y + 0.5, t.z)
export const centerLng = (t: TileId): number => tileLng(t.x + 0.5, t.z)

/** How far the terrain is drawn: to the horizon for a camera this high, within bounds. TP Map3D.ViewRadius. */
export const viewRadius = (heightAboveGround: number): number =>
  Math.max(30000, Math.min(150000, 3570 * Math.sqrt(Math.max(1, heightAboveGround)) * 1.15))
/** The haze is opaque before the terrain ends, so its edge never shows. TP TerrainEngine.FogRange. */
export const fogRange = (radius: number): { start: number; end: number } => ({ start: radius * 0.3, end: radius * 0.9 })

const band = (height: number): number => (height < 100 ? 24 : height < 500 ? 22 : 20)
/**
 * The finest imagery for a camera this high. The level holds until the height is 10 % past a boundary, so a camera
 * hovering at one doesn't flip it every frame. TP SelectionParams.MaxZoomFor.
 */
export function maxZoomFor(heightAboveGround: number, current: number): number {
  const wanted = band(heightAboveGround)
  if (wanted === current) return current
  return band(heightAboveGround * 1.1) === wanted && band(heightAboveGround / 1.1) === wanted ? wanted : current
}
