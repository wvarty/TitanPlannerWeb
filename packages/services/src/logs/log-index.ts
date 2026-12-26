/** The Log Index: every log under the log folder with what it says of its flight, kept so that a log is read once. TP Log/LogIndex.cs, LogIndexList.cs, LogIndexPictures.cs. */
import type { LogIndexEntry, LogIndexProgress } from '@tgcs/core/api/services-logs.ts'
import { openLog } from '@tgcs/core/logs/index.ts'
import { summarizeLog } from '@tgcs/core/logs/summary.ts'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { walk, writeAtomic } from '../files.ts'
import { FileSource } from './source.ts'

/** goes up when a log is summed up in another way: they are read again */
const VERSION = 1
/** TP: a telemetry log smaller than this has nothing in it */
const LEAST_TLOG = 4096
const SAVE_MS = 5000
const WANTED = /\.(tlog|bin|log|ulg)$/i

const within = (dir: string, path: string): boolean => {
  const r = relative(dir, path)
  return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)
}

export class LogIndex {
  readonly #dir: string
  readonly #file: string
  #known: Map<string, LogIndexEntry> | undefined
  #busy: Promise<unknown> = Promise.resolve()

  constructor(dir: string, file: string) {
    this.#dir = resolve(dir)
    this.#file = file
  }
  /** One look at a time: a second waits and finds it done. `folder` is another than the log folder. */
  list(o: { signal: AbortSignal; progress: (p: LogIndexProgress) => void }, folder = this.#dir): Promise<LogIndexEntry[]> {
    const run = this.#busy.then(() => this.#list(resolve(folder), o))
    this.#busy = run.catch(() => undefined)
    return run
  }
  async #load(): Promise<Map<string, LogIndexEntry>> {
    if (this.#known) return this.#known
    let entries: LogIndexEntry[] = []
    try {
      const saved = JSON.parse(await readFile(this.#file, 'utf8')) as { version?: number; logs?: LogIndexEntry[] }
      if (saved.version === VERSION && Array.isArray(saved.logs)) entries = saved.logs
    } catch {
      // none yet, or half of one: it is made again
    }
    return (this.#known = new Map(entries.map((e) => [e.path, e])))
  }
  async #save(): Promise<void> {
    await writeAtomic(this.#file, JSON.stringify({ version: VERSION, logs: [...this.#known!.values()] }))
  }

  async #list(dir: string, { signal, progress }: { signal: AbortSignal; progress: (p: LogIndexProgress) => void }): Promise<LogIndexEntry[]> {
    const known = await this.#load()
    const files = new Map<string, { path: string; size: number; modified: number }>()
    for await (const path of walk(dir)) {
      signal.throwIfAborted()
      if (!WANTED.test(path)) continue
      // NTFS numbers are past what a number holds
      const s = await stat(path, { bigint: true }).catch(() => undefined)
      if (!s || (extname(path).toLowerCase() === '.tlog' && s.size < LEAST_TLOG)) continue
      // by the file itself where the system has numbers for them: a link or another case of its name is the same log
      files.set(s.ino ? `${s.dev}:${s.ino}` : path.toLowerCase(), { path, size: Number(s.size), modified: Number(s.mtimeMs) })
    }
    const there = [...files.values()].sort((a, b) => b.modified - a.modified)
    const paths = new Set(there.map((f) => f.path))
    let changed = false
    for (const path of [...known.keys()]) if (within(dir, path) && !paths.has(path)) changed = known.delete(path)
    const fresh = there.filter((f) => {
      const k = known.get(f.path)
      return !k || k.size !== f.size || k.modified !== f.modified
    })
    let saved = Date.now()
    try {
      for (const [i, f] of fresh.entries()) {
        const entry = await this.#read(dir, f, signal)
        known.set(f.path, entry)
        changed = true
        progress({ percent: ((i + 1) * 100) / fresh.length, text: `Reading logs ${i + 1} / ${fresh.length}`, logs: [entry] })
        if (Date.now() - saved > SAVE_MS) {
          await this.#save()
          saved = Date.now()
        }
      }
    } finally {
      // stopped half way, what was read is kept
      if (changed) await this.#save()
    }
    // one read for another folder says where it is in that
    return there.map((f) => ({ ...known.get(f.path)!, folder: relative(dir, dirname(f.path)) }))
  }

  async #read(dir: string, f: { path: string; size: number; modified: number }, signal: AbortSignal): Promise<LogIndexEntry> {
    const base = { ...f, name: basename(f.path), folder: relative(dir, dirname(f.path)) }
    let source: FileSource | undefined
    try {
      source = await FileSource.open(f.path)
      const log = await openLog(source, base.name, { signal, pause: () => new Promise((r) => void setImmediate(r)) })
      if (log.count === 0) return { ...base, damaged: true }
      return { ...base, damaged: false, ...summarizeLog(log) }
    } catch {
      signal.throwIfAborted()
      return { ...base, damaged: true }
    } finally {
      await source?.close()
    }
  }

  /** Deletes logs, each with what is named after it, "00.tlog.jpg", and a .tlog's .rlog. TP LogIndex's Delete. */
  async remove(paths: string[], folder = this.#dir): Promise<{ deleted: number; failed: string[] }> {
    const known = await this.#load()
    const failed: string[] = []
    let deleted = 0
    for (const p of paths) {
      const path = resolve(p)
      if (!within(resolve(folder), path) || !WANTED.test(path)) throw new Error(`${p} is not a log of the ${folder === this.#dir ? 'log ' : ''}folder`)
      const dir = dirname(path), name = basename(path)
      const received = extname(path).toLowerCase() === '.tlog' ? `${name.slice(0, -5)}.rlog` : undefined
      try {
        for (const other of await readdir(dir)) if (other === received || other.startsWith(`${name}.`)) await rm(join(dir, other), { force: true })
        await rm(path)
        known.delete(path)
        deleted++
      } catch {
        failed.push(p)
      }
    }
    if (deleted > 0) await this.#save()
    return { deleted, failed }
  }
}
