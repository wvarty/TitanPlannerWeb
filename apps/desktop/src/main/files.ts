import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

/** The files, and beside each .shp the ones that say what its shapes are and where. */
export async function readWithSidecars(paths: readonly string[]): Promise<{ name: string; data: Uint8Array }[]> {
  const all = new Set(paths)
  for (const path of paths) {
    if (!/\.shp$/i.test(path)) continue
    const stem = basename(path).slice(0, -4).toLowerCase()
    for (const name of await readdir(dirname(path))) if (['.dbf', '.prj', '.cpg'].some((end) => name.toLowerCase() === stem + end)) all.add(join(dirname(path), name))
  }
  return Promise.all([...all].map(async (path) => ({ name: basename(path), data: new Uint8Array(await readFile(path)) })))
}
