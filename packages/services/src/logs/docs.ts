/** LogMessages.xml of each vehicle, kept a week as TP does; an old one is better than none. */
import { logDocVehicle, parseLogDocs, type MessageDoc } from '@tgcs/core/logs/docs.ts'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '../files.ts'
import { get, type Fetch } from '../http.ts'

const WEEK_MS = 7 * 24 * 3600_000

export class LogDocs {
  readonly #dir: string
  readonly #fetch: Fetch
  readonly #signal: AbortSignal
  /** nothing is to be fetched */
  readonly #offline: () => boolean
  readonly #read = new Map<string, MessageDoc[]>()
  constructor(dir: string, fetch: Fetch, signal: AbortSignal, offline: () => boolean) {
    this.#dir = dir
    this.#fetch = fetch
    this.#signal = signal
    this.#offline = offline
  }
  async get(vehicle: string, firmware: string | undefined): Promise<MessageDoc[] | null> {
    const name = logDocVehicle(vehicle, firmware)
    const known = this.#read.get(name)
    if (known) return known
    const path = join(this.#dir, `LogMessages${name}.xml`)
    const age = Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? 0)
    const onDisk = async () => parsed(await readFile(path, 'utf8').catch(() => ''))
    let docs = age < WEEK_MS ? await onDisk() : undefined
    if (!docs && !this.#offline()) {
      try {
        const { data } = await get(this.#fetch, `https://autotest.ardupilot.org/LogMessages/${name}/LogMessages.xml`, { signal: this.#signal, timeout: 20_000 })
        const xml = Buffer.from(data).toString('utf8')
        docs = parsed(xml)
        if (docs) await writeAtomic(path, xml)
      } catch {
        // the old one, below
      }
    }
    docs ??= await onDisk()
    if (docs) this.#read.set(name, docs)
    return docs ?? null
  }
}
function parsed(xml: string): MessageDoc[] | undefined {
  try {
    const docs = parseLogDocs(xml)
    return docs.length > 0 ? docs : undefined
  } catch {
    return undefined
  }
}
