/** One tile's work: its picture, its heights and its mesh. TP Terrain/TileLoader.cs LoadFull and Remesh, ElevationSampler.cs. */
import type { TileResult } from './loader.ts'
import { buildMesh, gridLatLngs, heightsFromAncestor, type TileMesh } from './mesh.ts'
import type { TileRequest } from './quadtree.ts'
import { tileLat, tileLng, type TileId } from './tiles.ts'

/** Heights by row from the north-west, NaN where there is sea or nothing is known; `loading` while some are being fetched */
export interface Heights { heights: Float32Array; loading: boolean }
export type Picture<I> = { image: I } | 'noData' | 'offline'
export interface Sources<I> {
  picture(id: TileId, signal: AbortSignal): Promise<Picture<I>>
  heights(id: TileId, n: number, signal: AbortSignal): Promise<Heights>
  mesh?(r: TileRequest, heights: Float32Array): Promise<TileMesh>
  now?(): number
}
/** The area whose `n + 1` by `n + 1` cells have the grid's corners in their middles: what `elevation.grid` wants. */
export function gridArea(id: TileId, n: number): { north: number; south: number; west: number; east: number } {
  const half = 0.5 / n
  return { north: tileLat(id.y - half, id.z), south: tileLat(id.y + 1 + half, id.z), west: tileLng(id.x - half, id.z), east: tileLng(id.x + 1 + half, id.z) }
}
export const meshOf = (r: TileRequest, heights: Float32Array): TileMesh => {
  const { lats, lngs } = gridLatLngs(r.id, r.gridN)
  return buildMesh(r.id, r.gridN, lats, lngs, heights, r.zone)
}

/**
 * The known heights carried on over what isn't known yet, which is all to one side of a degree's line: level ground there
 * beats the wall that another tile's guess would make. Undefined when nothing is known.
 */
function outward(heights: Float32Array, n: number): Float32Array | undefined {
  if (heights.every(Number.isNaN)) return undefined
  const out = heights.slice()
  const cols = n + 1
  const run = (start: number, step: number) => {
    for (const [from, by] of [[start, step], [start + n * step, -step]] as const)
      for (let k = 1, i = from + by; k <= n; k++, i += by) if (Number.isNaN(out[i]!)) out[i] = out[i - by]!
  }
  for (let c = 0; c < cols; c++) run(c, cols)
  for (let r = 0; r < cols; r++) run(r * cols, 1)
  return out
}

export async function loadTile<I>(r: TileRequest, from: Sources<I>, signal: AbortSignal): Promise<TileResult<I>> {
  const now = from.now ?? (() => performance.now())
  const start = now()
  const base = { id: r.id, kind: r.kind, zoneVersion: r.zoneVersion }
  const [picture, ground] = await Promise.all([
    r.kind === 'full' ? from.picture(r.id, signal) : undefined,
    from.heights(r.id, r.gridN, signal),
  ])
  if (typeof picture === 'string') return { ...base, outcome: picture }
  const fetched = now()
  const pending = ground.loading && ground.heights.some(Number.isNaN)
  if (pending && r.kind === 'remesh') return { ...base, outcome: 'stillPending' }
  let heights: Float32Array
  if (pending) {
    heights = outward(ground.heights, r.gridN) ?? (r.fallback ? heightsFromAncestor(r.id, r.gridN, r.fallback.id, r.fallback.heights, r.fallback.gridN)
      : new Float32Array(ground.heights.length).fill(r.fallbackHeight))
  } else heights = ground.heights.map((h) => (Number.isNaN(h) ? 0 : h))
  const mesh = await (from.mesh?.(r, heights) ?? Promise.resolve(meshOf(r, heights)))
  return { ...base, outcome: 'loaded', image: picture?.image, mesh, heightsAreFallback: pending, fetchMs: fetched - start, buildMs: now() - fetched }
}
