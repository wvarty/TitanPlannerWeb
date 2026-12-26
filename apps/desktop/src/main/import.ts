/** TP's settings and files, brought over once. TP ExtLibs/Utilities/DataFolderMigration.cs, Settings.cs. TP's own are only read. */
import { createReadStream, createWriteStream, existsSync, readFileSync } from 'node:fs'
import { link, mkdir, readdir, rm, stat, statfs } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { ImportOffer, ImportProgress, ImportResult } from '@tgcs/core/api/platform.ts'
import { parseTpConfig, type Settings } from './settings.ts'

const temporary = '.migrating'
const margin = 512 * 1024 * 1024
/** Set once the person has answered. */
const answered = 'tp_import'
/** Ones that mean something only on the computer, or to the program, they came from. */
const own = /^(MainLocX|MainLocY|MainHeight|MainWidth|MainMaximised|update_check|beta_updates|update_tried|last_version|welcomed|tp_import|.*SplitterDistance)$/

/** TP's config.xml in a folder, and its profiles config_<name>.xml. */
export function lookIn(folder: string, names: readonly string[]): { settings: Record<string, string>; profiles: Map<string, Record<string, string>> } {
  const read = (name: string) => {
    const all = Object.entries(parseTpConfig(readFileSync(join(folder, name), 'utf8')))
    // a folder of the other computer is none here
    const elsewhere = (v: string) => process.platform !== 'win32' && /^([A-Za-z]:[\\/]|\\\\)/.test(v)
    return Object.fromEntries(all.filter(([k, v]) => !own.test(k) && !elsewhere(v) && !(k === 'comport' && process.platform !== 'win32' && /^COM\d+$/i.test(v))))
  }
  const profiles = new Map(names.flatMap((n) => {
    const name = /^config_([A-Za-z0-9_]{1,20})\.xml$/.exec(n)?.[1]
    return name === undefined ? [] : [[name, read(n)] as const]
  }))
  return { settings: names.includes('config.xml') ? read('config.xml') : {}, profiles }
}

export class Importer {
  readonly #settings: Settings
  readonly #documents: string
  readonly #to: string
  #running = false
  /** `to`: the data folder. From a folder that is that one, only the settings are taken */
  constructor(settings: Settings, documents: string, to: string) {
    this.#settings = settings
    this.#documents = documents
    this.#to = to
  }

  /** TP's folder, or that of the Mission Planner it replaced (Settings.PreviousAppConfigNames). */
  async offer(): Promise<ImportOffer | null> {
    if (this.#settings.get(answered) !== undefined) return null
    const folder = ['TitanPlanner', 'Mission Planner'].map((n) => join(this.#documents, n)).find((f) => existsSync(join(f, 'config.xml')))
    return folder === undefined ? null : this.look(folder)
  }
  async look(folder: string): Promise<ImportOffer> {
    const names = await readdir(folder)
    if (!names.some((n) => /^config(_\w+)?\.xml$/.test(n))) throw new Error(`There is no config.xml in ${folder}. Choose Titan Planner's folder: in Windows it is Documents\\TitanPlanner.`)
    const { settings, profiles } = lookIn(folder, names)
    return { folder, settings: Object.keys(settings).length, profiles: [...profiles.keys()] }
  }
  decline(): void {
    this.#settings.set({ [answered]: 'declined' })
  }

  /** Copies the files first: the settings may name them. What is here already stays, so one that was stopped goes on where it was. */
  async run(folder: string, signal: AbortSignal, onProgress: (p: ImportProgress) => void): Promise<ImportResult> {
    if (this.#running) throw new Error('An import is under way')
    this.#running = true
    try {
      const { settings, profiles } = lookIn(folder, await readdir(folder))
      const { files, failed } = await this.#copy(folder, signal, onProgress)
      const added = [...profiles].filter(([name, values]) => this.#settings.addProfile(name, values)).map(([name]) => name)
      // not marked as done: those that failed are tried again by the next one
      this.#settings.set({ ...settings, ...(failed ? {} : { [answered]: 'done' }) })
      return { settings: Object.keys(settings).length, profiles: added, files, failed }
    } finally {
      this.#running = false
    }
  }

  async #copy(from: string, signal: AbortSignal, onProgress: (p: ImportProgress) => void): Promise<{ files: number; failed: number }> {
    const [a, b] = [resolve(from), resolve(this.#to)]
    if (a === b) return { files: 0, failed: 0 }
    if (b.startsWith(a + sep) || a.startsWith(b + sep)) throw new Error(`${from} and ${this.#to} are inside one another`)
    onProgress({ text: 'Looking for files', percent: -1 })
    const todo: { src: string; dst: string; size: number }[] = []
    let bytes = 0
    for (const e of await readdir(from, { recursive: true, withFileTypes: true })) {
      signal.throwIfAborted()
      const src = join(e.parentPath, e.name)
      if (!e.isFile() || e.name.endsWith(temporary) || e.name === '.migration-complete' || (e.parentPath === from && /^config.*\.xml$/.test(e.name))) continue
      const dst = join(this.#to, relative(from, src))
      if (existsSync(dst)) continue
      const { size } = await stat(src)
      todo.push({ src, dst, size })
      bytes += size
    }
    if (!todo.length) return { files: 0, failed: 0 }
    await mkdir(this.#to, { recursive: true })
    const disk = await statfs(this.#to)
    const free = disk.bavail * disk.bsize
    const gb = (n: number) => (n / 2 ** 30).toFixed(1)
    if (free < bytes + margin) throw new Error(`Not enough free disk space to copy your data (${gb(bytes)} GB needed, ${gb(free)} GB free). Free up space and import again. Your old data is untouched in:\n${from}`)
    let [failed, done, shown] = [0, 0, 0]
    for (const [i, { src, dst, size }] of todo.entries()) {
      signal.throwIfAborted()
      if (Date.now() - shown > 100) {
        shown = Date.now()
        onProgress({ text: `${i} of ${todo.length} files, ${basename(src)}`, percent: bytes ? (done / bytes) * 100 : 0 })
      }
      try {
        await copyIfMissing(src, dst, signal)
      } catch (e) {
        if (signal.aborted) throw e
        failed++
        console.error(`${src} was not copied`, e)
      }
      done += size
    }
    return { files: todo.length - failed, failed }
  }
}
/** Under another name until it is whole; never over one that appeared meanwhile. */
async function copyIfMissing(src: string, dst: string, signal: AbortSignal): Promise<void> {
  await mkdir(dirname(dst), { recursive: true })
  const temp = dst + temporary
  try {
    await pipeline(createReadStream(src), createWriteStream(temp), { signal })
    await link(temp, dst).catch(async (e: NodeJS.ErrnoException) => {
      if (e.code === 'EEXIST') return
      // a disk without links, such as a USB stick's
      const { copyFile, constants } = await import('node:fs/promises')
      await copyFile(temp, dst, constants.COPYFILE_EXCL)
    })
  } finally {
    await rm(temp, { force: true })
  }
}
