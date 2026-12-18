/**
 * Bytes as TP's Terrain Maker writes them. The hashes are of files made by TP's own TerrainDataFile.cs and Location.cs, compiled (with a cast where .NET 8 finds GetBytes(sbyte) ambiguous),
 * with createTerrainDataFile's loop and the heights below in place of SRTM.
 */
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { blockCount, crc16, datName, IO_BLOCK_SIZE, makeBlock, type Ground } from '../../src/mission/terrain-dat.ts'

// exact in doubles on any machine, so C# and JavaScript have the same; quarter meters and holes included
function height(lat: number, lon: number): number {
  const a = Math.floor(lat * 2048), b = Math.floor(lon * 2048)
  if (Math.abs(a + b) % 13 === 0) return 0
  return 40 + (Math.abs(a * 3 + b * 5) % 700) + (Math.abs(a - b) % 4) * 0.25
}
const ground: Ground = async (points) => points.map((p) => height(p.lat, p.lng))

it.each([
  [-36, 149, 100, 1598, '75048c37fede0238c4549b24fe17d9b355422b03644c02ca5cad4640f7a35780'],
  [-1, -1, 100, 1974, '4007e8631df5ce7d37115c0cb16b4ee36440a791b8769a46014f3eb437b68490'],
  [47, 8, 50, 5208, '55f2b00b2c618ff1eaa1c0ab71651780026de0038293d12467b9fb15726b2f0b'],
])('%i %i at %i m: the same bytes as TP', async (lat, lon, spacing, blocks, sha) => {
  const n = blockCount(lat, lon, spacing)
  expect(n).toBe(blocks)
  const hash = createHash('sha256')
  for (let i = 0; i < n; i++) hash.update(await makeBlock(lat, lon, i, spacing, ground))
  expect(hash.digest('hex')).toBe(sha)
}, 60_000)

it('names and checks as TP and ArduPilot', async () => {
  expect([datName(-36, 149), datName(5, -7), datName(47, 8)]).toEqual(['S36E149.DAT', 'N05W007.DAT', 'N47E008.DAT'])
  expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x31c3)
  const b = await makeBlock(-36, 149, 0, 100, ground)
  expect([b.length, IO_BLOCK_SIZE, b[1820], b[1821]]).toEqual([2048, 2048, 0xdc, 0xff])
})
