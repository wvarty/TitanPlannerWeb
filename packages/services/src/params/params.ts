/**
 * ArduPilot's documentation of its parameters, apm.pdef.xml, from autotest.ardupilot.org: the latest of every vehicle, and a
 * released version's own. Both are kept a week, and an old file is better than none. What is on disk is answered at once and
 * the rest fetched after it. TP ExtLibs/Utilities/ParameterMetaDataRepositoryAPMpdef.cs.
 */
import { readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Progress } from '@tgcs/core/api/link.ts'
import type { ParamDocs } from '@tgcs/core/api/services-params.ts'
import { packMetadata, parsePdef, PDEF_VEHICLES, pdefUrl, pdefUrlVersioned, pdefVehicle, VERSIONED, type MetaFile } from '@tgcs/core/params/metadata.ts'
import { writeAtomic } from '../files.ts'
import { get, HttpError, type Fetch } from '../http.ts'

const WEEK_MS = 7 * 24 * 3600_000
/** The largest is 3 MB; this is for one that isn't what it says. */
const MAX_BYTES = 64 << 20

interface Doc { name: string; url: string }
const latest = (vehicle: string): Doc => ({ name: vehicle, url: pdefUrl(vehicle) })

export class ParamFiles {
  offline = false
  readonly #dir: string
  readonly #fetch: Fetch
  readonly #signal: AbortSignal
  readonly #changed: (vehicles: string[]) => void
  /** read from disk: only while its file is the same */
  readonly #read = new Map<string, { time: number; file: MetaFile }>()
  /** asked for since the program started, so not asked for again until the next start */
  readonly #asked = new Set<string>()

  constructor(dir: string, fetch: Fetch, signal: AbortSignal, changed: (vehicles: string[]) => void) {
    this.#dir = dir
    this.#fetch = fetch
    this.#signal = signal
    this.#changed = changed
  }
  #path(name: string): string {
    return join(this.#dir, `${name}.apm.pdef.xml`)
  }

  async get(firmware: string, version?: string): Promise<ParamDocs | null> {
    const own = pdefVehicle(firmware)
    if (!(PDEF_VEHICLES as readonly string[]).includes(own)) return null
    const released = Object.keys(VERSIONED).find((k) => VERSIONED[k] === own)
    const mine: Doc | undefined = version !== undefined && released ? { name: released + version, url: pdefUrlVersioned(released, version) } : undefined
    const files: [string, MetaFile][] = []
    const ofVersion = mine && (await this.#load(mine.name))
    const vehicle = ofVersion ?? (await this.#load(own))
    if (vehicle) files.push([own, vehicle.file])
    for (const v of ['SITL', 'AP_Periph']) {
      const file = v === own ? undefined : await this.#load(v)
      if (file) files.push([v, file.file])
    }
    // after reading them, which takes away the ones that are no such file
    this.#fetchOld([...(mine ? [mine] : []), latest(own), ...PDEF_VEHICLES.filter((v) => v !== own).map(latest)])
    return files.length === 0 ? null : { pack: packMetadata(files), versioned: ofVersion !== undefined, fetched: vehicle?.time }
  }

  /** Every vehicle's latest, however new it is. */
  async refresh(signal: AbortSignal, progress: (p: Progress) => void): Promise<{ updated: string[]; failed: string[] }> {
    if (this.offline) throw new Error('Offline mode is on: nothing is downloaded')
    const updated: string[] = []
    const failed: string[] = []
    for (const [i, v] of PDEF_VEHICLES.entries()) {
      signal.throwIfAborted()
      progress({ percent: Math.round((100 * i) / PDEF_VEHICLES.length), text: `Getting ${v}'s parameter descriptions` })
      try {
        await this.#download(latest(v), signal)
        updated.push(v)
      } catch (e) {
        signal.throwIfAborted()
        console.warn(`${v}'s parameter descriptions:`, e)
        failed.push(v)
      }
    }
    if (updated.length > 0) this.#changed(updated)
    return { updated, failed }
  }

  // ---- one file

  async #load(name: string): Promise<{ time: number; file: MetaFile } | undefined> {
    const path = this.#path(name)
    const time = (await stat(path).catch(() => undefined))?.mtimeMs
    if (time === undefined) return undefined
    const known = this.#read.get(name)
    if (known?.time === time) return known
    const file = parsed(await readFile(path, 'utf8').catch(() => ''))
    if (!file) {
      // it would be taken for a new one for a week
      await rm(path, { force: true })
      return undefined
    }
    const read = { time, file }
    this.#read.set(name, read)
    return read
  }
  #fetchOld(docs: Doc[]): void {
    if (this.offline) return
    for (const doc of docs) {
      if (this.#asked.has(doc.name)) continue
      this.#asked.add(doc.name)
      void this.#fetchIfOld(doc)
    }
  }
  async #fetchIfOld(doc: Doc): Promise<void> {
    try {
      const time = (await stat(this.#path(doc.name)).catch(() => undefined))?.mtimeMs
      if (time !== undefined && Date.now() - time < WEEK_MS) return
      await this.#download(doc, this.#signal)
      this.#changed([doc.name])
    } catch (e) {
      // most versions between two releases have none, and the latest is there for them
      if (!(e instanceof HttpError && e.status === 404) && !this.#signal.aborted) {
        console.warn(`${doc.name}'s parameter descriptions:`, e)
        // the next page that opens tries again
        this.#asked.delete(doc.name)
      }
    }
  }
  async #download({ name, url }: Doc, signal: AbortSignal): Promise<void> {
    const { data } = await get(this.#fetch, url, { signal: AbortSignal.any([signal, this.#signal]), timeout: 60_000 })
    const xml = (data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data, { maxOutputLength: MAX_BYTES }) : Buffer.from(data)).toString('utf8')
    const file = parsed(xml)
    if (!file) throw new Error(`${new URL(url).host} sent something else`)
    const path = this.#path(name)
    await writeAtomic(path, xml)
    this.#read.set(name, { time: (await stat(path)).mtimeMs, file })
  }
}
/** Undefined for a page of a captive portal, or half a file. */
function parsed(xml: string): MetaFile | undefined {
  try {
    const file = parsePdef(xml)
    return file.size > 0 ? file : undefined
  } catch {
    return undefined
  }
}
