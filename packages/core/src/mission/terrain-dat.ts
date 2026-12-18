/**
 * ArduPilot's terrain files, one per degree, as TP's Terrain Maker writes them: TP Plugins/TerrainMakerPlugin/TerrainDataFile.cs
 * and Location.cs, which follow ArduPilot's AP_Terrain (grid_block, IO_BLOCK_SIZE, east_blocks, pos_from_file_offset). The
 * arithmetic is C#'s: Int32 that truncates and wraps, integer division, and Math.Round to even, so the bytes are TP's.
 */

// AP_Terrain.h: MAVLink sends 4x4 grids, 7 by 8 of them in a block, each block overlapping its neighbour by one grid
const MAVLINK_SIZE = 4, MUL_X = 7, MUL_Y = 8
const SPACING_X = (MUL_X - 1) * MAVLINK_SIZE, SPACING_Y = (MUL_Y - 1) * MAVLINK_SIZE
export const SIZE_X = MAVLINK_SIZE * MUL_X, SIZE_Y = MAVLINK_SIZE * MUL_Y
const FORMAT_VERSION = 1
export const IO_BLOCK_SIZE = 2048
const DATA_SIZE = 1821

const SCALING = 0.011131884502145034, SCALING_INV = 89.83204953368922
const int = (x: number): number => x | 0
/** C# (Int32)double */
const trunc = (x: number): number => Math.trunc(x) | 0
/** C# Math.Round: halves to even */
const round = (x: number): number => {
  const r = Math.round(x)
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r
}

/** 1e7 degrees */
export interface Location { lat: number; lng: number }
const scale = (lat: number): number => Math.max(Math.cos(lat * (1.0e-7 * (Math.PI / 180.0))), 0.01)
function diffLongitude(lon1: number, lon2: number): number {
  if ((lon1 & 0x80000000) === (lon2 & 0x80000000)) return int(lon1 - lon2)
  let d = lon1 - lon2
  if (d > 1800000000) d -= 3600000000
  else if (d < -1800000000) d += 3600000000
  return int(d)
}
const distanceNE = (a: Location, b: Location): { x: number; y: number } => ({
  x: int(b.lat - a.lat) * SCALING,
  y: diffLongitude(b.lng, a.lng) * SCALING * scale(trunc((b.lat + a.lat) / 2)),
})
function offset(l: Location, north: number, east: number): Location {
  const dlat = north * SCALING_INV
  const dlng = (east * SCALING_INV) / scale(trunc(l.lat + dlat / 2))
  return { lat: int(l.lat + trunc(dlat)), lng: trunc(dlng + l.lng) }
}

export function eastBlocks(l: Location, spacing: number): number {
  const l2 = offset(l, 0, 2 * spacing * SIZE_Y)
  l2.lng = int(l2.lng + 10 * 1000 * 1000)
  return trunc(round(distanceNE(l, l2).y) / (spacing * SPACING_Y))
}
const corner = (lat: number, lon: number): Location => ({ lat: int(lat * 10 * 1000 * 1000), lng: int(lon * 10 * 1000 * 1000) })

/** Where the block at a place in the file starts. */
export function blockPlace(lat: number, lon: number, fileOffset: number, spacing: number): Location {
  const ref = corner(lat, lon)
  const stride = eastBlocks(ref, spacing)
  const blocks = trunc(fileOffset / IO_BLOCK_SIZE)
  const x = trunc(blocks / stride), y = blocks % stride
  return offset(ref, x * SPACING_X * spacing, y * SPACING_Y * spacing)
}

/** How many blocks a file has: those that start inside its degree. */
export function blockCount(lat: number, lon: number, spacing: number): number {
  let n = 0
  while (blockPlace(lat, lon, n * IO_BLOCK_SIZE, spacing).lat * 1.0e-7 - lat < 1.0) n++
  return n
}

/** "S36E149.DAT" */
export const datName = (lat: number, lon: number): string =>
  `${lat < 0 ? 'S' : 'N'}${String(Math.abs(lat)).padStart(2, '0')}${lon < 0 ? 'W' : 'E'}${String(Math.abs(lon)).padStart(3, '0')}.DAT`

/** The ground in meters above the sea, null where it is not known. */
export type Ground = (points: { lat: number; lng: number }[]) => Promise<(number | null)[]>

/** TP GridBlock and createTerrainDataFile's loop: one 2048-byte block of the file. */
export async function makeBlock(lat: number, lon: number, n: number, spacing: number, ground: Ground): Promise<Uint8Array> {
  const ref = corner(lat, lon)
  const d = distanceNE(ref, blockPlace(lat, lon, n * IO_BLOCK_SIZE, spacing))
  const idxX = Math.floor(trunc(round(d.x) / spacing) / SPACING_X) & 0xffff
  const idxY = Math.floor(trunc(round(d.y) / spacing) / SPACING_Y) & 0xffff
  const top = offset(ref, idxX * SPACING_X * spacing, idxY * SPACING_Y * spacing)
  const points: { lat: number; lng: number }[] = []
  for (let gx = 0; gx < SIZE_X; gx++) {
    for (let gy = 0; gy < SIZE_Y; gy++) {
      const p = offset(top, gx * spacing, gy * spacing)
      points.push({ lat: p.lat * 1.0e-7, lng: p.lng * 1.0e-7 })
    }
  }
  // TP: a height that is not known, or 0, is 0, and a 4x4 grid with a 0 in it is not valid
  const heights = (await ground(points)).map((h) => (h === null || h === 0 ? 0 : (round(h) << 16) >> 16))
  const at = (x: number, y: number) => heights[x * SIZE_Y + y]!
  let low = 0, high = 0
  for (let x = 0; x < MUL_X; x++) {
    for (let y = 0; y < MUL_Y; y++) {
      let valid = true
      for (let i = 0; i < 4 && valid; i++) for (let j = 0; j < 4 && valid; j++) valid = at(x * 4 + i, y * 4 + j) !== 0
      const bit = y + MUL_Y * x
      if (!valid) continue
      if (bit < 32) low |= 1 << bit
      else high |= 1 << (bit - 32)
    }
  }
  const out = new Uint8Array(IO_BLOCK_SIZE)
  const v = new DataView(out.buffer)
  v.setUint32(0, low >>> 0, true)
  v.setUint32(4, high >>> 0, true)
  v.setInt32(8, top.lat, true)
  v.setInt32(12, top.lng, true)
  v.setUint16(18, FORMAT_VERSION, true)
  v.setUint16(20, spacing, true)
  heights.forEach((h, i) => { v.setInt16(22 + i * 2, h, true) })
  v.setUint16(1814, idxX, true)
  v.setUint16(1816, idxY, true)
  v.setInt16(1818, lon, true)
  // TP: BitConverter.GetBytes of the sbyte is that of a short on .NET Framework, so the byte after it is the sign. ArduPilot reads one.
  v.setInt16(1820, lat, true)
  v.setUint16(16, crc16(out.subarray(0, DATA_SIZE)), true)
  return out
}

const TABLE = Uint16Array.from({ length: 256 }, (_, i) => {
  let c = i << 8
  for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1
  return c & 0xffff
})
/** CRC-16 CCITT, 0 to start: TP crc16, ArduPilot crc16_ccitt */
export function crc16(data: Uint8Array): number {
  let crc = 0
  for (const b of data) crc = ((crc << 8) ^ TABLE[((crc >> 8) ^ b) & 0xff]!) & 0xffff
  return crc
}
