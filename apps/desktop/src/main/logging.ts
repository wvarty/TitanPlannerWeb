import { createWriteStream, mkdirSync, readdirSync, statSync, unlinkSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import type { LogLine } from '@tgcs/core/api/desktop.ts'

/** How much each kind of the app's own logs may take up. TP DataCleanup.cs LogLimit. */
export const logLimit = 100 * 1024 * 1024
const fileLimit = 10 * 1024 * 1024
const kept = 1000

/** Deletes the oldest logs of each kind until the rest are within the limit. Flight logs are the user's: they are not here. TP DataCleanup.cs ClearLogs. */
export function clearLogs(folder: string, kinds: readonly RegExp[], limit: number): void {
  let names: string[]
  try {
    names = readdirSync(folder)
  } catch {
    return // none yet
  }
  for (const kind of kinds) {
    const files = names.filter((n) => kind.test(n)).flatMap((n) => {
      const s = statSync(join(folder, n), { throwIfNoEntry: false })
      return s?.isFile() ? [{ path: join(folder, n), size: s.size, time: s.mtimeMs }] : []
    }).sort((a, b) => b.time - a.time)
    let size = 0
    // all from the first that doesn't fit, so none is left that is older than one deleted
    const first = files.findIndex((f) => (size += f.size) > limit)
    for (const f of first < 0 ? [] : files.slice(first)) {
      try {
        unlinkSync(f.path)
      } catch {
        // another copy of the app has it open
      }
    }
  }
}

export const appLogs = /^app-.*\.log$/
export const errorLogs = /^main-errors\.log/

/**
 * What the app's processes and windows write to their consoles: the last thousand lines for the Console window, warnings and
 * errors in a file, and everything there while `debug` is on.
 */
export class AppLog {
  readonly folder: string
  debug = false
  readonly #lines: LogLine[] = []
  readonly #listeners = new Set<(line: LogLine) => void>()
  #file: { stream: WriteStream; size: number } | undefined
  #files = 0

  constructor(folder: string) {
    this.folder = folder
    this.#clear()
  }
  /** leaves room for the file that is being written */
  #clear(): void {
    clearLogs(this.folder, [appLogs], logLimit - fileLimit)
  }
  get lines(): readonly LogLine[] { return this.#lines }
  onLine(cb: (line: LogLine) => void): () => void {
    this.#listeners.add(cb)
    return () => this.#listeners.delete(cb)
  }
  write(source: string, level: LogLine['level'], text: string): void {
    const line = { time: Date.now(), source, level, text: text.trimEnd() }
    if (!line.text) return
    this.#lines.push(line)
    if (this.#lines.length > kept) this.#lines.shift()
    if (this.debug || level !== 'info') this.#toFile(`${new Date(line.time).toISOString()} ${source} ${level}: ${line.text}\n`)
    for (const cb of this.#listeners) cb(line)
  }
  #toFile(text: string): void {
    const size = Buffer.byteLength(text)
    if (!this.#file || this.#file.size + size > fileLimit) {
      this.#file?.stream.end(() => this.#clear())
      mkdirSync(this.folder, { recursive: true })
      const stream = createWriteStream(join(this.folder, `app-${new Date().toISOString().replace(/[:.]/g, '-')}-${++this.#files}.log`))
      stream.on('error', () => undefined) // a full disk: there is nowhere to say it but here
      this.#file = { stream, size: 0 }
    }
    this.#file.size += size
    this.#file.stream.write(text)
  }
  close(): Promise<void> {
    return new Promise((done) => (this.#file ? this.#file.stream.end(() => done()) : done()))
  }
  /** Main's own console goes in as well as out. */
  followConsole(): void {
    for (const [name, level] of [['log', 'info'], ['info', 'info'], ['debug', 'info'], ['warn', 'warning'], ['error', 'error']] as const) {
      const out = console[name].bind(console)
      console[name] = (...args: unknown[]) => {
        out(...args)
        this.write('main', level, format(...args))
      }
    }
  }
}
