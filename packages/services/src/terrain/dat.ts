/** TP Plugins/TerrainMakerPlugin createTerrainDataFile: one file of ArduPilot terrain for a degree, in the data folder's TerrainData. */
import { mkdir, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Progress } from '@tgcs/core/api/link.ts'
import { blockCount, datName, makeBlock, type Ground } from '@tgcs/core/mission/terrain-dat.ts'

export async function writeDat(folder: string, lat: number, lon: number, spacing: number, ground: Ground, signal: AbortSignal, progress: (p: Progress) => void): Promise<string> {
  await mkdir(folder, { recursive: true })
  const path = join(folder, datName(lat, lon))
  const n = blockCount(lat, lon, spacing)
  const file = await open(path, 'w')
  try {
    for (let i = 0; i < n; i++) {
      progress({ percent: Math.floor((100 * i) / n), text: `Making block ${i} of ${n}` })
      signal.throwIfAborted()
      // the heights may wait on a download: a cancel does not
      const stopped = new Promise<never>((_r, no) => { signal.addEventListener('abort', () => { no(signal.reason as Error) }, { once: true }) })
      await file.write(await Promise.race([makeBlock(lat, lon, i, spacing, ground), stopped]))
    }
  } catch (e) {
    // TP: an incomplete file is deleted
    await file.close()
    await rm(path, { force: true })
    throw e
  }
  await file.close()
  return path
}
