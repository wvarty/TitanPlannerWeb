/**
 * The app's own code apart from Electron, as Discord has it: an update of it goes into the person's folder and the installed app stays as
 * it was signed. `<userData>/app/<version>/` has what dist has. docs/adr/0006-packages-and-updates.md
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, brotliDecompress, constants } from 'node:zlib'
import { compareVersions, isVersion } from '@tgcs/core/updates/release.ts'

/** What the installed app is. `shell`: Electron and all else that only a whole package brings (scripts/build.ts). */
export interface Installed { shell: string; version: string }
/** What start.ts leaves for the code it starts. */
export interface Start extends Installed {
  /** the folder of the updates */
  folder: string
  /** the code runs: it is not one that keeps the app from starting */
  works(): void
}
export const start = (): Start | undefined => (globalThis as { tgcsStart?: Start }).tgcsStart

/** in each version's folder: the app it was got for */
const mark = 'start.json'
const triesFile = 'tries'
/** starts that came to nothing before it is left alone */
const most = 2

export const readInstalled = (folder: string): Installed => JSON.parse(readFileSync(join(folder, mark), 'utf8')) as Installed
const triesOf = (folder: string): number => (existsSync(join(folder, triesFile)) ? Number(readFileSync(join(folder, triesFile), 'utf8')) || 0 : 0)

/**
 * The newest code that was got for this very app and starts. Another package, installed over this one, is what the person wants to
 * run, an older one too: what was got for the one before is not looked at.
 */
export function newest(folder: string, app: Installed): string | undefined {
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return undefined
  }
  return names.filter((n) => isVersion(n) && compareVersions(n, app.version) > 0).sort((a, b) => compareVersions(b, a)).map((n) => join(folder, n)).find((d) => {
    try {
      const of = readInstalled(d)
      return of.shell === app.shell && of.version === app.version && triesOf(d) < most
    } catch {
      return false
    }
  })
}
export const trying = (dir: string, tries = triesOf(dir) + 1): void => writeFileSync(join(dir, triesFile), String(tries))
export const works = (dir: string): void => rmSync(join(dir, triesFile), { force: true })
export const failed = (dir: string): void => trying(dir, most)

/** A file for all: its names and sizes, then the files one behind the other, in Brotli with a window that sees all of them. */
export async function packCode(files: readonly { name: string; body: Buffer }[]): Promise<Buffer> {
  const list = Buffer.from(JSON.stringify(files.map((f) => [f.name, f.body.length]))), size = Buffer.alloc(4)
  size.writeUInt32LE(list.length)
  const all = Buffer.concat([size, list, ...files.map((f) => f.body)])
  const { BROTLI_PARAM_QUALITY: quality, BROTLI_PARAM_LARGE_WINDOW: large, BROTLI_PARAM_LGWIN: window, BROTLI_PARAM_SIZE_HINT: hint } = constants
  return promisify(brotliCompress)(all, { params: { [quality]: 9, [large]: 1, [window]: 28, [hint]: all.length } })
}
export async function unpackCode(packed: Buffer, to: string): Promise<void> {
  const all = await promisify(brotliDecompress)(packed, { params: { [constants.BROTLI_DECODER_PARAM_LARGE_WINDOW]: 1 }, maxOutputLength: 1e9 })
  let at = 4 + all.readUInt32LE(0)
  const list = JSON.parse(all.subarray(4, at).toString('utf8')) as [string, number][]
  if (at + list.reduce((n, [, size]) => n + size, 0) !== all.length) throw new Error('The update is not whole')
  for (const [name, size] of list) {
    if (!/^[^/\\:]+(\/[^/\\:]+)*$/.test(name) || name.split('/').includes('..')) throw new Error(`The update has a file at ${name}`)
    const file = join(to, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, all.subarray(at, (at += size)))
  }
}

/** Puts a version into its place, whole or not at all, and removes those that are neither it nor the one that runs. */
export async function installCode(packed: Buffer, folder: string, version: string, app: Installed, running: string): Promise<void> {
  const to = join(folder, version), next = `${to}.new`
  await rm(next, { recursive: true, force: true })
  await unpackCode(packed, next)
  await writeFile(join(next, mark), JSON.stringify({ shell: app.shell, version: app.version } satisfies Installed))
  await rm(to, { recursive: true, force: true })
  await rename(next, to)
  for (const n of await readdir(folder)) if (join(folder, n) !== to && join(folder, n) !== running) await rm(join(folder, n), { recursive: true, force: true }).catch((e: unknown) => console.warn('An old version was not removed', e))
}
