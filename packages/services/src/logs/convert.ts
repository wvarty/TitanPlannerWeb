/** Logs turned into other files, one after another, each put in place when it is whole. */
import type { logsServicesMethods, LogFormatName } from '@tgcs/core/api/services-logs.ts'
import type { Progress } from '@tgcs/core/api/link.ts'
import { exportLog, type Sink } from '@tgcs/core/logs/export.ts'
import { drive, openLog, type DataLog } from '@tgcs/core/logs/index.ts'
import type { ParamsOf, ResultOf } from '@tgcs/core/rpc/index.ts'
import { closeSync, openSync, writeSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { ZipWriter } from '../zip.ts'
import { PLANE_MODEL } from './generated/plane-model.ts'
import { FileSource } from './source.ts'

type Convert = typeof logsServicesMethods['logs.convert']
type Ctx = { signal: AbortSignal; progress: (p: Progress) => void }
export const pause = () => new Promise<void>((r) => void setImmediate(r))
const BUFFER = 1024 * 1024

class FileSink implements Sink {
  readonly #fd: number
  readonly #buffer = Buffer.allocUnsafe(BUFFER)
  #have = 0
  #written = 0
  #open = true
  constructor(path: string) {
    this.#fd = openSync(path, 'w')
  }
  get position(): number {
    return this.#written + this.#have
  }
  #put(b: Uint8Array, at: number): void {
    for (let n = 0; n < b.length;) n += writeSync(this.#fd, b, n, b.length - n, at + n)
  }
  #flush(): void {
    this.#put(this.#buffer.subarray(0, this.#have), this.#written)
    this.#written += this.#have
    this.#have = 0
  }
  write(data: string | Uint8Array): void {
    const b = typeof data === 'string' ? Buffer.from(data) : data
    if (this.#have + b.length > BUFFER) this.#flush()
    if (b.length > BUFFER) {
      this.#put(b, this.#written)
      this.#written += b.length
    } else {
      this.#buffer.set(b, this.#have)
      this.#have += b.length
    }
  }
  patch(at: number, bytes: Uint8Array): void {
    if (at >= this.#written) this.#buffer.set(bytes, at - this.#written)
    else {
      this.#flush()
      this.#put(bytes, at)
    }
  }
  close(): void {
    if (!this.#open) return
    this.#open = false
    try {
      this.#flush()
    } finally {
      closeSync(this.#fd)
    }
  }
}
class TextSink implements Sink {
  readonly #parts: Buffer[] = []
  position = 0
  write(data: string | Uint8Array): void {
    const b = Buffer.from(data as Uint8Array)
    this.#parts.push(b)
    this.position += b.length
  }
  patch(): void {
    throw new Error('A text is written from its start to its end')
  }
  get bytes(): Buffer {
    return Buffer.concat(this.#parts)
  }
}

/** Opens a log for one job. */
export async function withLog<T>(path: string, ctx: Ctx, text: string, share: number, use: (log: DataLog, size: number) => Generator<number, T>): Promise<T> {
  const source = await FileSource.open(path)
  try {
    const log = await openLog(source, basename(path), { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: d * 100 * share, text }) })
    return await drive(use(log, source.size), { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: 100 * (share + d * (1 - share)), text }) })
  } finally {
    await source.close()
  }
}

async function zipped(target: string, kml: TextSink, withModel: boolean): Promise<void> {
  const zip = await ZipWriter.create(target)
  try {
    await zip.add('doc.kml', kml.bytes, true)
    if (withModel) await zip.add('block_plane_0.dae', inflateRawSync(Buffer.from(PLANE_MODEL, 'base64')), true)
    await zip.finish()
  } catch (e) {
    await zip.abandon()
    throw e
  }
}
async function convertOne(path: string, to: LogFormatName, folder: string, o: ParamsOf<Convert>, ctx: Ctx): Promise<string[]> {
  const base = join(folder, basename(path).replace(/\.[^.]+$/, ''))
  const texts = new Map<string, TextSink>()
  const sinks = new Map<string, FileSink>()
  const done: string[] = []
  const part = (target: string) => `${target}.part`
  try {
    await withLog(path, ctx, `Converting ${basename(path)}`, 0.3, (log) => exportLog(log, to, (suffix) => {
      const target = base + suffix
      if (to === 'kmz') {
        const t = new TextSink()
        texts.set(target.replace(/\.kml$/, '.kmz'), t)
        return t
      }
      if (resolve(target).toLowerCase() === resolve(path).toLowerCase()) throw new Error('The file would replace the log')
      const had = sinks.get(target)
      if (had) return had
      const sink = new FileSink(part(target))
      sinks.set(target, sink)
      return sink
    }, { types: o.types, pieces: o.pieces, offset: o.offset }))
    for (const s of sinks.values()) s.close()
    for (const target of sinks.keys()) {
      await rename(part(target), target)
      done.push(target)
    }
    for (const [target, t] of texts) {
      await zipped(target, t, !target.endsWith('-fp.kmz'))
      done.push(target)
    }
    return done
  } catch (e) {
    for (const [target, s] of sinks) {
      try {
        s.close()
      } catch { /* the disk is full, which is what went wrong */ }
      await rm(part(target), { force: true })
    }
    throw e
  }
}
export async function convertLogs(o: ParamsOf<Convert>, ctx: Ctx): Promise<ResultOf<Convert>> {
  const files: string[] = [], failed: { path: string; error: string }[] = []
  for (const [i, path] of o.paths.entries()) {
    const step = { signal: ctx.signal, progress: (p: Progress) => ctx.progress({ ...p, percent: (i * 100 + p.percent) / o.paths.length }) }
    try {
      const folder = o.folder ?? dirname(path)
      await mkdir(folder, { recursive: true })
      files.push(...await convertOne(resolve(path), o.to, folder, o, step))
    } catch (e) {
      if (ctx.signal.aborted) throw e
      failed.push({ path, error: (e as Error).message })
    }
  }
  return { files, failed }
}
