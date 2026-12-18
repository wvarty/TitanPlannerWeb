/**
 * Tiles on disk as tiles/{provider}/{zoom}/{y}/{x}.jpg, whatever the picture's real format: the layout of TP's
 * MyImageCache and of a .mappack. A tile that is there is used however old it is; only clearing the cache removes it.
 */
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { forEachLimit, walk, writeAtomic } from '../files.ts'

export interface Tile { data: Uint8Array; contentType: string }

/** What a picture is, by its first bytes; undefined for anything else, such as an error page. */
export function imageType(b: Uint8Array): string | undefined {
  const at = (o: number, ...want: number[]) => want.every((v, i) => b[o + i] === v)
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return undefined
}

/** A provider name that is one folder on every system. */
export const isFolderName = (name: string): boolean =>
  // eslint-disable-next-line no-control-regex
  name.length > 0 && name.length <= 120 && !/[<>:"/\\|?*\u0000-\u001f]/.test(name) && !/[. ]$/.test(name) && !/^ /.test(name)

export class TileCache {
  readonly root: string
  constructor(root: string) {
    this.root = root
  }
  path(provider: string, z: number, x: number, y: number): string {
    if (!isFolderName(provider)) throw new Error(`Invalid map provider name: ${provider}`)
    return join(this.root, provider, String(z), String(y), `${x}.jpg`)
  }
  async get(provider: string, z: number, x: number, y: number): Promise<Tile | undefined> {
    const data = await readFile(this.path(provider, z, x, y)).catch(() => undefined)
    const contentType = data && imageType(data)
    return contentType ? { data, contentType } : undefined
  }
  async has(provider: string, z: number, x: number, y: number): Promise<boolean> {
    return (await stat(this.path(provider, z, x, y)).catch(() => undefined)) !== undefined
  }
  put(provider: string, z: number, x: number, y: number, data: Uint8Array): Promise<void> {
    return writeAtomic(this.path(provider, z, x, y), data)
  }

  /** TP GMAPCache's table. */
  async sizes(): Promise<{ provider: string; bytes: number; tiles: number }[]> {
    const dirs = await readdir(this.root, { withFileTypes: true }).catch(() => [])
    const out = []
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const row = { provider: d.name, bytes: 0, tiles: 0 }
      await forEachLimit(walk(join(this.root, d.name)), 16, async (file) => {
        const s = await stat(file).catch(() => undefined)
        if (!s) return
        row.bytes += s.size
        row.tiles++
      })
      out.push(row)
    }
    return out
  }
  /** TP MyImageCache.DeleteOlderThan. */
  async removeOlderThan(provider: string, days: number, onRemoved?: (n: number) => void, signal?: AbortSignal): Promise<number> {
    if (!isFolderName(provider)) throw new Error(`Invalid map provider name: ${provider}`)
    const before = Date.now() - days * 86_400_000
    let removed = 0
    await forEachLimit(walk(join(this.root, provider)), 16, async (file) => {
      if (!/\.(jpg|png)$/.test(file)) return
      if (days > 0 && ((await stat(file).catch(() => undefined))?.mtimeMs ?? Infinity) >= before) return
      await rm(file, { force: true })
      onRemoved?.(++removed)
    }, signal)
    return removed
  }
}
