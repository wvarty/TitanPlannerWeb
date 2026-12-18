/** The little map of a flight in the Log Index: square around it, with the map's tiles under it. TP Log/LogIndexPictures.cs. */
export interface Thumb {
  /** the squares of the map under it: where they are in the picture, from 0 to 1 */
  tiles: { z: number; x: number; y: number; left: number; top: number; size: number }[]
  /** a piece for each stretch of one mode */
  pieces: { mode: number; points: string }[]
  start: [number, number] | undefined
}
const worldX = (lng: number) => (lng + 180) / 360
const worldY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
}
/** of the world's width: some 150 m at the equator, for a flight that went nowhere */
const LEAST = 150 / 40_075_017
export function thumbOf(track: readonly (readonly [lat: number, lng: number, mode: number])[], side: number, maxZoom = 18): Thumb | undefined {
  if (track.length === 0) return undefined
  const at = track.map(([lat, lng, mode]) => ({ x: worldX(lng), y: worldY(lat), mode }))
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of at) [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)]
  const size = Math.max(x1 - x0, y1 - y0, LEAST) * 1.3
  const left = (x0 + x1 - size) / 2, top = (y0 + y1 - size) / 2
  // the zoom whose tiles are near their own size in it
  const z = Math.max(0, Math.min(maxZoom, Math.round(Math.log2(side / 256 / size))))
  const n = 2 ** z
  const tiles: Thumb['tiles'] = []
  for (let y = Math.max(0, Math.floor(top * n)); y <= Math.min(n - 1, Math.floor((top + size) * n)); y++) {
    for (let x = Math.floor(left * n); x <= Math.floor((left + size) * n); x++) tiles.push({ z, x: ((x % n) + n) % n, y, left: (x / n - left) / size, top: (y / n - top) / size, size: 1 / n / size })
  }
  const text = (p: { x: number; y: number }) => `${(((p.x - left) / size) * side).toFixed(1)},${(((p.y - top) / size) * side).toFixed(1)}`
  const pieces: { mode: number; list: string[] }[] = []
  for (const p of at) {
    const last = pieces.at(-1)
    if (last?.mode === p.mode) last.list.push(text(p))
    else pieces.push({ mode: p.mode, list: [...(last ? [last.list.at(-1)!] : []), text(p)] })
  }
  return { tiles, pieces: pieces.filter((p) => p.list.length > 1).map((p) => ({ mode: p.mode, points: p.list.join(' ') })), start: [((at[0]!.x - left) / size) * side, ((at[0]!.y - top) / size) * side] }
}
