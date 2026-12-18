/** File helpers the services share. */
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Writes a whole file or none of it: a reader never sees half. */
export async function writeAtomic(file: string, data: Uint8Array | string): Promise<void> {
  const tmp = `${file}.${randomUUID().slice(0, 8)}.new`
  await mkdir(dirname(file), { recursive: true })
  try {
    await writeFile(tmp, data)
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

/** Every file under a folder. A folder that can't be read is passed over, as TP's LogIndex does. */
export async function* walk(dir: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    const path = join(dir, e.name)
    if (e.isDirectory()) yield* walk(path)
    else if (e.isFile()) yield path
  }
}

/** Runs `work` on each item, at most `limit` at once. Stops taking items once `signal` is aborted. */
export async function forEachLimit<T>(
  items: Iterable<T> | AsyncIterable<T>, limit: number, work: (item: T) => Promise<void>, signal?: AbortSignal,
): Promise<void> {
  const it = Symbol.asyncIterator in items ? items[Symbol.asyncIterator]() : items[Symbol.iterator]()
  let next: Promise<unknown> = Promise.resolve()
  const take = (): Promise<IteratorResult<T>> => {
    const r = next.then(() => it.next())
    next = r.catch(() => undefined)
    return r
  }
  await Promise.all(Array.from({ length: limit }, async () => {
    while (!signal?.aborted) {
      const r = await take()
      if (r.done) return
      await work(r.value)
    }
  }))
}
