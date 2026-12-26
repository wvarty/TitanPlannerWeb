import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { writeDat } from '../src/terrain/dat.ts'

const dir = mkdtempSync(join(tmpdir(), 'tgcs terrain '))
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })
const flat = async (points: unknown[]) => points.map(() => 100)

it('writes the degree in blocks of 2048, and says how far it is', async () => {
  const seen: number[] = []
  const path = await writeDat(join(dir, 'TerrainData'), -36, 149, 100, flat, new AbortController().signal, (p) => seen.push(p.percent))
  expect(path).toBe(join(dir, 'TerrainData', 'S36E149.DAT'))
  expect(readFileSync(path).length).toBe(1598 * 2048)
  expect([seen[0], seen.at(-1)]).toEqual([0, 99])
})
it('cancelled, the incomplete file is deleted as in TP', async () => {
  const abort = new AbortController()
  await expect(writeDat(join(dir, 'cut'), 47, 8, 100, flat, abort.signal, (p) => { if (p.percent >= 10) abort.abort() })).rejects.toThrow()
  expect(readdirSync(join(dir, 'cut'))).toEqual([])
})
