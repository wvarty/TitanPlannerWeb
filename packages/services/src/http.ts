/** HTTP for the services: one client name, timeouts, and downloads to a file that keep a copy that is current. */
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { once } from 'node:events'

export type Fetch = typeof fetch
/** Names the program and nothing about the computer or its user. TP's also names the OS version. */
export const USER_AGENT = 'TitanPlanner/0.1'
const STALL_MS = 30_000
const CHECK_MS = 10_000

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, url: string) {
    super(`${status} from ${new URL(url).host}`)
    this.name = 'HttpError'
    this.status = status
  }
}

const anySignal = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)

/** `timeout` is for the whole of it; `answer`, if given, is how long the server has to start answering. */
export async function get(
  fetch: Fetch, url: string, o: { headers?: Record<string, string>; signal?: AbortSignal | undefined; timeout?: number; answer?: number } = {},
): Promise<{ data: Uint8Array; headers: Headers }> {
  const late = new AbortController()
  const answer = o.answer
  const timer = answer === undefined ? undefined : setTimeout(() => late.abort(new DOMException(`no answer from ${new URL(url).host} in ${answer / 1000} s`, 'TimeoutError')), answer)
  const signal = AbortSignal.any([anySignal(o.timeout ?? STALL_MS, o.signal), late.signal])
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...o.headers }, signal })
    clearTimeout(timer)
    if (!res.ok) {
      await res.body?.cancel()
      throw new HttpError(res.status, url)
    }
    return { data: new Uint8Array(await res.arrayBuffer()), headers: res.headers }
  } finally {
    clearTimeout(timer)
  }
}

/** TP FileSetDownload.IsCurrent: as long as the server's, and newer. */
export const isCurrent = (local: { size: number; mtimeMs: number } | undefined, size: number | undefined, modified: number | undefined): boolean =>
  local !== undefined && size !== undefined && local.size === size && (modified ?? 0) < local.mtimeMs

export interface DownloadItem { url: string; path: string }
export interface DownloadProgress { file: string; done: number; total: number; bytesPerSecond: number }

/**
 * Fetches files that are missing or out of date, in order. One that can't be fetched fails the set only when there is no
 * copy of it. TP FileSetDownload.
 */
export async function downloadFiles(
  fetch: Fetch, items: DownloadItem[], signal?: AbortSignal, progress?: (p: DownloadProgress) => void,
): Promise<void> {
  const headers = { 'User-Agent': USER_AGENT }
  const checked = await Promise.all(items.map(async (item) => {
    const local = await stat(item.path).catch(() => undefined)
    try {
      const res = await fetch(item.url, { method: 'HEAD', headers, signal: anySignal(CHECK_MS, signal) })
      if (res.ok) {
        const length = res.headers.get('content-length')
        const size = length === null ? undefined : Number(length)
        const modified = Date.parse(res.headers.get('last-modified') ?? '') || undefined
        return { ...item, local, size: size ?? 0, needed: !isCurrent(local, size, modified) }
      }
    } catch {
      signal?.throwIfAborted()
    }
    return { ...item, local, size: 0, needed: !local }
  }))
  const needed = checked.filter((c) => c.needed)
  let total = needed.reduce((n, c) => n + c.size, 0)
  let done = 0
  let got = 0
  const start = Date.now()
  let last = 0
  for (const item of needed) {
    const before = done
    const report = (force = false) => {
      const now = Date.now()
      if (!force && now - last < 200) return
      last = now
      progress?.({ file: basename(item.path), done, total, bytesPerSecond: got / Math.max(0.001, (now - start) / 1000) })
    }
    try {
      report(true)
      await fetchToFile(fetch, item.url, item.path, signal, (n) => {
        done += n
        got += n
        report()
      }, (size) => {
        total += size - item.size
        item.size = size
      })
    } catch (e) {
      signal?.throwIfAborted()
      if (!item.local) throw new Error(`Couldn't download ${basename(item.path)}: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
      done = before + item.size
    }
  }
}

async function fetchToFile(
  fetch: Fetch, url: string, path: string, signal: AbortSignal | undefined, onBytes: (n: number) => void, onSize: (n: number) => void,
): Promise<void> {
  const stall = new AbortController()
  let timer = setTimeout(() => stall.abort(new Error('nothing arrived for 30 s')), STALL_MS)
  const tmp = `${path}.new`
  await mkdir(dirname(path), { recursive: true })
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: signal ? AbortSignal.any([signal, stall.signal]) : stall.signal })
    if (!res.ok || !res.body) throw new HttpError(res.status, url)
    const length = res.headers.get('content-length')
    const encoded = res.headers.has('content-encoding')
    if (length !== null && !encoded) onSize(Number(length))
    const out = createWriteStream(tmp)
    let size = 0
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(timer)
        timer = setTimeout(() => stall.abort(new Error('nothing arrived for 30 s')), STALL_MS)
        size += chunk.length
        onBytes(chunk.length)
        if (!out.write(chunk)) await once(out, 'drain')
      }
    } finally {
      out.end()
      await once(out, 'close')
    }
    if (length !== null && !encoded && size !== Number(length)) throw new Error(`${size} of ${length} bytes arrived`)
    await rename(tmp, path)
  } finally {
    clearTimeout(timer)
    await rm(tmp, { force: true })
  }
}
